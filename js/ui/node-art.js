// Draws one node's icon into an SVG, centred on a point.
import { GLYPHS, STROKES, BRANDS } from './node-icons.js';

const SVG = 'http://www.w3.org/2000/svg';
const GLYPH_BOX = 48;
const GLYPH_STEPS = 1536; // traced outlines use 1/32 of a canvas unit and point upwards
const LINE_BOX = 24;

export const el = (name, attrs = {}, parent = null) => {
  const element = document.createElementNS(SVG, name);
  Object.entries(attrs).forEach(([k, v]) => element.setAttribute(k, v));
  parent?.append(element);
  return element;
};

/** @param {{logo?: string, name?: string}} icon @param {number} size width of the finished icon in canvas units */
export function drawIcon(icon, parent, cx, cy, size = 40, round = false) {
  if (icon.logo) {
    return el('image', { href: `icons/${icon.logo}`, x: cx - size / 2, y: cy - size / 2, width: size, height: size }, parent);
  }
  if (GLYPHS[icon.name]) {
    const [tone, d] = GLYPHS[icon.name];
    // Helper nodes were traced at their own smaller size, so only the frame scales.
    const k = ((round ? 40 : size) * GLYPH_BOX) / 40 / GLYPH_STEPS;
    const half = (GLYPH_STEPS / 2) * k;
    return el('path', { d, class: `tone-${tone}`, transform: `translate(${cx - half} ${cy + half}) scale(${k} ${-k})` }, parent);
  }
  const brand = BRANDS[icon.name];
  const [tone, d] = brand ?? STROKES[icon.name] ?? STROKES.unknown;
  const side = brand ? size * 0.9 : size;
  const path = el('path', { d, transform: `translate(${cx - side / 2} ${cy - side / 2}) scale(${side / LINE_BOX})` }, parent);
  path.setAttribute('class', tone.startsWith('#') ? '' : `${brand ? 'tone' : 'line'}-${tone}`);
  if (tone.startsWith('#')) path.setAttribute('fill', tone);
  return path;
}
