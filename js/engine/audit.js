// Checks that read how a workflow is built. Each one lists the steps it looks at and the problems it finds there.
import { shortType } from './graph.js';

const NEEDS_MODEL = new Set(['agent', 'chainLlm', 'informationExtractor', 'textClassifier', 'sentimentAnalysis', 'chainSummarization', 'chainRetrievalQa']);
const SQL_NODES = new Set(['postgres', 'mySql', 'microsoftSql', 'snowflake', 'questDb', 'timescaleDb', 'crateDb', 'postgresTool', 'mySqlTool']);
const REPLACED = {
  function: 'Code', functionItem: 'Code', cron: 'Schedule Trigger', interval: 'Schedule Trigger', start: 'Manual Trigger',
  itemLists: 'Split Out, Aggregate, Sort or Limit', spreadsheetFile: 'Extract from File or Convert to File',
  moveBinaryData: 'Extract from File or Convert to File', readBinaryFile: 'Read/Write Files from Disk',
  readBinaryFiles: 'Read/Write Files from Disk', writeBinaryFile: 'Read/Write Files from Disk', htmlExtract: 'HTML',
};
const BUILT_IN_PACKAGES = /^(n8n-nodes-base|@n8n\/n8n-nodes-langchain)\./;
const PLACEHOLDER = /REPLACE_WITH_?\w*|\bYOUR_[A-Z0-9_]+|<YOUR[^>]*>|\bCHANGE_?ME\b/;
const SECRETS = [
  /\bsk-(?:ant-|proj-|or-)?[A-Za-z0-9_-]{20,}/, /\b[sr]k_live_[A-Za-z0-9]{16,}/, /\bxox[abprs]-[A-Za-z0-9-]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{35}/, /\bBearer\s+(?!\{)[A-Za-z0-9._~+/-]{24,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const DEFAULT_NAME = /^(HTTP Request|Code|Edit Fields|Set|If|IF|Switch|Merge|Wait|Filter|AI Agent|Google Sheets|Gmail|Slack)\d*$/;
const MANY_DEFAULT_NAMES = 3;
const STEP_REF = /\$\(\s*(["'`])((?:\\.|(?!\1)[^\\])+)\1\s*\)\s*\??\.(?:first|last|all|item|itemMatching|params|isExecuted|context|pairedItem)\b|\$(?:node|items)\s*[[(]\s*(["'])((?:\\.|(?!\3)[^\\])+)\3/g;

function texts(value) {
  if (typeof value === 'string') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(texts);
}
const paramTexts = (node) => texts(node.parameters);
const anyText = (node, pattern) => paramTexts(node).some((t) => pattern.test(t));
const isOn = (n) => n.disabled !== true;
const named = (nodes, detail = () => '') => nodes.map((n) => ({ node: n.name, detail: detail(n) }));

export function stepRefs(node) {
  const found = paramTexts(node).flatMap((t) => [...t.matchAll(STEP_REF)].map((m) => (m[2] ?? m[4]).replace(/\\(.)/g, '$1')));
  return [...new Set(found)];
}

const usesRefs = (g) => g.nodes.filter((n) => isOn(n) && stepRefs(n).length);

// Every step that can run before this one.
function before(g, node) {
  const seen = new Set();
  let ring = [g.hostOf(node).name];
  while (ring.length) {
    ring = [...new Set(g.main.filter((e) => ring.includes(e.to) && !seen.has(e.from)).map((e) => e.from))];
    ring.forEach((name) => seen.add(name));
  }
  return seen;
}

function orphans(g) {
  const runs = new Set([...g.live.map((n) => n.name), ...g.nodes.filter((n) => shortType(n) === 'errorTrigger').flatMap((t) => [t, ...g.after(t)]).map((n) => n.name)]);
  return g.nodes.filter((n) => isOn(n) && !runs.has(n.name) && !runs.has(g.hostOf(n).name));
}

const webhooks = (g) => g.live.filter((n) => shortType(n) === 'webhook');
const responders = (g, hook) => g.after(hook).filter((n) => shortType(n) === 'respondToWebhook');
const usesRespondNode = (n) => ['responseNode', 'streaming'].includes(n.parameters?.responseMode);
const ofType = (...types) => (g) => g.live.filter((n) => types.includes(shortType(n)));
const everyStep = (g) => g.nodes;
const none = () => [];
const usesSettings = (g, workflow) => (g.settingsKnown ? g.triggers.filter((n) => workflow && isOn(n)) : []);

/** Each check: `scope` gives the steps it reads, `find` the ones with a problem. `code` points to problems.js. */
export const AUDIT = Object.freeze([
  { id: 'missingRef', title: 'Links to steps that no longer exist', ok: 'No links to missing steps', scope: usesRefs,
    find: (g) => usesRefs(g).flatMap((n) => {
      const gone = stepRefs(n).filter((name) => !g.byName.has(name));
      return gone.length ? [{ node: n.name, detail: gone.map((x) => `“${x}”`).join(', ') }] : [];
    }) },
  { id: 'earlyRef', title: 'Links to steps that run later or never', ok: 'Steps only use data that is ready', scope: usesRefs,
    find: (g) => usesRefs(g).filter((n) => g.live.includes(n) && !anyText(n, /isExecuted|\btry\s*\{/)).flatMap((n) => {
      const earlier = before(g, n);
      const late = stepRefs(n).filter((name) => g.byName.has(name) && name !== n.name && !earlier.has(name));
      return late.length ? [{ node: n.name, detail: late.map((x) => `“${x}”`).join(', ') }] : [];
    }) },
  { id: 'secret', title: 'Passwords or keys written in plain text', ok: 'No passwords or keys in plain text', scope: everyStep,
    find: (g) => named(g.nodes.filter((n) => SECRETS.some((s) => anyText(n, s)))) },
  { id: 'sql', title: 'Outside text placed straight into SQL', ok: 'SQL is safe from outside text', scope: (g) => g.live.filter((n) => SQL_NODES.has(shortType(n))),
    find: (g) => named(g.live.filter((n) => SQL_NODES.has(shortType(n)) && n.parameters?.operation === 'executeQuery' && /\{\{/.test(String(n.parameters.query ?? '')))) },
  { id: 'noResponder', title: 'Webhooks that never reply', ok: 'Webhooks can send their reply', scope: webhooks,
    find: (g) => named(webhooks(g).filter((n) => n.parameters?.responseMode === 'responseNode' && !responders(g, n).length)) },
  { id: 'unusedResponder', title: 'Reply steps the webhook ignores', ok: 'Reply steps are in use', scope: ofType('respondToWebhook'),
    find: (g) => [...new Map(webhooks(g).filter((n) => !usesRespondNode(n)).flatMap((h) => named(responders(g, h), () => h.name)).map((hit) => [hit.node, hit])).values()]
      .filter((hit) => !webhooks(g).some((h) => usesRespondNode(h) && responders(g, h).some((n) => n.name === hit.node))) },
  { id: 'noModel', title: 'AI steps with no model connected', ok: 'Every AI step has a model', scope: (g) => g.live.filter((n) => NEEDS_MODEL.has(shortType(n))),
    find: (g) => named(g.live.filter((n) => NEEDS_MODEL.has(shortType(n)) && !g.helper.some((e) => e.to === n.name && e.kind === 'ai_languageModel'))) },
  { id: 'loop', title: 'Loops that stop after the first round', ok: 'Loops go all the way round', scope: ofType('splitInBatches'),
    find: (g) => named(ofType('splitInBatches')(g).filter((n) => {
      const loopOutput = (n.typeVersion ?? 1) >= 3 ? 1 : 0;
      const starts = g.next(n.name).filter((e) => e.output === loopOutput).map((e) => g.byName.get(e.to));
      return !starts.some((s) => s.name === n.name || g.next(s.name).some((e) => e.to === n.name) || g.after(s).some((x) => g.next(x.name).some((e) => e.to === n.name)));
    })) },
  { id: 'merge', title: 'Merges with only one side connected', ok: 'Merges have both sides', scope: ofType('merge'),
    find: (g) => named(ofType('merge')(g).filter((n) => new Set(g.main.filter((e) => e.to === n.name).map((e) => e.input)).size < 2)) },
  { id: 'orphan', title: 'Steps that never run', ok: 'Every step can run', scope: everyStep, find: (g) => named(orphans(g)) },
  { id: 'placeholder', title: 'Blanks left to fill in', ok: 'No blanks left to fill in', scope: everyStep,
    find: (g) => named(g.nodes.filter((n) => isOn(n) && anyText(n, PLACEHOLDER)), (n) => paramTexts(n).map((t) => t.match(PLACEHOLDER)?.[0]).find(Boolean)) },
  { id: 'noTrigger', title: 'A missing start', ok: 'It has a way to start', scope: (g) => (g.triggers.length ? g.triggers : g.nodes.slice(0, 1)),
    find: (g) => (g.nodes.some((n) => shortType(n) === 'errorTrigger') || g.triggers.length ? [] : [{ node: null, detail: '' }]) },
  { id: 'noHistory', title: 'Failed runs thrown away', ok: 'Failed runs are kept for you to read', scope: usesSettings,
    find: (g, workflow) => (workflow.settings?.saveDataErrorExecution === 'none' ? [{ node: null, detail: '' }] : []) },
  { id: 'timezone', title: 'Schedules with no timezone', ok: 'Schedules have a timezone set', scope: (g) => (g.settingsKnown ? ofType('scheduleTrigger', 'cron')(g) : none()),
    find: (g, workflow) => (g.settingsKnown && !workflow.settings.timezone ? named(ofType('scheduleTrigger', 'cron')(g)) : []) },
  { id: 'oldNode', title: 'Steps n8n has replaced', ok: 'No outdated steps', scope: everyStep,
    find: (g) => named(g.nodes.filter((n) => BUILT_IN_PACKAGES.test(n.type) && Object.hasOwn(REPLACED, shortType(n))), (n) => REPLACED[shortType(n)]) },
  { id: 'community', title: 'Steps that need a plugin', ok: 'No plugins needed', scope: everyStep,
    find: (g) => named(g.nodes.filter((n) => !BUILT_IN_PACKAGES.test(n.type)), (n) => n.type.split('.')[0]) },
  { id: 'names', title: 'Steps with names that say nothing', ok: 'Steps have clear names', scope: everyStep,
    find: (g) => { const plain = g.nodes.filter((n) => DEFAULT_NAME.test(n.name)); return plain.length >= MANY_DEFAULT_NAMES ? named(plain) : []; } },
]);

export function runCheck(check, g, workflow) {
  const scope = check.scope(g, workflow).map((n) => n.name);
  return { scope, hits: scope.length ? check.find(g, workflow) : [] };
}
