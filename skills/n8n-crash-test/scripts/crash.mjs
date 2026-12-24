#!/usr/bin/env node
// Command line for the crash test. Reads workflow files, never changes them, and never goes online.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readWorkflow, buildGraph, WorkflowError } from './engine/graph.js';
import { planChecks, buildReport, withSafeFixes } from './engine/problems.js';

const HELP = `Usage:
  crash.mjs check <file | folder | -> [--alarm] [--json]
  crash.mjs retries <file> --out <new file>
  crash.mjs compare <before> <after> [--alarm] [--json]

check     Runs 25 checks. "-" reads the workflow from standard input.
retries   Writes a copy with retries added to steps that only read data.
compare   Shows which problems are gone, left or new, and which steps changed.
--alarm   The workflow has an error workflow set that the file does not show.`;
const LEVEL_NAMES = { first: 'FIX FIRST', soon: 'FIX SOON', tidy: 'TIDY UP' };

class UsageError extends Error {}

function readFile(path) {
  try {
    return readFileSync(path === '-' ? 0 : path, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    throw new UsageError(`Can't read ${path}: ${error.code ?? error.message}`);
  }
}

function test(path, alarm) {
  const workflow = readWorkflow(readFile(path));
  const graph = buildGraph(workflow);
  const hasAlarm = graph.hasAlarm || alarm;
  const report = buildReport(planChecks(graph, workflow, { hasAlarm }).map((check) => ({ ...check, ...check.run() })));
  return { workflow, graph, report, alarmUnknown: !graph.settingsKnown && !hasAlarm };
}

const plain = ({ code, level, title, status, nodes, what, steps }) => ({ code, level, title, n8nShows: status, steps: nodes, whatHappens: what, howToFix: steps });
function summary(path, { workflow, report, alarmUnknown }) {
  return {
    file: path, name: workflow.name ?? null, disastersSurvived: report.survived, disastersTested: report.total,
    checksPassed: report.passed.length, checksRun: report.ran, errorWorkflowUnknown: alarmUnknown,
    problems: report.problems.map(plain), didNotApply: report.skipped.map((c) => c.title),
  };
}

function print(s) {
  const lines = [`${s.name ?? s.file}`, `Survives ${s.disastersSurvived} of ${s.disastersTested} disasters that apply. ${s.checksPassed} of ${s.checksRun} checks passed.`];
  if (s.errorWorkflowUnknown) lines.push('NOTE: this copy has no settings, so an error workflow may exist. Ask, then run again with --alarm if there is one.');
  if (!s.problems.length) lines.push('No problems found by the checks that apply.');
  s.problems.forEach((p, i) => {
    lines.push('', `${i + 1}. [${LEVEL_NAMES[p.level]}] ${p.title} (${p.code})`);
    if (p.steps.length) lines.push(`   Steps: ${p.steps.join(', ')}`);
    if (p.n8nShows) lines.push(`   n8n shows: ${p.n8nShows}`);
    lines.push(`   What happens: ${p.whatHappens}`, ...p.howToFix.map((step) => `   - ${step}`));
  });
  return lines.join('\n');
}

const SKIP = new Set(['node_modules', '.git']);
const jsonFiles = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  if (SKIP.has(entry.name)) return [];
  const path = join(folder, entry.name);
  if (entry.isDirectory()) return jsonFiles(path);
  return entry.name.endsWith('.json') ? [path] : [];
}).sort();

function checkFolder(folder, alarm) {
  const tested = [];
  const skipped = [];
  for (const path of jsonFiles(folder)) {
    try { tested.push(summary(path, test(path, alarm))); } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
      skipped.push({ file: path, reason: error.message });
    }
  }
  const urgent = (s) => s.problems.filter((p) => p.level === 'first').length;
  return { workflows: tested.sort((a, b) => urgent(b) - urgent(a) || b.problems.length - a.problems.length), skipped };
}

function printFolder({ workflows, skipped }) {
  const rows = workflows.map((s) => {
    const n = (level) => s.problems.filter((p) => p.level === level).length;
    return `${String(n('first')).padStart(5)} ${String(n('soon')).padStart(4)} ${String(n('tidy')).padStart(4)}  ${s.file}`;
  });
  return [`${workflows.length} workflows checked, most urgent first.`, 'first soon tidy  file', ...rows,
    ...(skipped.length ? ['', `${skipped.length} JSON files skipped (not a workflow this can read):`, ...skipped.map((s) => `  ${s.file}: ${s.reason}`)] : [])].join('\n');
}

