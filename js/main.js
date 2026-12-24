import { readWorkflow, buildGraph, WorkflowError } from './engine/graph.js';
import { DISASTERS } from './engine/disasters.js';
import { AUDIT } from './engine/audit.js';
import { planChecks, buildReport, withSafeFixes } from './engine/problems.js';
import { createStage } from './ui/stage.js';
import { drawCard } from './ui/card.js';
import { DISASTER_ICONS } from './ui/icons.js';
import { $, make, makeIcon, count } from './ui/dom.js';
import { showReview } from './ui/review.js';
import { runScan } from './ui/scan.js';
import { showDashboard, fixListText } from './ui/dashboard.js';
import { SAMPLES } from './samples.js';

const SCREENS = ['home', 'work', 'report'];
const stage = createStage($('canvas'));
let current = null; // { workflow, graph, name, report }
let scan = null;

function stopScan() {
  scan?.abort();
  scan = null;
}

function go(screen) {
  stopScan();
  document.body.dataset.screen = screen;
  SCREENS.forEach((id) => { $(id).hidden = id !== screen; });
  document.querySelectorAll('.tabs button').forEach((tab) => {
    const id = tab.dataset.go;
    tab.disabled = (id === 'work' && !current) || (id === 'report' && !current?.report);
    if (id === screen) tab.setAttribute('aria-current', 'step'); else tab.removeAttribute('aria-current');
  });
  $('review').hidden = false;
  $('scan').hidden = true;
  if (screen !== 'home') $(`slot-${screen}`).append($('scene'));
  if (screen === 'work') { stage.flag(new Map()); stage.rest(); }
  scrollTo(0, 0);
}

function openReport() {
  go('report');
  showDashboard(current.report, { name: current.name, graph: current.graph, stage });
}

function showError(message) {
  ['error', 'work-error'].forEach((id) => { $(id).textContent = message; $(id).hidden = !message; });
}

function load(text, label) {
  try {
    const workflow = readWorkflow(text);
    const graph = buildGraph(workflow);
    const name = label ?? (typeof workflow.name === 'string' && workflow.name.trim() ? workflow.name.trim() : 'Your workflow');
    current = { workflow, graph, name, report: null };
    go('work');
    stage.draw(graph);
    showReview(graph, name);
    $('alarm').checked = false;
    $('alarm-row').hidden = graph.settingsKnown || graph.hasAlarm;
    showError('');
    $('work-title').focus({ preventScroll: true });
    return true;
  } catch (error) {
    if (!(error instanceof WorkflowError)) console.error(error);
    showError(error instanceof WorkflowError ? error.message : 'Something went wrong reading that workflow.');
    return false;
  }
}

async function check() {
  stopScan();
  scan = new AbortController();
  const { signal } = scan;
  const mine = current;
  const hasAlarm = mine.graph.hasAlarm || $('alarm').checked;
  $('review').hidden = true;
  $('scan').hidden = false;
  $('scan-title').textContent = 'Checking your workflow';
  $('scan-title').focus({ preventScroll: true });
  const outcomes = await runScan(planChecks(mine.graph, mine.workflow, { hasAlarm }), stage, signal);
  if (!outcomes) return;
  current = { ...mine, report: buildReport(outcomes) };
  openReport();
  $('report-title').focus({ preventScroll: true });
  const { count: fixes } = withSafeFixes(current.workflow, current.graph);
  $('quick').hidden = !fixes;
  $('quick-title').textContent = `Get a copy with retries added to ${count(fixes, 'step')}`;
  await drawCard($('card'), current.report);
}

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  make('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const cardBlob = () => new Promise((resolve, reject) => {
  $('card').toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png');
});
async function copy(button, write, label) {
  const text = button.querySelector('span:last-child');
  try { await write(); text.textContent = 'Copied'; } catch { text.textContent = 'Copy blocked by the browser'; }
  setTimeout(() => { text.textContent = label; }, 2500);
}

$('start').addEventListener('click', check);
$('fit').addEventListener('click', () => stage.fit());
$('zoom-in').addEventListener('click', stage.zoomIn);
$('zoom-out').addEventListener('click', stage.zoomOut);
$('save').addEventListener('click', async () => saveFile(await cardBlob(), 'n8n-crash-test.png'));
$('copy').addEventListener('click', () => copy($('copy'), () => navigator.clipboard.write([new ClipboardItem({ 'image/png': cardBlob() })]), 'Copy picture'));
$('copy-fixes').addEventListener('click', () => copy($('copy-fixes'), () => navigator.clipboard.writeText(fixListText(current.name, current.report)), 'Copy fix list'));
$('download').addEventListener('click', () => {
  const { workflow } = withSafeFixes(current.workflow, current.graph);
  const file = current.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'workflow';
  saveFile(new Blob([JSON.stringify(workflow, null, 2)], { type: 'application/json' }), `${file}-with-retries.json`);
});
document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.go === 'report') openReport(); else go(button.dataset.go);
}));

// A workflow can arrive by file, by the paste box, or by pasting or dropping anywhere on the page.
function loadOwn(text) {
  if (!text.trim() || !load(text)) return;
  $('paste').value = '';
}
$('paste').addEventListener('paste', () => setTimeout(() => loadOwn($('paste').value)));
$('paste').addEventListener('change', () => loadOwn($('paste').value));
$('file').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (file) loadOwn(await file.text());
  event.target.value = '';
});
document.addEventListener('paste', (event) => {
  if (event.target === $('paste')) return;
  loadOwn(event.clipboardData?.getData('text') ?? '');
});
const holdsFile = (event) => event.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', (event) => {
  if (!holdsFile(event)) return;
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dropping');
});
document.addEventListener('drop', async (event) => {
  if (!holdsFile(event)) return;
  event.preventDefault();
  document.body.classList.remove('dropping');
  const [file] = event.dataTransfer.files;
  if (file) loadOwn(await file.text());
});

SAMPLES.forEach(({ label, workflow }) => {
  const picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  picture.setAttribute('class', 'canvas');
  picture.setAttribute('aria-hidden', 'true');
  const steps = workflow.nodes.length;
  const button = make('button', { type: 'button' }, picture, make('strong', { textContent: label }), make('small', { textContent: count(steps, 'step') }));
  button.addEventListener('click', () => load(JSON.stringify(workflow), label));
  $('samples').append(button);
  createStage(picture, { thumb: true }).draw(buildGraph(readWorkflow(JSON.stringify(workflow))));
});
$('cover-disasters').append(...DISASTERS.map(({ id, title }) => make('li', {}, makeIcon(DISASTER_ICONS[id]), title)));
$('cover-build').append(...AUDIT.map(({ title }) => make('li', {}, title)));
go('home');
