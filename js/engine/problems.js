// Turns raw findings into problems a person can act on: what happens, and the steps that fix it.
import { DISASTERS, runDisaster, isRead } from './disasters.js';
import { AUDIT, runCheck } from './audit.js';
import { shortType } from './graph.js';

export const LEVELS = Object.freeze(['first', 'soon', 'tidy']);
const { freeze } = Object;
const SETTINGS = 'Open the workflow menu (three dots, top right) and choose “Settings”.';

// `step` is the step's name, or “each step in the list” when there are several.
const GUIDE = freeze({
  noAlarm: { level: 'first', title: 'Nobody is told when it stops', what: () => 'When one of these steps fails, the run stops. n8n marks it as an error in the list, but sends no message, so you only find out by looking.',
    steps: () => ['Make a small workflow that starts with “Error Trigger” and sends you a message.', SETTINGS.replace('Open', 'In this workflow, open'), 'Set “Error workflow” to the one you just made, then save.'] },
  noRetry: { level: 'soon', title: 'Gives up on the first hiccup', what: () => 'Apps often fail for a few seconds and then work again. These steps try once and quit.',
    steps: (s) => [`Open ${s} and go to the “Settings” tab.`, 'Turn on “Retry On Fail”. Three tries, 2 seconds apart, is a good start.', 'If the step sends messages to a list of people, send them one at a time first. A retry repeats the whole list.'] },
  ignoredError: { level: 'first', title: 'Errors are ignored', what: (s, hit) => hit.story,
    steps: (s) => [`Open ${s} and go to the “Settings” tab.`, 'Set “On Error” to “Continue (using error output)”.', 'Connect the new “Error” output to a message or a log, so someone sees it.'] },
  deadErrorPath: { level: 'first', title: 'The error path goes nowhere', what: (s, hit) => hit.story,
    steps: (s) => [`Find the “Error” output on ${s}.`, 'Connect it to a message, a log, or a step that handles the failure.'] },
  emptyStops: { level: 'first', title: 'An empty search ends the run quietly', what: (s, hit) => hit.story,
    steps: (s) => [`Open ${s} and go to the “Settings” tab.`, 'Turn on “Always Output Data”.', 'Add an IF step right after it: one way for “found”, one for “nothing found”.'] },
  emptyPasses: { level: 'first', title: 'Blank records get through', what: (s, hit) => hit.story,
    steps: (s) => [`Add an IF step right after ${s}.`, 'Check that a field you always expect, such as the ID, is not empty.', 'Connect the “false” side to whatever should happen when nothing is found.'] },
  noDedupe: { level: 'first', title: 'The same event is handled twice', what: (s, hit) => `${hit.story} Many apps send an event again when they get no quick answer.`,
    steps: () => ['Add a “Remove Duplicates” step right after the trigger.', 'Set it to “Remove Items Processed in Previous Executions”.', 'Use the order, message or event ID as the value to compare.'] },
  noBlankCheck: { level: 'soon', title: 'Nobody checks for blank fields', what: (s, hit) => hit.story,
    steps: () => ['Add an IF step right after the trigger.', 'Check that the fields you need are not empty.', 'Connect the “false” side to a reply or a message that says what is missing.'] },
  openWebhook: { level: 'first', title: 'Anyone with the link can start it', what: (s, hit) => `${hit.story} Nothing checks who is calling.`,
    steps: (s) => [`Open ${s} and set “Authentication” to “Header Auth”.`, 'Create a credential with a long random value.', 'Add the same header in the app that calls this webhook. If that app can’t send a header, check its signature in a Code step.'] },
  aiBreaks: { level: 'soon', title: 'A messy AI answer stops the run', what: (s, hit) => `AI models sometimes add extra words or send broken JSON. “${hit.node}” can’t read that. ${hit.story}`,
    steps: () => ['On the AI step, turn on “Require Specific Output Format”.', 'Connect a “Structured Output Parser” and describe the fields you want.', 'Turn on “Auto-Fix Format” in the parser, so a broken answer gets repaired.'] },
  aiNoRepair: { level: 'soon', title: 'A messy AI answer stops the run', what: (s, hit) => `“${hit.node}” checks the AI’s answer, but has no second try when the answer doesn’t fit. ${hit.story}`,
    steps: (s) => [`Open the output parser connected to ${s}.`, 'Turn on “Auto-Fix Format” and connect a model to it, so a broken answer gets repaired.', `Or open ${s}, go to “Settings” and turn on “Retry On Fail”, so it asks the AI again.`] },
  waitsForever: { level: 'soon', title: 'Waits forever for an answer', what: (s, hit) => hit.story,
    steps: (s) => [`Open ${s}, go to “Options” and add “Limit Wait Time”.`, 'Add an IF step after it for “no answer”, such as a reminder.'] },

  missingRef: { level: 'first', title: 'Points to a step that isn’t there', what: (s, hit) => `“${hit.node}” asks for data from ${hit.detail}, but this workflow has no step with that name. n8n stops with an error when it gets there.`,
    steps: (s) => [`Open ${s} and look for the fields shown in red.`, 'Change the old step name to the one you use now, or drag the field in again from the left panel.'] },
  earlyRef: { level: 'soon', title: 'Uses a step that may not have run', what: (s, hit) => `“${hit.node}” reads from ${hit.detail}, which is not on the way to it. If that step hasn’t run yet, n8n stops with an error.`,
    steps: (s) => [`Check the path that leads to ${s}.`, 'Connect the two steps in order, or join both branches with a Merge step first.'] },
  secret: { level: 'first', title: 'A key is written in plain text', what: () => 'Anyone who sees or copies this workflow gets the key too.',
    steps: (s) => ['Cancel the key in the app it belongs to and make a new one. Treat the old one as leaked.', 'Save the new key as a credential in n8n.', `Open ${s}, remove the key, and choose the credential instead.`] },
  sql: { level: 'soon', title: 'Outside text goes straight into SQL', what: (s, hit) => `“${hit.node}” builds its query by pasting values in. A quote mark can break it, and a bad value could change or delete data.`,
    steps: (s) => [`Open ${s} and write $1, $2 in the query where the values go.`, 'Under “Options”, add “Query Parameters” and list the values there in the same order.'] },
  noResponder: { level: 'first', title: 'The webhook promises a reply it can’t send', what: (s, hit) => `“${hit.node}” is set to reply with a “Respond to Webhook” step, but none is connected. The app that calls it gets an error.`,
    steps: (s) => ['Add a “Respond to Webhook” step at the end of each path.', `Or open ${s} and set “Respond” to “Immediately”.`] },
  unusedResponder: { level: 'first', title: 'The reply step is ignored', what: (s, hit) => `“${hit.node}” is there to send the reply, but “${hit.detail}” is not set to use it. n8n reports an error when the webhook is called.`,
    steps: () => ['Open the Webhook step.', 'Set “Respond” to “Using ‘Respond to Webhook’ Node”.'] },
  noModel: { level: 'first', title: 'An AI step has no model', what: (s, hit) => `“${hit.node}” has nothing connected to “Chat Model”, so it can’t run.`,
    steps: (s) => [`Click the “+” under ${s} where it says “Chat Model”.`, 'Choose a model and its credential.'] },
  loop: { level: 'first', title: 'The loop never comes back', what: (s, hit) => `Nothing leads back to “${hit.node}”, so only the first batch is handled. The rest are skipped with no error.`,
    steps: (s) => [`Connect the last step of the loop back to the input of ${s}.`, 'Keep the “done” output for what should happen after the loop.'] },
  merge: { level: 'soon', title: 'A merge is missing a side', what: (s, hit) => `“${hit.node}” has only one input connected, so there is nothing to join.`,
    steps: (s) => [`Connect the second branch to ${s}, or delete the step.`] },
  orphan: { level: 'soon', title: 'Steps that never run', what: () => 'No trigger leads to these steps, so n8n never reaches them.',
    steps: () => ['Connect them to the flow, or delete them.'] },
  placeholder: { level: 'first', title: 'Blanks are still not filled in', what: (s, hit) => `Template text such as “${hit.detail}” is still in place. These steps fail until you put your own value in.`,
    steps: (s) => [`Open ${s}.`, 'Replace the template text with your real value, such as the sheet ID or channel.'] },
  noTrigger: { level: 'soon', title: 'Nothing starts it', what: () => 'There is no trigger, so it can’t run by itself.', steps: () => ['Add a trigger, such as Webhook, Schedule or an app trigger, at the start.'] },
  noHistory: { level: 'first', title: 'Failed runs are not kept', what: () => 'This workflow throws away failed runs, so there is nothing to look at when something goes wrong.',
    steps: () => [SETTINGS, 'Set “Save failed production executions” to “Save”.'] },
  timezone: { level: 'tidy', title: 'The schedule has no timezone of its own', what: () => 'It uses the timezone of the n8n server. If that isn’t yours, “9 AM” is not your 9 AM.', steps: () => [SETTINGS, 'Choose your “Timezone”, then save.'] },
  oldNode: { level: 'tidy', title: 'Uses steps n8n has replaced', what: (s, hit) => `“${hit.node}” still works, but n8n now offers ${hit.detail} and puts its fixes there.`, steps: () => ['Add the newer step, copy the settings over, and test it.', 'Delete the old step.'] },
  community: { level: 'tidy', title: 'Needs a plugin', what: (s, hit) => `“${hit.node}” comes from “${hit.detail}”, which is not part of n8n. It is missing anywhere that plugin isn’t installed.`, steps: () => ['Install the plugin on every n8n you use this on, under Settings, “Community nodes”.', 'Check who makes it before you update. It can read what passes through it.'] },
  names: { level: 'tidy', title: 'Names that don’t say what a step does', what: () => 'When a run fails, n8n shows the step’s name. “HTTP Request2” won’t tell you what broke.', steps: () => ['Rename each step after its job, such as “Get customer”.'] },
});

