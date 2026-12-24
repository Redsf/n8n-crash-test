// The n8n-style canvas: draws the workflow, pans and zooms, and drives each disaster into its node.
import { DISASTER_ICONS, iconText } from './icons.js';
import { lookOf } from './node-look.js';
import { el, drawIcon } from './node-art.js';

const GRID = 16;
const DOT = 0.9;
const CORNER = 12;
const TRIGGER_CORNER = 36;
const PORT = 8;
const LABEL_WIDTH = 190;
const LINE = 20;
const LOOP_DROP = 130;
const LOOP_OUT = 40;
const ZOOM = { min: 0.08, max: 2, step: 1.25, fit: 1, readable: 0.3, start: 0.6 };
const TRAVEL_MS = 900;
const CAMERA_MS = 450;

const number = (v) => (Number.isFinite(v) ? v : 0);
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const ease = (t) => 1 - (1 - t) ** 3;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tween(ms, signal, draw) {
  if (calm() || signal?.aborted) { draw(1); return Promise.resolve(); }
  return new Promise((resolve) => {
    const start = performance.now();
    const frame = (now) => {
      const t = signal?.aborted ? 1 : clamp((now - start) / ms, 0, 1);
      draw(t);
      if (t < 1) requestAnimationFrame(frame); else resolve();
    };
    requestAnimationFrame(frame);
  });
}

