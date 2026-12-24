import test from 'node:test';
import assert from 'node:assert/strict';
import { readWorkflow, buildGraph } from '../js/engine/graph.js';
import { planChecks, buildReport, withSafeFixes } from '../js/engine/problems.js';
import { stepRefs } from '../js/engine/audit.js';

const node = (name, type, parameters = {}, extra = {}) => ({ name, type: type.includes('.') ? type : `n8n-nodes-base.${type}`, position: [0, 0], parameters, ...extra });
const link = (...pairs) => pairs.reduce((all, [from, to, output = 0, input = 0]) => {
  const main = [...(all[from]?.main ?? [])];
  while (main.length <= output) main.push([]);
  main[output] = [...main[output], { node: to, type: 'main', index: input }];
  return { ...all, [from]: { main } };
}, {});
const check = (nodes, connections = {}, rest = {}) => {
  const wf = readWorkflow(JSON.stringify({ nodes, connections, settings: { errorWorkflow: 'x' }, ...rest }));
  const g = buildGraph(wf);
  const report = buildReport(planChecks(g, wf).map((c) => ({ ...c, ...c.run() })));
  return { ...report, codes: report.problems.map((p) => p.code), get: (code) => report.problems.find((p) => p.code === code), g, wf };
};
const start = node('Start', 'manualTrigger');

