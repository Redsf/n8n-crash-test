// Each disaster finds the nodes it would hit and predicts what n8n would do there.
import { shortType } from './graph.js';

export const VERDICT = Object.freeze({ SURVIVED: 'survived', CAUGHT: 'caught', CRASHED: 'crashed', SILENT: 'silent' });
const BADNESS = { survived: 0, caught: 1, crashed: 2, silent: 3 };
const { SURVIVED, CAUGHT, CRASHED, SILENT } = VERDICT;

const GATES = new Set(['if', 'switch', 'filter', 'code', 'function', 'functionItem']);
const AI_ROOTS = new Set(['agent', 'chainLlm', 'openAi', 'anthropic', 'googleGemini', 'informationExtractor', 'textClassifier']);
const QUIET_TRIGGERS = /^(schedule|manual|cron|interval|executeWorkflow|workflow|n8n|localFile|rssFeedRead)/i;
const PUSH_TRIGGERS = /^(webhook|shopify|stripe|wooCommerce|whatsApp|telegram|slack|hubspot|typeform|jotForm|calendly|facebookLeadAds|github)/i;
const READS = /^(getAll|getMany|read|search|lookup|select|list)$/i;
const WRITES = /^(append|appendOrUpdate|create|insert|send|post|update|upsert|reply|add|upload|charge|sendTemplate)$/i;
const SENDERS = new Set(['slack', 'gmail', 'twilio', 'telegram', 'whatsApp', 'emailSend', 'discord', 'microsoftTeams', 'linkedIn']);

const paramText = (node) => JSON.stringify(node.parameters ?? {});
const says = (pattern) => (node) => pattern.test(`${node.name} ${paramText(node)}`);
const isGate = (node) => GATES.has(shortType(node));
// `codes` name the entries in problems.js that explain the fix.
const result = (node, verdict, story, fix = '', codes = []) => ({ node: node.name, verdict, story, fix, codes });

const errorMode = (node) => node.onError ?? (node.continueOnFail ? 'continueRegularOutput' : 'stopWorkflow');
const readsErrors = says(/\berror\b|catch|fallback/i);
// A later step that asks for this step's error by name, e.g. $('Find Contact').item.json.error
const readsErrorOf = (name) => (node) => paramText(node).includes(`$('${JSON.stringify(name).slice(1, -1)}').`)
  && paramText(node).split(`$('${JSON.stringify(name).slice(1, -1)}').`).slice(1).some((rest) => /^(item|first\(\)|last\(\))\.json\??\.error\b/.test(rest));
const fixRetry = (name) => `Open “${name}” → Settings → turn on “Retry On Fail”. If it messages a list of people, send them one at a time first, because a retry repeats the whole list.`;
const FIX_ALARM = 'Workflow menu → Settings → “Error workflow”: choose a workflow that messages you when something fails.';

// What n8n does when this node throws an error.
function onFailure(g, node, { mayPass }) {
  const host = g.hostOf(node);
  const { name } = host;
  if (mayPass && (node.retryOnFail || host.retryOnFail)) {
    return result(node, SURVIVED, `“${name}” tries again and gets through.`);
  }
  const mode = errorMode(host);
  if (mode === 'continueErrorOutput') {
    return g.next(name).some((e) => e.output > 0)
      ? result(node, SURVIVED, `“${name}” sends the problem down its own error path.`)
      : result(node, SILENT, `“${name}” fails and drops the item. Its error output goes nowhere.`,
          `Connect the error output of “${name}” to a message or a log.`, ['deadErrorPath']);
  }
  if (mode === 'continueRegularOutput') {
    const checksResult = (n) => ['if', 'switch', 'filter'].includes(shortType(n)) && paramText(n).includes('$json');
    const noticed = g.after(host, 1).some(checksResult)
      || g.after(host, 2).some((n) => (isGate(n) || shortType(n) === 'set') && readsErrors(n));
    const misled = g.after(host).find((n) => isWrite(g, n));
    return noticed || g.after(host).some(readsErrorOf(name))
      ? result(node, SURVIVED, `“${name}” fails, and the next steps notice and handle it.`)
      : result(node, SILENT, `“${name}” fails, n8n ignores it, and ${misled ? `“${misled.name}” still runs as if it worked` : 'the run still shows green'}.`,
          `Open “${name}” → Settings → set “On Error” to “Continue (using error output)” and connect that output to an alert.`, ['ignoredError']);
  }
  return g.hasAlarm
    ? result(node, CAUGHT, `The run stops at “${name}” and your error workflow is told.`, '', mayPass ? ['noRetry'] : [])
    : result(node, CRASHED, `The run stops at “${name}” and nobody is told.`, mayPass ? `${fixRetry(name)} ${FIX_ALARM}` : FIX_ALARM, mayPass ? ['noRetry', 'noAlarm'] : ['noAlarm']);
}