// Names get two lines at most and subtitles one, like n8n.
function writeLines(target, words, x, y, width, most = 2) {
  const lines = [''];
  const line = el('tspan', { x, y }, target);
  for (const word of words.split(/\s+/)) {
    const joined = `${lines.at(-1)} ${word}`.trim();
    line.textContent = joined;
    if (!lines.at(-1) || line.getComputedTextLength() <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  const shown = lines.length > most ? [...lines.slice(0, most - 1), lines.slice(most - 1).join(' ')] : lines;
  line.remove();
  shown.forEach((content, i) => {
    const row = el('tspan', { x, y: y + i * LINE }, target);
    row.textContent = content;
    let cut = content;
    while (row.getComputedTextLength() > width && cut.length > 1) { cut = cut.slice(0, -1); row.textContent = `${cut.trimEnd()}…`; }
  });
  return shown.length;
}

const bodyPath = ({ width: w, height: h, trigger }) => {
  const l = trigger ? Math.min(TRIGGER_CORNER, h / 2) : CORNER;
  const r = CORNER;
  return `M${l} 0H${w - r}a${r} ${r} 0 0 1 ${r} ${r}V${h - r}a${r} ${r} 0 0 1 ${-r} ${r}H${l}a${l} ${l} 0 0 1 ${-l} ${-l}V${l}a${l} ${l} 0 0 1 ${l} ${-l}Z`;
};

function drawNode(look, parent) {
  const { width: w, height: h } = look;
  const round = look.shape === 'round';
  const frame = (cls) => (round ? el('rect', { class: cls, width: w, height: h, rx: h / 2 }, body) : el('path', { class: cls, d: bodyPath(look) }, body));
  const body = el('g', { class: 'body' }, parent);
  frame('face');
  frame('progress').setAttribute('pathLength', 100);
  drawIcon(look.icon, body, look.inside ? 40 : w / 2, h / 2, round ? 30 : 40, round);

  const title = el('text', { class: look.inside ? 'title inside' : 'title' }, body);
  if (look.inside) {
    const rows = writeLines(title, look.title, 80, h / 2 + 5, w - 92);
    if (rows > 1) title.setAttribute('transform', `translate(0 ${-LINE / 2})`);
  } else {
    const rows = writeLines(title, look.title, w / 2, h + 23, LABEL_WIDTH);
    if (look.subtitle) writeLines(el('text', { class: 'subtitle' }, body), look.subtitle, w / 2, h + 23 + rows * LINE, LABEL_WIDTH - 20, 1);
  }
  if (look.trigger) el('text', { class: 'bolt', x: -22, y: h / 2 }, body).textContent = iconText('bolt');
  look.badges.forEach((name, i) => { el('text', { class: 'badge', x: w - 15 - 18 * (look.badges.length - 1 - i), y: 15 }, body).textContent = iconText(name); });

  look.inputs.forEach(({ y, label }) => {
    el('circle', { class: 'port', cx: 0, cy: y, r: PORT }, body);
    if (label) el('text', { class: 'port-label before', x: -22, y }, body).textContent = label;
  });
  look.outputs.forEach(({ y, label }) => {
    el('circle', { class: 'port', cx: w, cy: y, r: PORT }, body);
    if (label) el('text', { class: 'port-label after', x: w + 13, y }, body).textContent = label;
  });
  const diamond = (x, y) => el('rect', { class: 'port', x: x - 6, y: y - 6, width: 12, height: 12, rx: 1, transform: `rotate(45 ${x} ${y})` }, body);
  look.helpers.forEach(({ x, label, needed }) => {
    diamond(x, h);
    const tag = el('text', { class: 'port-label under', x, y: h + 22 }, body);
    tag.textContent = label;
    if (needed) el('tspan', { class: 'needed' }, tag).textContent = '*';
  });
  if (look.serves) {
    diamond(w / 2, 0);
    el('text', { class: 'port-label under', x: w / 2, y: -20 }, body).textContent = look.serves;
  }
  el('text', { class: 'state', x: round ? w - 16 : w - 15, y: h - 15 }, body);
}

function wirePath(a, b) {
  if (b.x - a.x > -PORT) {
    const bend = Math.max(Math.abs(b.x - a.x) / 2, 30);
    return a.y === b.y ? `M${a.x} ${a.y}H${b.x}` : `M${a.x} ${a.y}C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x - 12} ${b.y}H${b.x}`;
  }
  // A wire that goes back drops below the nodes, as in n8n.
  const low = a.y + LOOP_DROP;
  const up = Math.sign(b.y - low) || -1;
  const r = Math.min(GRID, Math.abs(b.y - low) / 2);
  const right = a.x + LOOP_OUT;
  const left = b.x - LOOP_OUT;
  return `M${a.x} ${a.y}H${right - GRID}q${GRID} 0 ${GRID} ${GRID}V${low - GRID}q0 ${GRID} ${-GRID} ${GRID}H${left + r}q${-r} 0 ${-r} ${up * r}V${b.y - up * r}q0 ${up * r} ${r} ${up * r}H${b.x}`;
}
const helperPath = (a, b) => {
  const bend = Math.max(20, (b.y - a.y) / 2);
  return `M${a.x} ${a.y}C${a.x} ${a.y + bend} ${b.x} ${b.y - bend} ${b.x} ${b.y}`;
};

let stages = 0;

/** `thumb` draws a still preview that opens close to the first steps. */
export function createStage(svg, { thumb = false } = {}) {
  stages += 1;
  const dotsId = `dots-${stages}`;
  const startZoom = thumb ? 0.5 : ZOOM.start;
  let nodes = new Map();
  let wires = [];
  let bounds = { x: 0, y: 0, w: 100, h: 100 };
  let view = { x: 0, y: 0, k: 1 };
  let size = { w: 0, h: 0 };
  let follow = null; // the view to keep when the window changes size, until the visitor moves the canvas
  let marker = null;

  const measure = () => { const { width, height } = svg.getBoundingClientRect(); size = { w: Math.max(1, width), h: Math.max(1, height) }; };
  // view.x and view.y are the centre of the screen in canvas units.
  function look(next) {
    view = next;
    const w = size.w / view.k;
    const h = size.h / view.k;
    svg.setAttribute('viewBox', `${view.x - w / 2} ${view.y - h / 2} ${w} ${h}`);
    // Dots keep their size on screen, and thin out when zoomed far away.
    const gap = view.k < 0.4 ? GRID * 4 : view.k < 0.8 ? GRID * 2 : GRID;
    const dot = svg.querySelector('.dots circle');
    Object.entries({ width: gap, height: gap }).forEach(([key, v]) => dot?.parentNode.setAttribute(key, v));
    Object.entries({ cx: gap / 2, cy: gap / 2, r: DOT / view.k }).forEach(([key, v]) => dot?.setAttribute(key, v));
  }
  function fitted() {
    const k = clamp(Math.min(size.w / bounds.w, size.h / bounds.h), ZOOM.min, ZOOM.fit);
    return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2, k };
  }
  // When everything would be too small to read, open at the first step instead.
  function opening() {
    const whole = fitted();
    if (!thumb && whole.k >= ZOOM.readable) return whole;
    const first = [...nodes.values()].reduce((a, b) => (b.x < a.x ? b : a));
    return { x: first.x - 60 + size.w / startZoom / 2, y: first.y + first.look.height / 2 + 30, k: startZoom };
  }
  function moveTo(target, signal) {
    const from = { ...view };
    return tween(CAMERA_MS, signal, (t) => {
      const e = ease(t);
      look({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, k: from.k + (target.k - from.k) * e });
    });
  }
  function closeUp(name) {
    const { x, y, look: { width, height, helpers } } = nodes.get(name);
    const whole = fitted();
    const k = size.w < 640 ? 0.8 : 1;
    if (whole.k >= k) return whole;
    return { x: x + width / 2 - (size.w / k) * 0.12, y: y + height / 2 + (helpers.length ? 60 : 16), k };
  }
  function zoom(factor, at = null) {
    const k = clamp(view.k * factor, ZOOM.min, ZOOM.max);
    follow = null;
    if (!at) { moveTo({ ...view, k }); return; }
    const box = svg.getBoundingClientRect();
    const dx = at.clientX - box.left - size.w / 2;
    const dy = at.clientY - box.top - size.h / 2;
    look({ x: view.x + dx / view.k - dx / k, y: view.y + dy / view.k - dy / k, k });
  }

  function draw(graph) {
    svg.replaceChildren();
    nodes = new Map();
    const defs = el('defs', {}, svg);
    const dots = el('pattern', { id: dotsId, class: 'dots', width: GRID, height: GRID, patternUnits: 'userSpaceOnUse' }, defs);
    el('circle', {}, dots);
    const ground = el('rect', { fill: `url(#${dotsId})` }, svg);
    const wireLayer = el('g', {}, svg);
    const nodeLayer = el('g', {}, svg);
    for (const node of graph.nodes) {
      const look = lookOf(node, graph);
      const x = number(node.position?.[0]);
      const y = number(node.position?.[1]);
      const group = el('g', { class: `node${node.disabled ? ' off' : ''}`, transform: `translate(${x} ${y})` }, nodeLayer);
      drawNode(look, group);
      el('title', {}, group).textContent = node.name;
      nodes.set(node.name, { x, y, group, look });
    }
    wires = graph.edges.map((edge) => {
      const from = nodes.get(edge.from);
      const to = nodes.get(edge.to);
      if (edge.kind === 'main') {
        const out = from.look.outputs[edge.output] ?? { y: from.look.height / 2 };
        const into = to.look.inputs[edge.input] ?? { y: to.look.height / 2 };
        const b = { x: to.x, y: to.y + into.y };
        const group = el('g', { class: 'wire' }, wireLayer);
        const path = el('path', { d: wirePath({ x: from.x + from.look.width, y: from.y + out.y }, b) }, group);
        el('path', { class: 'tip', d: `M${b.x - 18} ${b.y - 6}L${b.x - 7} ${b.y}L${b.x - 18} ${b.y + 6}Z` }, group);
        return { ...edge, group, path };
      }
      const slot = to.look.helpers.find((h) => h.kind === edge.kind);
      const group = el('g', { class: 'wire helper' }, wireLayer);
      const path = el('path', { d: helperPath({ x: to.x + slot.x, y: to.y + to.look.height }, { x: from.x + from.look.width / 2, y: from.y }) }, group);
      return { ...edge, group, path };
    });
    marker = el('g', { class: 'marker', visibility: 'hidden' }, svg);
    el('circle', { r: 17 }, marker);
    el('text', {}, marker);

    const all = [...nodes.values()];
    const left = Math.min(...all.map((n) => n.x)) - 70;
    const top = Math.min(...all.map((n) => n.y)) - 50;
    bounds = { x: left, y: top, w: Math.max(...all.map((n) => n.x + n.look.width)) + 70 - left, h: Math.max(...all.map((n) => n.y + n.look.height)) + 90 - top };
    const reach = Math.max(bounds.w, bounds.h, 2000) * 5;
    Object.entries({ x: (Math.floor((left - reach) / GRID)) * GRID, y: (Math.floor((top - reach) / GRID)) * GRID, width: bounds.w + reach * 2, height: bounds.h + reach * 2 }).forEach(([k, v]) => ground.setAttribute(k, v));
    open();
  }

  function open() {
    measure();
    follow = opening;
    look(opening());
  }
  function fit() {
    measure();
    follow = fitted;
    moveTo(fitted());
  }

  function clear() {
    nodes.forEach(({ group }) => { group.classList.remove('bad', 'good', 'done', 'hit', 'running', 'picked'); group.querySelector('.state').textContent = ''; });
    wires.forEach(({ group }) => group.classList.remove('lit'));
    marker?.setAttribute('visibility', 'hidden');
    svg.querySelector('.ring')?.remove();
  }
  const setState = (name, tone, icon) => {
    const { group } = nodes.get(name);
    group.classList.remove('running');
    group.classList.add(tone);
    group.querySelector('.state').textContent = iconText(icon);
  };

  async function crash({ id, node, path, failed }, signal) {
    clear();
    follow = null;
    const target = nodes.get(node);
    target.group.classList.add('running');
    await moveTo(closeUp(node), signal);
    const route = path.slice(1).map((to, i) => wires.find((w) => w.from === path[i] && w.to === to && w.kind === 'main')).filter(Boolean);
    const helper = path.at(-1) === node ? null : wires.find((w) => w.from === node && w.to === path.at(-1));
    const steps = (helper ? [...route, helper] : route).map((wire) => ({ ...wire, length: wire.path.getTotalLength() }));
    const visible = steps.slice(-3);
    const pass = (wire) => {
      const behind = wire === helper || wire.kind !== 'main' ? wire.to : wire.from;
      if (behind !== node) setState(behind, 'done', 'check_circle');
      wire.group.classList.add('lit');
    };
    steps.slice(0, -3).forEach(pass);
    const end = { x: target.x + target.look.width / 2, y: target.y + target.look.height / 2 };
    const place = (x, y) => marker.setAttribute('transform', `translate(${x} ${y})`);
    marker.querySelector('text').textContent = iconText(DISASTER_ICONS[id]);
    marker.setAttribute('visibility', 'visible');
    const total = visible.reduce((sum, { length }) => sum + length, 0);
    let passed = -1;
    await tween(TRAVEL_MS, signal, (t) => {
      const k = t * t;
      if (!total) { place(end.x - 220 * (1 - k), end.y - 110 * (1 - k)); return; }
      let rest = total * k;
      let i = 0;
      while (i < visible.length - 1 && rest > visible[i].length) { rest -= visible[i].length; i += 1; }
      while (passed < i) { passed += 1; pass(visible[passed]); }
      const point = visible[i].path.getPointAtLength(rest);
      place(point.x, point.y);
    });
    marker.setAttribute('visibility', 'hidden');
    const tone = failed ? 'bad' : 'good';
    const { width, height, shape } = target.look;
    el('rect', { class: `ring ${tone}`, x: target.x, y: target.y, width, height, rx: shape === 'round' ? height / 2 : CORNER }, svg);
    setState(node, tone, failed ? 'warning' : 'check_circle');
    target.group.classList.add('hit');
  }

  const strip = (...names) => nodes.forEach(({ group }) => group.classList.remove(...names));
  // Shows which steps a check is reading right now.
  function probe(names) {
    strip('running');
    names.forEach((name) => nodes.get(name)?.group.classList.add('running'));
  }
  // Puts a number on each step that has problems.
  function flag(counts) {
    svg.querySelectorAll('.flag').forEach((f) => f.remove());
    counts.forEach(({ count, level }, name) => {
      const at = nodes.get(name);
      if (!at) return;
      const badge = el('g', { class: `flag ${level}`, transform: `translate(${at.look.shape === 'round' ? 12 : 4} 4)` }, at.group);
      el('circle', { r: 13 }, badge);
      el('text', {}, badge).textContent = count;
    });
  }
  // Moves the canvas to some steps and outlines them.
  function focus(names) {
    clear();
    const some = names.map((name) => nodes.get(name)).filter(Boolean);
    if (!some.length) { fit(); return; }
    some.forEach(({ group }) => group.classList.add('picked'));
    measure();
    follow = null;
    const edge = { left: Math.min(...some.map((n) => n.x)) - 130, top: Math.min(...some.map((n) => n.y)) - 70,
      right: Math.max(...some.map((n) => n.x + n.look.width)) + 130, bottom: Math.max(...some.map((n) => n.y + n.look.height)) + 80 };
    const k = clamp(Math.min(size.w / (edge.right - edge.left), size.h / (edge.bottom - edge.top)), ZOOM.min, ZOOM.fit);
    // When the steps are spread out, show the whole workflow instead of cutting off the rest.
    const whole = fitted();
    if (whole.k > k * 0.6) { moveTo(whole); return; }
    moveTo({ x: (edge.left + edge.right) / 2, y: (edge.top + edge.bottom) / 2, k });
  }

  // Drag to move. Pinch, or Ctrl/Cmd and scroll, to zoom. Plain scrolling still scrolls the page.
  let drag = null;
  const listen = thumb ? () => undefined : svg.addEventListener.bind(svg);
  listen('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, view };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add('dragging');
  });
  listen('pointermove', (event) => {
    if (!drag) return;
    follow = null;
    look({ ...view, x: drag.view.x - (event.clientX - drag.x) / view.k, y: drag.view.y - (event.clientY - drag.y) / view.k });
  });
  ['pointerup', 'pointercancel'].forEach((name) => listen(name, () => { drag = null; svg.classList.remove('dragging'); }));
  listen('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    zoom(Math.exp(-event.deltaY * 0.01), event);
  }, { passive: false });
  new ResizeObserver(() => { measure(); if (nodes.size) look(follow ? follow() : view); }).observe(svg);

  return { draw, crash, fit, probe, flag, focus, zoomIn: () => zoom(ZOOM.step), zoomOut: () => zoom(1 / ZOOM.step), rest: () => { clear(); open(); } };
}