const places = (report) => new Map(report.problems.flatMap((p) => (p.nodes.length ? p.nodes : ['(whole workflow)']).map((node) => [`${p.code}|${node}`, { code: p.code, title: p.title, step: node }])));
// Steps are matched by id when both files have one, so a renamed step shows as renamed.
function stepChanges(before, after) {
  const key = (n) => n.id ?? n.name;
  const old = new Map(before.nodes.map((n) => [key(n), n]));
  const now = new Map(after.nodes.map((n) => [key(n), n]));
  const shared = [...now].filter(([k]) => old.has(k)).map(([k, n]) => [old.get(k), n]);
  const fields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => f !== 'position' && JSON.stringify(a[f]) !== JSON.stringify(b[f]));
  return {
    added: [...now].filter(([k]) => !old.has(k)).map(([, n]) => n.name),
    removed: [...old].filter(([k]) => !now.has(k)).map(([, n]) => n.name),
    changed: shared.map(([a, b]) => ({ step: b.name, fields: fields(a, b) })).filter((c) => c.fields.length),
  };
}
const wires = (graph) => new Set(graph.edges.map((e) => `${e.from} -> ${e.to} (${e.kind} ${e.output}:${e.input})`));
const minus = (a, b) => [...a].filter((x) => !b.has(x));

function compare(beforePath, afterPath, alarm) {
  const [a, b] = [test(beforePath, alarm), test(afterPath, alarm)];
  const [old, now] = [places(a.report), places(b.report)];
  const pick = (from, keep) => [...from].filter(([k]) => keep(k)).map(([, v]) => v);
  return {
    survivedBefore: `${a.report.survived} of ${a.report.total}`, survivedAfter: `${b.report.survived} of ${b.report.total}`,
    fixed: pick(old, (k) => !now.has(k)), left: pick(now, (k) => old.has(k)), new: pick(now, (k) => !old.has(k)),
    steps: stepChanges(a.workflow, b.workflow), connections: { added: minus(wires(b.graph), wires(a.graph)), removed: minus(wires(a.graph), wires(b.graph)) },
  };
}

function printCompare(c) {
  const list = (title, items) => [`${title}: ${items.length || 'none'}`, ...items.map((item) => `  - ${item}`)];
  const problem = (p) => `${p.title} (${p.code}): ${p.step}`;
  return [`Disasters survived: ${c.survivedBefore} before, ${c.survivedAfter} after`, '',
    ...list('Fixed', c.fixed.map(problem)), ...list('Still there', c.left.map(problem)), ...list('NEW problems', c.new.map(problem)), '',
    ...list('Steps added', c.steps.added), ...list('Steps removed', c.steps.removed), ...list('Steps changed', c.steps.changed.map((s) => `${s.step}: ${s.fields.join(', ')}`)),
    ...list('Connections added', c.connections.added), ...list('Connections removed', c.connections.removed)].join('\n');
}

function addRetries(path, out) {
  if (!out) throw new UsageError('Say where the copy goes: --out <new file>');
  if (resolve(out) === resolve(path)) throw new UsageError('The copy needs a different name from the original.');
  if (existsSync(out)) throw new UsageError(`${out} already exists. Choose another name.`);
  const { workflow, graph } = test(path, false);
  const fixed = withSafeFixes(workflow, graph);
  writeFileSync(out, `${JSON.stringify(fixed.workflow, null, 2)}\n`);
  return `Added retries to ${fixed.count} ${fixed.count === 1 ? 'step that only reads' : 'steps that only read'} data. Saved ${out}`;
}

function parse(argv) {
  const flags = { alarm: false, json: false, out: null };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') { flags.out = argv[i + 1]; i += 1; } else if (argv[i] === '--alarm') flags.alarm = true;
    else if (argv[i] === '--json') flags.json = true;
    else if (argv[i].startsWith('--')) throw new UsageError(`Unknown option ${argv[i]}\n\n${HELP}`);
    else rest.push(argv[i]);
  }
  return { command: rest[0], files: rest.slice(1), ...flags };
}

function run(argv) {
  const { command, files, alarm, json, out } = parse(argv);
  const wanted = { check: 1, retries: 1, compare: 2 }[command];
  if (!wanted || files.length !== wanted) throw new UsageError(HELP);
  const show = (data, printer) => (json ? JSON.stringify(data, null, 2) : printer(data));
  if (command === 'retries') return addRetries(files[0], out);
  if (command === 'compare') return show(compare(...files, alarm), printCompare);
  const [path] = files;
  if (path !== '-' && existsSync(path) && statSync(path).isDirectory()) return show(checkFolder(path, alarm), printFolder);
  return show(summary(path, test(path, alarm)), print);
}

try {
  process.stdout.write(`${run(process.argv.slice(2))}\n`);
} catch (error) {
  if (!(error instanceof UsageError) && !(error instanceof WorkflowError)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