const eventTriggers = (g) => g.triggers.filter((t) => !QUIET_TRIGGERS.test(shortType(t)));

export function isRead(node) {
  const type = shortType(node);
  const op = node.parameters?.operation;
  if (op) return READS.test(op);
  return type === 'googleSheets' || type === 'rssFeedRead';
}

function isWrite(g, node) {
  if (!g.isService(node)) return false;
  const op = node.parameters?.operation;
  if (op) return WRITES.test(op);
  return SENDERS.has(shortType(node)) || /^(POST|PUT|PATCH)$/i.test(node.parameters?.method ?? '');
}

function nothingFound(g) {
  // A step shared with a schedule may well find nothing on a quiet day, so only event-only steps count.
  const onSchedule = new Set(g.triggers.filter((t) => QUIET_TRIGGERS.test(shortType(t))).flatMap((t) => g.after(t)));
  const reads = eventTriggers(g).flatMap((t) => g.after(t)).filter((n) => !onSchedule.has(n) && g.isService(n) && isRead(n) && g.next(n.name).length);
  return [...new Set(reads)].map((node) => {
    if (!node.alwaysOutputData) {
      return result(node, SILENT, `“${node.name}” finds nothing, so every step after it is skipped. The run still shows green.`,
        `Open “${node.name}” → Settings → turn on “Always Output Data”, then add an IF step for “nothing found”.`, ['emptyStops']);
    }
    return g.after(node, 2).some(isGate)
      ? result(node, SURVIVED, `“${node.name}” finds nothing, and the next steps check for that.`)
      : result(node, SILENT, `“${node.name}” finds nothing and passes a blank record to the next step.`,
          `Add an IF step after “${node.name}” to deal with an empty result.`, ['emptyPasses']);
  });
}

function sameEventTwice(g) {
  const guard = (n) => shortType(n) === 'removeDuplicates' || says(/duplicat|dedup|idempot|already|processed|appendOrUpdate|upsert/i)(n);
  return g.triggers.filter((t) => PUSH_TRIGGERS.test(shortType(t))).flatMap((trigger) => {
    const steps = g.after(trigger);
    const write = steps.find((n) => isWrite(g, n));
    if (!write) return [];
    return [steps.some(guard)
      ? result(write, SURVIVED, 'The workflow has a step that looks for repeats.')
      : result(write, SILENT, `The same event arrives twice, so “${write.name}” does its job twice.`,
          `Add a “Remove Duplicates” step after “${trigger.name}”, using the order or message ID.`, ['noDedupe'])];
  });
}

function missingDetails(g) {
  return g.triggers.filter((t) => ['webhook', 'formTrigger'].includes(shortType(t))).flatMap((trigger) => {
    const firstService = g.after(trigger).find((n) => g.isService(n));
    if (!firstService) return [];
    if (shortType(trigger) === 'formTrigger' && /"requiredField":true/.test(paramText(trigger))) {
      return [result(trigger, SURVIVED, 'The form will not send until the required boxes are filled in.')];
    }
    const between = g.pathTo(firstService).slice(1, -1).map((n) => g.byName.get(n));
    return [between.some(isGate)
      ? result(firstService, SURVIVED, 'A checking step looks at the data before it is used.')
      : result(firstService, SILENT, `A field is missing, and “${firstService.name}” uses the blank anyway.`,
          `Add an IF step right after “${trigger.name}” that checks the details you need are there.`, ['noBlankCheck'])];
  });
}