test('finds a link to a step that was renamed', () => {
  const r = check([start, node('Set', 'set', { a: "={{ $('Old name').item.json.id }}" })], link(['Start', 'Set']));
  assert.deepEqual(r.get('missingRef').nodes, ['Set']);
  assert.match(r.get('missingRef').what, /Old name/);
});
test('reads escaped and old-style step links, and leaves page selectors alone', () => {
  assert.deepEqual(stepRefs(node('X', 'code', { jsCode: "$('It\\'s').first(); $node[\"Two\"].json; $('div.title').text()" })), ["It's", 'Two']);
});
test('warns about a link to a side branch, but not to an earlier step', () => {
  const nodes = (ref) => [start, node('A', 'set'), node('B', 'set', { v: `={{ $('${ref}').first().json }}` })];
  assert.ok(check(nodes('A'), link(['Start', 'A'], ['Start', 'B'])).codes.includes('earlyRef'));
  assert.ok(!check(nodes('Start'), link(['Start', 'A'], ['Start', 'B'])).codes.includes('earlyRef'));
});
test('finds a key in plain text and never repeats it', () => {
  const key = `sk-ant-${'a1B2'.repeat(8)}`;
  const r = check([start, node('Call', 'httpRequest', { headers: [{ value: key }] })], link(['Start', 'Call']));
  assert.ok(r.get('secret'));
  assert.ok(!JSON.stringify(r.problems).includes(key));
});
test('a token that comes from an expression is not a plain key', () => {
  const r = check([start, node('Call', 'httpRequest', { auth: '=Bearer {{ $json.access_token_from_login_step }}' })], link(['Start', 'Call']));
  assert.ok(!r.codes.includes('secret'));
});
test('SQL: pasted values are flagged, parameters are not', () => {
  const sql = (query) => check([start, node('DB', 'postgres', { operation: 'executeQuery', query })], link(['Start', 'DB'])).codes.includes('sql');
  assert.equal(sql("=SELECT * FROM t WHERE a='{{ $json.a }}'"), true);
  assert.equal(sql('SELECT * FROM t WHERE a=$1'), false);
});
test('webhook replies must match the reply step', () => {
  const hook = (responseMode) => node('Hook', 'webhook', { responseMode });
  const reply = node('Reply', 'respondToWebhook');
  assert.ok(check([hook('responseNode'), node('S', 'set')], link(['Hook', 'S'])).codes.includes('noResponder'));
  assert.ok(check([hook('onReceived'), reply], link(['Hook', 'Reply'])).codes.includes('unusedResponder'));
  const good = check([hook('responseNode'), reply], link(['Hook', 'Reply'])).codes;
  assert.ok(!good.includes('noResponder') && !good.includes('unusedResponder'));
});
test('a loop must lead back to itself', () => {
  const nodes = [start, node('Loop', 'splitInBatches', {}, { typeVersion: 3 }), node('Work', 'set')];
  assert.ok(check(nodes, link(['Start', 'Loop'], ['Loop', 'Work', 1])).codes.includes('loop'));
  assert.ok(!check(nodes, link(['Start', 'Loop'], ['Loop', 'Work', 1], ['Work', 'Loop'])).codes.includes('loop'));
});
test('a merge needs two sides', () => {
  const nodes = [start, node('A', 'set'), node('M', 'merge')];
  assert.ok(check(nodes, link(['Start', 'M'])).codes.includes('merge'));
  assert.ok(!check(nodes, link(['Start', 'M'], ['Start', 'A'], ['A', 'M', 0, 1])).codes.includes('merge'));
});
test('an AI step needs a model', () => {
  const agent = node('Agent', '@n8n/n8n-nodes-langchain.agent');
  const model = node('Model', '@n8n/n8n-nodes-langchain.lmChatOpenAi');
  assert.ok(check([start, agent], link(['Start', 'Agent'])).codes.includes('noModel'));
  const wired = { ...link(['Start', 'Agent']), Model: { ai_languageModel: [[{ node: 'Agent', type: 'ai_languageModel', index: 0 }]] } };
  const codes = check([start, agent, model], wired).codes;
  assert.ok(!codes.includes('noModel') && !codes.includes('orphan'));
});
test('finds blanks, lost steps, old steps and plugins', () => {
  const r = check([start, node('Sheet', 'googleSheets', { id: 'REPLACE_WITH_SHEET_ID' }), node('Lost', 'set'), node('Old', 'functionItem'), node('Plug', 'n8n-nodes-foo.bar')],
    link(['Start', 'Sheet'], ['Sheet', 'Old'], ['Old', 'Plug']));
  assert.deepEqual(['placeholder', 'orphan', 'oldNode', 'community'].map((c) => r.get(c)?.nodes[0]), ['Sheet', 'Lost', 'Old', 'Plug']);
});
test('an error branch counts as running', () => {
  assert.ok(!check([start, node('Oops', 'errorTrigger'), node('Tell', 'slack')], link(['Oops', 'Tell'])).codes.includes('orphan'));
});
test('settings are only judged when the file includes them', () => {
  const nodes = [node('Daily', 'scheduleTrigger')];
  assert.ok(check(nodes).codes.includes('timezone'));
  assert.ok(!check(nodes, {}, { settings: undefined }).codes.includes('timezone'));
  assert.ok(check(nodes, {}, { settings: { saveDataErrorExecution: 'none' } }).codes.includes('noHistory'));
});
test('one missing alarm is one problem, however many steps it touches', () => {
  const r = check([start, node('A', 'slack'), node('B', 'gmail')], link(['Start', 'A'], ['A', 'B']), { settings: {} });
  assert.deepEqual(r.get('noAlarm').nodes.toSorted(), ['A', 'B']);
  assert.equal(r.problems.filter((p) => p.code === 'noAlarm').length, 1);
  assert.equal(r.problems[0].level, 'first');
});
test('a messy AI answer gets its own fix', () => {
  const r = check([start, node('Ask', '@n8n/n8n-nodes-langchain.agent'), node('Read', 'code', { jsCode: 'return JSON.parse($json.output)' })], link(['Start', 'Ask'], ['Ask', 'Read']));
  assert.deepEqual(r.get('aiBreaks').nodes, ['Read']);
  const parser = { ...link(['Start', 'Ask']), Parser: { ai_outputParser: [[{ node: 'Ask', type: 'ai_outputParser', index: 0 }]] } };
  const checked = check([start, node('Ask', '@n8n/n8n-nodes-langchain.agent'), node('Parser', '@n8n/n8n-nodes-langchain.outputParserStructured')], parser);
  assert.deepEqual(checked.get('aiNoRepair').nodes, ['Ask']);
});
test('safe fixes add a retry to reads only and leave the original alone', () => {
  const r = check([start, node('Read', 'googleSheets', { operation: 'read' }), node('Get', 'httpRequest'), node('Post', 'httpRequest', { method: 'POST' }), node('Send', 'gmail', { operation: 'send' })],
    link(['Start', 'Read'], ['Read', 'Get'], ['Get', 'Post'], ['Post', 'Send']));
  const fixed = withSafeFixes(r.wf, r.g);
  assert.equal(fixed.count, 2);
  assert.deepEqual(fixed.workflow.nodes.filter((n) => n.retryOnFail).map((n) => n.name), ['Read', 'Get']);
  assert.ok(r.wf.nodes.every((n) => !n.retryOnFail));
});

test('a stop that is reported counts as survived, and the live check agrees it can wait', () => {
  const nodes = [start, node('Slack', 'slack')];
  const run = (settings) => {
    const wf = readWorkflow(JSON.stringify({ nodes, connections: link(['Start', 'Slack']), settings }));
    const outcomes = planChecks(buildGraph(wf), wf).map((c) => ({ ...c, ...c.run() }));
    return { outage: outcomes.find((o) => o.id === 'outage'), report: buildReport(outcomes) };
  };
  const told = run({ errorWorkflow: 'x' });
  assert.deepEqual([told.outage.level, told.outage.told, told.outage.result.failed], ['tidy', true, false]);
  assert.match(told.report.problems.find((p) => p.code === 'noRetry').what, /tells you/);
  const silent = run({});
  assert.deepEqual([silent.outage.level, silent.outage.told, silent.outage.result.failed], ['first', false, true]);
});
