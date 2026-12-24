import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLES } from '../js/samples.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const skill = join(root, 'skills/n8n-crash-test');
const cli = (args, input) => spawnSync(process.execPath, [join(skill, 'scripts/crash.mjs'), ...args], { encoding: 'utf8', input });
const shop = SAMPLES[0].workflow;

function inFolder(t) {
  const folder = mkdtempSync(join(tmpdir(), 'crash-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return (name, data) => {
    const path = join(folder, name);
    if (data !== undefined) writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
    return path;
  };
}

test('the skill carries the same engine as the app', () => {
  const names = readdirSync(join(root, 'js/engine')).sort();
  assert.deepEqual(readdirSync(join(skill, 'scripts/engine')).sort(), names);
  for (const name of names) {
    assert.equal(readFileSync(join(skill, 'scripts/engine', name), 'utf8'), readFileSync(join(root, 'js/engine', name), 'utf8'), `${name}: run npm run copy-engine`);
  }
});

test('fixes.md explains every problem code', () => {
  const codes = [...readFileSync(join(root, 'js/engine/problems.js'), 'utf8').matchAll(/^  (\w+): \{/gm)].map((m) => m[1]);
  const headings = [...readFileSync(join(skill, 'references/fixes.md'), 'utf8').matchAll(/^### (.+)$/gm)].flatMap((m) => m[1].split(', '));
  assert.ok(codes.length > 20);
  assert.deepEqual(codes.filter((code) => !headings.includes(code)), []);
});

test('check gives the same score as the app, from a file or standard input', (t) => {
  const file = inFolder(t);
  const fromFile = JSON.parse(cli(['check', file('shop.json', shop), '--json']).stdout);
  const fromInput = JSON.parse(cli(['check', '-', '--json'], JSON.stringify(shop)).stdout);
  assert.equal(fromFile.disastersSurvived, 2);
  assert.equal(fromFile.disastersTested, 8);
  assert.equal(fromFile.problems.length, 7);
  assert.deepEqual(fromInput.problems, fromFile.problems);
});

test('check says when the error workflow is unknown, and --alarm answers it', () => {
  const { settings, ...copied } = shop;
  const run = (...flags) => JSON.parse(cli(['check', '-', '--json', ...flags], JSON.stringify(copied)).stdout);
  assert.equal(run().errorWorkflowUnknown, true);
  assert.equal(run('--alarm').errorWorkflowUnknown, false);
});

test('a folder lists the most urgent workflow first and names the files it skipped', (t) => {
  const file = inFolder(t);
  file('b-calm.json', SAMPLES[2].workflow);
  file('c-shop.json', shop);
  file('a-other.json', { hello: 1 });
  const result = JSON.parse(cli(['check', file(''), '--json']).stdout);
  assert.deepEqual(result.workflows.map((w) => w.file.split('/').pop()), ['c-shop.json', 'b-calm.json']);
  assert.equal(result.skipped.length, 1);
});

test('retries writes a copy and refuses to replace a file', (t) => {
  const file = inFolder(t);
  const path = file('shop.json', shop);
  const before = readFileSync(path, 'utf8');
  assert.equal(cli(['retries', path, '--out', file('fixed.json')]).status, 0);
  const fixed = JSON.parse(readFileSync(file('fixed.json'), 'utf8'));
  assert.equal(fixed.nodes.find((n) => n.name === 'Find Customer').retryOnFail, true);
  assert.notEqual(fixed.nodes.find((n) => n.name === 'Email Customer').retryOnFail, true);
  for (const args of [['--out', path], ['--out', file('fixed.json')], []]) assert.equal(cli(['retries', path, ...args]).status, 1);
  assert.equal(readFileSync(path, 'utf8'), before);
});

test('compare shows fixed, left and new problems with the steps that changed', (t) => {
  const file = inFolder(t);
  const change = (name, extra) => (n) => (n.name === name ? { ...n, ...extra } : n);
  const after = { ...shop, settings: { ...shop.settings, errorWorkflow: 'abc' }, nodes: shop.nodes.map(change('Email Customer', { type: 'n8n-nodes-base.gmail', parameters: { message: '={{ $("Gone").item.json.x }}' } })) };
  const result = JSON.parse(cli(['compare', file('a.json', shop), file('b.json', after), '--json']).stdout);
  assert.ok(result.fixed.some((p) => p.code === 'noAlarm'));
  assert.ok(result.new.some((p) => p.code === 'missingRef' && p.step === 'Email Customer'));
  assert.deepEqual(result.steps.changed.map((c) => c.step), ['Email Customer']);
  assert.deepEqual(result.connections, { added: [], removed: [] });
});

test('bad input gives one clear line and exit code 1', (t) => {
  const file = inFolder(t);
  for (const args of [[], ['check'], ['check', file('missing.json')], ['check', file('bad.json', '{oops')], ['check', 'x', '--what']]) {
    const run = cli(args);
    assert.equal(run.status, 1);
    assert.ok(run.stderr.length > 0 && !run.stderr.includes('    at '), run.stderr);
  }
});
