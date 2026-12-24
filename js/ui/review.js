// The panel beside the canvas before a check starts: what is in this workflow.
import { $, make, count } from './dom.js';
import { el, drawIcon } from './node-art.js';
import { appName, iconFor } from './node-look.js';
import { shortType } from '../engine/graph.js';

const AI_STEP = /^(agent|chain|lmChat|openAi|anthropic|googleGemini|informationExtractor|textClassifier|sentimentAnalysis)/;

export function miniIcon(node) {
  const svg = el('svg', { viewBox: '0 0 48 48', width: 20, height: 20, 'aria-hidden': 'true' });
  drawIcon(iconFor(node), svg, 24, 24, 40);
  return svg;
}

export function showReview(graph, name) {
  const ai = graph.nodes.filter((n) => AI_STEP.test(shortType(n)) && !/^lmChat/.test(shortType(n))).length;
  const facts = [['Steps', graph.nodes.length], ['Triggers', graph.triggers.length], ['Connections', graph.edges.length], ['AI steps', ai]];
  $('work-title').textContent = name;
  $('facts').replaceChildren(...facts.map(([label, value]) => make('div', {}, make('dt', { textContent: label }), make('dd', { textContent: value }))));
  const apps = [...Map.groupBy(graph.nodes, appName)].sort((a, b) => b[1].length - a[1].length);
  $('apps').replaceChildren(...apps.map(([label, nodes]) => {
    const row = make('li', {}, miniIcon(nodes[0]), make('span', { textContent: label }));
    if (nodes.length > 1) row.append(make('small', { textContent: `×${nodes.length}`, title: count(nodes.length, 'step') }));
    return row;
  }));
}