// How urgent a finding is. A stop that your error workflow reports can wait.
const levelOf = (code, soft) => (soft ? 'tidy' : GUIDE[code].level);
const TOLD = 'The run stops, but your error workflow tells you, so this can wait.';

const STATUS = { silent: 'Success', crashed: 'Error', caught: 'Error' };

function toProblems(found) {
  const groups = Map.groupBy(found, (f) => f.code);
  return [...groups].map(([code, list]) => {
    const { title, what, steps } = GUIDE[code];
    const nodes = [...new Set(list.map((f) => f.hit.node).filter(Boolean))];
    const step = nodes.length === 1 ? `“${nodes[0]}”` : 'each step in the list';
    const [{ hit, replay }] = [...list].sort((a, b) => Boolean(b.replay?.failed) - Boolean(a.replay?.failed));
    const soft = list.every((f) => f.hit.verdict === 'caught');
    return { code, title, level: levelOf(code, soft), what: soft ? `${what(step, hit)} ${TOLD}` : what(step, hit), steps: steps(step), nodes, replay: replay ?? null, status: replay ? replay.status : null };
  }).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || b.nodes.length - a.nodes.length);
}

const worstLevel = (levels) => LEVELS.find((level) => levels.includes(level)) ?? null;

/** Checks in the order people see them. `run` does the work at that moment. */
export function planChecks(graph, workflow, { hasAlarm = graph.hasAlarm } = {}) {
  const g = { ...graph, hasAlarm };
  const disasters = DISASTERS.map((d) => ({ id: d.id, title: d.title, ok: `Copes when ${d.title.charAt(0).toLowerCase()}${d.title.slice(1)}`, kind: 'disaster', run: () => {
    const result = runDisaster(d, g);
    const hits = result.hits.filter((h) => h.codes.length);
    return { scope: [...new Set(result.hits.map((h) => h.node))], bad: [...new Set(hits.map((h) => h.node))], result,
      level: worstLevel(hits.flatMap((hit) => hit.codes.map((code) => levelOf(code, hit.verdict === 'caught')))), told: result.verdict === 'caught',
      found: hits.flatMap((hit) => hit.codes.map((code) => ({ code, hit, replay: { ...result, ...hit, failed: hit.verdict !== 'caught', status: d.id === 'noreply' ? 'Waiting' : STATUS[hit.verdict], path: g.pathTo(g.byName.get(hit.node)) } }))) };
  } }));
  const audits = AUDIT.map((check) => ({ id: check.id, title: check.title, ok: check.ok, kind: 'build', run: () => {
    const { scope, hits } = runCheck(check, g, workflow);
    return { scope, bad: hits.map((h) => h.node).filter(Boolean), level: hits.length ? levelOf(check.id) : null, told: false, found: hits.map((hit) => ({ code: check.id, hit, replay: null })) };
  } }));
  return [...disasters, ...audits];
}

export function buildReport(outcomes) {
  const results = outcomes.filter((o) => o.result).map((o) => o.result);
  const tested = results.filter((r) => r.applies);
  const ran = outcomes.filter((o) => o.scope.length);
  return {
    results, total: tested.length, survived: tested.filter((r) => !r.failed).length,
    problems: toProblems(outcomes.flatMap((o) => o.found)),
    passed: ran.filter((o) => !o.found.length), skipped: outcomes.filter((o) => !o.scope.length), ran: ran.length,
  };
}

// Only steps that read data get a retry. Repeating a read is harmless; repeating a send is not.
const canRetry = (g, n) => g.isService(n) && !n.retryOnFail && (isRead(n) || (shortType(n) === 'httpRequest' && /^GET$/i.test(n.parameters?.method ?? 'GET')));

export function withSafeFixes(workflow, graph) {
  const names = new Set(graph.live.filter((n) => canRetry(graph, n)).map((n) => n.name));
  return {
    count: names.size,
    workflow: { ...workflow, nodes: workflow.nodes.map((n) => (names.has(n.name) ? { ...n, retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 } : n)) },
  };
}
