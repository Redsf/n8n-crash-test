import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkflow, buildGraph, WorkflowError } from '../js/engine/graph.js';
import { crashTest } from '../js/engine/disasters.js';

const node = (name, type, extra = {}) => ({ name, type: `n8n-nodes-base.${type}`, position: [0, 0], parameters: {}, ...extra });
const chain = (...names) => Object.fromEntries(names.slice(0, -1).map((n, i) => [n, { main: [[{ node: names[i + 1], type: 'main', index: 0 }]] }]));
const run = (wf, options) => {
  const g = buildGraph(readWorkflow(JSON.stringify(wf)));
  const report = crashTest(g, options);
  return { ...report, by: Object.fromEntries(report.results.map((r) => [r.id, r])) };
};
const slack = (extra) => node('Slack', 'slack', extra);
const simple = (slackExtra = {}, settings = {}) => ({
  nodes: [node('Hook', 'webhook'), slack(slackExtra)], connections: chain('Hook', 'Slack'), settings,
});

test('rejects empty, broken and non-n8n input with a readable message', () => {
  for (const bad of ['', '{"nodes": [', '{"a":1}', 'null', '[]', '{"nodes":[]}']) {
    assert.throws(() => readWorkflow(bad), WorkflowError, bad);
  }
});
test('survives hostile or malformed connection data', () => {
  const wf = { nodes: [node('__proto__', 'webhook'), slack()], connections: { x: null, Slack: { main: [null, [{ node: 'ghost' }]] } } };
  assert.doesNotThrow(() => run(wf));
});
test('a failing node without an error workflow crashes unseen', () => {
  assert.equal(run(simple()).by.login.verdict, 'crashed');
});
test('an error workflow catches the crash', () => {
  assert.equal(run(simple({}, { errorWorkflow: 'abc' })).by.login.verdict, 'caught');
  assert.equal(run(simple(), { hasAlarm: true }).by.login.verdict, 'caught');
});
test('a disabled error trigger does not count as an alarm', () => {
  const wf = simple();
  const withTrigger = (disabled) => ({
    ...wf, nodes: [...wf.nodes, node('Oops', 'errorTrigger', { disabled }), node('Tell me', 'gmail')],
    connections: { ...wf.connections, ...chain('Oops', 'Tell me') },
  });
  assert.equal(run(withTrigger(true)).by.login.verdict, 'crashed');
  assert.equal(run(withTrigger(false)).by.login.verdict, 'caught');
});
test('continue-on-error is a silent failure, shown as Success', () => {
  for (const extra of [{ onError: 'continueRegularOutput' }, { continueOnFail: true }]) {
    const { login } = run(simple(extra)).by;
    assert.equal(login.verdict, 'silent');
    assert.equal(login.status, 'Success');
  }
});
test('retry survives a short outage but not an expired login', () => {
  const { by } = run(simple({ retryOnFail: true }));
  assert.equal(by.outage.verdict, 'survived');
  assert.equal(by.login.verdict, 'crashed');
});
test('error output only helps when it is connected', () => {
  const wf = simple({ onError: 'continueErrorOutput' });
  assert.equal(run(wf).by.login.verdict, 'silent');
  const wired = {
    ...wf, nodes: [...wf.nodes, node('Log', 'noOp')],
    connections: { ...wf.connections, Slack: { main: [[], [{ node: 'Log', type: 'main', index: 0 }]] } },
  };
  assert.equal(run(wired).by.login.verdict, 'survived');
});
test('an empty lookup matters for events, not for schedules', () => {
  const wf = (trigger, extra = {}) => ({
    nodes: [node('Start', trigger), node('Find', 'googleSheets', { parameters: { operation: 'read' }, ...extra }), node('Check', 'if')],
    connections: chain('Start', 'Find', 'Check'),
  });
  assert.equal(run(wf('webhook')).by.empty.verdict, 'silent');
  assert.equal(run(wf('webhook', { alwaysOutputData: true })).by.empty.verdict, 'survived');
  assert.equal(run(wf('scheduleTrigger')).by.empty.applies, false);
});
test('webhook checks: stranger, repeat, missing field', () => {
  const open = run(simple()).by;
  assert.deepEqual([open.stranger.verdict, open.twice.verdict, open.blank.verdict], ['silent', 'silent', 'silent']);
  const safe = run({
    nodes: [node('Hook', 'webhook', { parameters: { authentication: 'headerAuth' } }), node('Once', 'removeDuplicates'), node('Valid?', 'if'), slack()],
    connections: chain('Hook', 'Once', 'Valid?', 'Slack'),
  }).by;
  assert.deepEqual([safe.stranger.verdict, safe.twice.verdict, safe.blank.verdict], ['survived', 'survived', 'survived']);
});
test('a model failure is judged by the agent it belongs to', () => {
  const wf = {
    nodes: [node('Start', 'scheduleTrigger'), node('Agent', 'agent', { onError: 'continueRegularOutput' }), node('Model', 'lmChatOpenAi')],
    connections: { ...chain('Start', 'Agent'), Model: { ai_languageModel: [[{ node: 'Agent', type: 'ai_languageModel', index: 0 }]] } },
  };
  const { login } = run(wf).by;
  assert.equal(login.verdict, 'silent');
  assert.deepEqual(login.path, ['Start', 'Agent']);
});
test('broken AI answers: unguarded JSON.parse fails, try/catch survives', () => {
  const wf = (jsCode) => ({
    nodes: [node('Start', 'scheduleTrigger'), node('Agent', 'agent'), node('Read', 'code', { parameters: { jsCode } })],
    connections: chain('Start', 'Agent', 'Read'),
  });
  assert.equal(run(wf('return JSON.parse($json.output)')).by.nonsense.verdict, 'crashed');
  assert.equal(run(wf('try { JSON.parse(x) } catch (e) {}')).by.nonsense.verdict, 'survived');
});
test('approval without a time limit waits forever', () => {
  const ask = (options) => run(simple({ parameters: { operation: 'sendAndWait', options } })).by.noreply;
  assert.equal(ask({}).status, 'Waiting');
  assert.equal(ask({ limitWaitTime: { values: {} } }).verdict, 'survived');
});
test('disabled and unconnected nodes are not tested', () => {
  const wf = simple({ disabled: true });
  assert.equal(run({ ...wf, nodes: [...wf.nodes, node('Loose', 'gmail')] }).by.login.applies, false);
});
test('score counts only disasters that apply', () => {
  const r = run(simple());
  assert.equal(r.total, r.results.filter((x) => x.applies).length);
  assert.ok(r.survived <= r.total);
});
test('a check on the failed step\'s own result counts as noticing', () => {
  const wf = (leftValue) => ({
    nodes: [node('Start', 'scheduleTrigger'), slack({ onError: 'continueRegularOutput' }), node('OK?', 'if', { parameters: { leftValue } }), node('Log', 'googleSheets', { parameters: { operation: 'append' } })],
    connections: chain('Start', 'Slack', 'OK?', 'Log'),
  });
  assert.notEqual(run(wf('={{ $json.ok }}')).by.login.verdict, 'silent');
  const missed = run(wf("={{ $('Start').item.id }}")).by.login;
  assert.equal(missed.verdict, 'silent');
  assert.match(missed.story, /“Log” still runs as if it worked/);
});
test('signing a challenge is not a caller check, comparing a signature is', () => {
  const wf = (...rest) => ({ nodes: [node('Hook', 'webhook'), node('Sign', 'crypto', { credentials: { crypto: {} } }), ...rest, slack()], connections: chain('Hook', 'Sign', ...rest.map((n) => n.name), 'Slack') });
  assert.equal(run(wf()).by.stranger.verdict, 'silent');
  assert.equal(run(wf(node('Real?', 'if', { parameters: { leftValue: "={{ $json.headers['x-slack-signature'] === $json.expected }}" } }))).by.stranger.verdict, 'survived');
  assert.equal(run(wf()).by.login.node, 'Slack');
});
test('reading the event back from the sending app counts as a caller check', () => {
  const ask = (credentials) => run({
    nodes: [node('Hook', 'webhook'), node('Read back', 'httpRequest', { credentials, parameters: { url: '=https://api.stripe.com/v1/events/{{ $json.body.id }}' } })],
    connections: chain('Hook', 'Read back'),
  }).by.stranger.verdict;
  assert.equal(ask({ stripeApi: { id: '1' } }), 'survived');
  assert.equal(ask(undefined), 'silent');
});
test('a later step that asks for the error by name counts as noticing', () => {
  const wf = (text) => ({
    nodes: [node('Start', 'scheduleTrigger'), slack({ onError: 'continueRegularOutput' }), node('A', 'set'), node('B', 'set'), node('Write', 'chainLlm', { parameters: { text } })],
    connections: chain('Start', 'Slack', 'A', 'B', 'Write'),
  });
  assert.equal(run(wf("={{ $('Slack').item.json.error ? 'not sent' : 'sent' }}")).by.login.verdict, 'survived');
  assert.equal(run(wf("={{ $('Slack').item.json.ok }}")).by.login.verdict, 'silent');
});
test('a lookup shared with a schedule is not blamed for finding nothing', () => {
  const r = run({
    nodes: [node('Form', 'formTrigger'), node('Daily', 'scheduleTrigger'), node('Find', 'googleSheets', { parameters: { operation: 'read' } }), slack()],
    connections: { ...chain('Form', 'Find', 'Slack'), ...chain('Daily', 'Find') },
  });
  assert.equal(r.by.empty.applies, false);
});