function aiNonsense(g) {
  const breaks = (r, code) => (r.verdict === SURVIVED ? r : { ...r, codes: [code, ...r.codes.filter((c) => c !== 'noRetry')] });
  return g.live.filter((n) => AI_ROOTS.has(shortType(n))).flatMap((node) => {
    const parser = g.helper.find((e) => e.to === node.name && e.kind === 'ai_outputParser');
    if (parser) {
      const parserNode = g.byName.get(parser.from);
      return [/autofix/i.test(parserNode.type) || parserNode.parameters?.autoFix
        ? result(node, SURVIVED, 'A repair step fixes the broken answer.')
        : breaks(onFailure(g, node, { mayPass: true }), 'aiNoRepair')];
    }
    const reader = g.after(node, 2).find((n) => shortType(n) === 'code' && /JSON\.parse/.test(paramText(n)));
    if (!reader) return [];
    return [/\btry\s*\{/.test(reader.parameters?.jsCode ?? '')
      ? result(reader, SURVIVED, `“${reader.name}” expects broken answers and handles them.`)
      : breaks(onFailure(g, reader, { mayPass: false }), 'aiBreaks')];
  });
}

// The caller is checked when a step compares a key, signature or token, or asks the sending app if the event is real.
function checksCaller(g, trigger) {
  const steps = g.after(trigger, 4);
  const compares = steps.some((n) => isGate(n) && says(/signature|hmac|secret|api.?key|authorization|token/i)(n));
  const asksSender = steps.some((n) => shortType(n) === 'httpRequest' && isObjectWithKeys(n.credentials)
    && /\$json\.body\??\.id\b/.test(n.parameters?.url ?? ''));
  return compares || asksSender;
}
const isObjectWithKeys = (v) => v !== null && typeof v === 'object' && Object.keys(v).length > 0;

function strangerCalls(g) {
  return g.triggers.filter((t) => shortType(t) === 'webhook' && g.after(t).length).map((trigger) => {
    const auth = trigger.parameters?.authentication;
    return (auth && auth !== 'none') || checksCaller(g, trigger)
      ? result(trigger, SURVIVED, `“${trigger.name}” asks who is calling before it starts.`)
      : result(trigger, SILENT, `“${trigger.name}” lets anyone with the link start this workflow.`,
          `Open “${trigger.name}” → set “Authentication” to “Header Auth”.`, ['openWebhook']);
  });
}

function nobodyAnswers(g) {
  const waits = (n) => n.parameters?.operation === 'sendAndWait'
    || (shortType(n) === 'wait' && ['webhook', 'form'].includes(n.parameters?.resume));
  return g.live.filter(waits).map((node) => (/"limitWaitTime"/.test(paramText(node))
    ? result(node, SURVIVED, `“${node.name}” stops waiting after a set time.`)
    : result(node, SILENT, `“${node.name}” waits forever, and nobody is reminded.`,
        `Open “${node.name}” → Options → add “Limit Wait Time”, then handle “no answer”.`, ['waitsForever'])));
}

export const DISASTERS = Object.freeze([
  { id: 'login', title: 'A login expires', find: (g) => g.live.filter(g.isService).map((n) => onFailure(g, n, { mayPass: false })) },
  { id: 'outage', title: 'An app goes down for a few seconds', find: (g) => g.live.filter(g.isService).map((n) => onFailure(g, n, { mayPass: true })) },
  { id: 'empty', title: 'A search finds nothing', find: nothingFound },
  { id: 'twice', title: 'The same event arrives twice', find: sameEventTwice },
  { id: 'blank', title: 'A customer leaves a field blank', find: missingDetails },
  { id: 'nonsense', title: 'The AI sends a broken answer', find: aiNonsense },
  { id: 'stranger', title: 'A stranger finds your webhook', find: strangerCalls },
  { id: 'noreply', title: 'Nobody answers the approval', find: nobodyAnswers },
]);

const STATUS = { survived: 'Success', caught: 'Error', crashed: 'Error', silent: 'Success' };

export function runDisaster(disaster, g) {
  const { id, title, find } = disaster;
  const hits = [...find(g)].sort((a, b) => BADNESS[b.verdict] - BADNESS[a.verdict]);
  if (!hits.length) return { id, title, applies: false, hits };
  const worst = hits[0];
  const same = hits.filter((h) => h.verdict === worst.verdict).length;
  const failed = BADNESS[worst.verdict] > 1;
  return {
    id, title, applies: true, ...worst, failed, hits,
    status: id === 'noreply' && failed ? 'Waiting' : STATUS[worst.verdict],
    others: failed ? same - 1 : 0,
    path: g.pathTo(g.byName.get(worst.node)),
  };
}

export function crashTest(g, { hasAlarm = g.hasAlarm } = {}) {
  const graph = { ...g, hasAlarm };
  const results = DISASTERS.map((d) => runDisaster(d, graph));
  const tested = results.filter((r) => r.applies);
  return { results, total: tested.length, survived: tested.filter((r) => !r.failed).length };
}
