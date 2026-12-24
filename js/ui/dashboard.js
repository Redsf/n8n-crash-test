// The results screen: how many problems, where they are, and how to fix each one.
import { $, make, makeIcon, count } from './dom.js';
import { el } from './node-art.js';
import { miniIcon } from './review.js';
import { LEVELS } from '../engine/problems.js';

const LEVEL_NAMES = { first: 'Fix first', soon: 'Fix soon', tidy: 'Tidy up' };
const RING = { r: 26, gap: 3 };
const MAX_CHIPS = 12;

function drawRing({ results }) {
  const tested = results.filter((r) => r.applies).sort((a, b) => a.failed - b.failed);
  $('ring').replaceChildren();
  const length = 100 / Math.max(1, tested.length);
  const gap = tested.length > 1 ? RING.gap : 0;
  tested.forEach((r, i) => el('circle', {
    cx: 32, cy: 32, r: RING.r, pathLength: 100, class: r.failed ? 'bad' : 'good',
    'stroke-dasharray': `${length - gap} ${100 - length + gap}`, 'stroke-dashoffset': -i * length, transform: 'rotate(-90 32 32)',
  }, $('ring')));
}

function summary({ problems }) {
  const first = problems.filter((p) => p.level === 'first').length;
  if (!problems.length) return 'None of the checks found a problem.';
  if (!first) return `${count(problems.length, 'problem')} found, none urgent.`;
  const quiet = problems.filter((p) => p.status === 'Success').length;
  return `${count(problems.length, 'problem')} found, ${first} to fix first.${quiet ? ` n8n would still show “Success” for ${quiet} of the ${problems.length}.` : ''}`;
}

export function flagsFor(problems) {
  const names = [...new Set(problems.flatMap((p) => p.nodes))];
  return new Map(names.map((name) => {
    const mine = problems.filter((p) => p.nodes.includes(name));
    return [name, { count: mine.length, level: LEVELS.find((l) => mine.some((p) => p.level === l)) }];
  }));
}

export const fixListText = (name, { problems }) => [
  `${name}: ${count(problems.length, 'problem')} found`, '',
  ...problems.flatMap((p, i) => [`${i + 1}. ${p.title} (${LEVEL_NAMES[p.level].toLowerCase()})`, ...(p.nodes.length ? [`   Steps: ${p.nodes.join(', ')}`] : []), ...p.steps.map((s) => `   - ${s}`), '']),
].join('\n').trim();

export function showDashboard(report, { name, graph, stage }) {
  const { problems } = report;
  let level = null;
  let chosen = null;
  let playing = null;

  function advice(problem) {
    playing?.abort();
    chosen = problem;
    document.querySelectorAll('#problems button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.code === problem?.code)));
    if (!problem) {
      $('advice').replaceChildren(make('h2', { textContent: 'Nothing to fix here' }), make('p', { textContent: 'The checks that apply to this workflow all passed.' }));
      stage.fit();
      return;
    }
    stage.focus(problem.nodes);
    const head = make('header', {}, make('span', { className: `chip ${problem.level}`, textContent: LEVEL_NAMES[problem.level] }));
    if (problem.status) head.append(make('span', { className: `chip says ${problem.status.toLowerCase()}`, textContent: `n8n shows “${problem.status}”` }));
    const chips = problem.nodes.slice(0, MAX_CHIPS).map((step) => {
      const chip = make('button', { type: 'button', title: 'Show on the canvas' }, miniIcon(graph.byName.get(step)), step);
      chip.addEventListener('click', () => { playing?.abort(); stage.focus([step]); });
      return make('li', {}, chip);
    });
    if (problem.nodes.length > MAX_CHIPS) chips.push(make('li', { textContent: `and ${problem.nodes.length - MAX_CHIPS} more` }));
    const parts = [head, make('h2', { textContent: problem.title }), make('h3', { textContent: 'What happens' }), make('p', { textContent: problem.what })];
    if (chips.length) parts.push(make('h3', { textContent: chips.length === 1 ? 'Where' : `Where (${count(problem.nodes.length, 'step')})` }), make('ul', { className: 'chips' }, ...chips));
    parts.push(make('h3', { textContent: 'How to fix it' }), make('ol', { className: 'steps' }, ...problem.steps.map((s) => make('li', { textContent: s }))));
    if (problem.replay) {
      const watch = make('button', { type: 'button', className: 'button quiet' }, makeIcon('play_arrow'), 'Show it on the canvas');
      watch.addEventListener('click', async () => {
        playing?.abort();
        playing = new AbortController();
        $('slot-report').scrollIntoView({ block: 'nearest' });
        await stage.crash(problem.replay, playing.signal);
      });
      parts.push(watch);
    }
    $('advice').replaceChildren(...parts);
  }

  function list() {
    const shown = problems.filter((p) => !level || p.level === level);
    $('problems').replaceChildren(...shown.map((p) => {
      const button = make('button', { type: 'button', className: p.level }, make('strong', { textContent: p.title }),
        make('small', { textContent: p.nodes.length === 1 ? p.nodes[0] : p.nodes.length ? count(p.nodes.length, 'step') : 'Whole workflow' }));
      button.dataset.code = p.code;
      button.addEventListener('click', () => {
        advice(p);
        if (matchMedia('(max-width: 860px)').matches) document.querySelector('.detail').scrollIntoView();
      });
      return make('li', {}, button);
    }));
    advice(shown.includes(chosen) ? chosen : shown[0] ?? null);
  }

  $('report-title').textContent = name;
  $('report-note').textContent = summary(report);
  $('score').textContent = `${report.survived} of ${report.total}`;
  document.querySelector('.tile.score').hidden = !report.total;
  document.querySelector('.tiles').classList.toggle('no-score', !report.total);
  $('share').hidden = !report.total;
  $('copy-fixes').hidden = !problems.length;
  drawRing(report);
  $('levels').replaceChildren(...LEVELS.map((key) => {
    const total = problems.filter((p) => p.level === key).length;
    const tile = make('button', { type: 'button', className: `tile ${key}`, disabled: !total }, make('strong', { textContent: total }), LEVEL_NAMES[key]);
    tile.setAttribute('aria-pressed', 'false');
    tile.addEventListener('click', () => {
      level = level === key ? null : key;
      [...$('levels').children].forEach((t, i) => t.setAttribute('aria-pressed', String(LEVELS[i] === level)));
      list();
    });
    return tile;
  }));
  $('board').classList.toggle('clean', !problems.length);
  $('passed-count').textContent = `${report.passed.length} of ${report.ran}`;
  $('passed').replaceChildren(...report.passed.map((c) => make('li', {}, makeIcon('check_circle'), c.ok)));
  $('skipped').textContent = report.skipped.length ? `Didn’t apply here: ${report.skipped.map((c) => c.title.charAt(0).toLowerCase() + c.title.slice(1)).join('; ')}.` : '';
  stage.flag(flagsFor(problems));
  list();
}
