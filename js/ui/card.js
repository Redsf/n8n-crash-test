// The shareable picture, drawn as an n8n canvas. It never includes workflow or node names.
import { DISASTER_ICONS } from './icons.js';

const INK = { canvas: '#171717', dot: '#323232', node: '#2b2b2b', port: '#636363', wire: '#4d4d4d', text: '#f4f4f5', soft: '#b0b0b4', bad: '#ef4a50', good: '#23b463' };
const BOARD = { left: 500, top: 45, right: 1150, gap: 50, rowGap: 24, height: 540 };
const ICONS = '"Material Symbols Outlined"';

function target(ctx, x, y, r) {
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK.canvas;
  [[-Math.PI / 2, 0], [Math.PI / 2, Math.PI]].forEach(([from, to]) => {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r * 0.88, from, to); ctx.fill();
  });
}

function wrap(ctx, text, width) {
  return text.split(' ').reduce((lines, word) => {
    const joined = `${lines.at(-1)} ${word}`.trim();
    return ctx.measureText(joined).width <= width ? [...lines.slice(0, -1), joined] : [...lines, word];
  }, ['']);
}

function port(ctx, x, y) {
  ctx.fillStyle = INK.node; ctx.strokeStyle = INK.port; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function node(ctx, result, { x, y, width, height }) {
  const tone = result.failed ? INK.bad : INK.good;
  ctx.fillStyle = INK.node; ctx.strokeStyle = tone; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(x, y, width, height, 12); ctx.fill(); ctx.stroke();
  port(ctx, x, y + height / 2);
  port(ctx, x + width, y + height / 2);
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillStyle = INK.text; ctx.font = `500 42px ${ICONS}`;
  ctx.fillText(DISASTER_ICONS[result.id], x + 48, y + height / 2);
  ctx.fillStyle = tone; ctx.font = `500 28px ${ICONS}`;
  ctx.fillText(result.failed ? 'warning' : 'check_circle', x + width - 25, y + height - 24);
  ctx.textAlign = 'left'; ctx.fillStyle = INK.text; ctx.font = '500 22px Geist, sans-serif';
  const lines = wrap(ctx, result.title, width - 126);
  const told = result.verdict === 'caught';
  const middle = y + height / 2 - (told ? 13 : 0);
  lines.forEach((line, i) => ctx.fillText(line, x + 84, middle + (i - (lines.length - 1) / 2) * 27));
  if (!told) return;
  ctx.fillStyle = INK.soft; ctx.font = '400 18px Geist, sans-serif';
  ctx.fillText('Stops, but you get told', x + 84, middle + ((lines.length - 1) / 2) * 27 + 28);
}

// Pairs of nodes joined by a wire, or one column when only a few disasters apply.
function layout(count) {
  const columns = count > 4 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const width = (BOARD.right - BOARD.left - BOARD.gap * (columns - 1)) / columns;
  const height = Math.min(118, (BOARD.height - BOARD.rowGap * (rows - 1)) / rows);
  const top = BOARD.top + (BOARD.height - rows * height - (rows - 1) * BOARD.rowGap) / 2;
  return Array.from({ length: count }, (_, i) => ({
    x: BOARD.left + (i % columns) * (width + BOARD.gap), y: top + Math.floor(i / columns) * (height + BOARD.rowGap), width, height,
  }));
}

export async function drawCard(canvas, { results, survived, total }) {
  const fonts = [['600 80px Geist', 'Survived'], ['500 22px Geist', 'Survived'], [`500 42px ${ICONS}`, 'warning']];
  await Promise.all(fonts.map(([font, text]) => document.fonts.load(font, text))).catch(() => undefined);
  const ctx = canvas.getContext('2d');
  const font = (weight, size) => { ctx.font = `${weight} ${size}px Geist, "Helvetica Neue", sans-serif`; };
  ctx.fillStyle = INK.canvas; ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = INK.dot;
  for (let x = 12; x < 1200; x += 24) for (let y = 12; y < 630; y += 24) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, Math.PI * 2); ctx.fill(); }

  target(ctx, 72, 76, 22);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK.text;
  font(600, 28); ctx.fillText('Crash Test for n8n', 108, 77);
  ctx.textBaseline = 'alphabetic';
  font(600, 210); ctx.fillText(String(survived), 42, 380);
  const wide = ctx.measureText(String(survived)).width;
  font(600, 64); ctx.fillStyle = INK.soft; ctx.fillText(`of ${total}`, 62 + wide, 380);
  ctx.fillStyle = INK.text; font(600, 36); ctx.fillText('disasters survived', 50, 440);
  ctx.fillStyle = INK.soft; font(400, 25); ctx.fillText('Would your workflow do better?', 50, 580);

  const tested = results.filter((r) => r.applies);
  const boxes = layout(tested.length);
  ctx.strokeStyle = INK.wire; ctx.lineWidth = 3;
  boxes.forEach((box, i) => {
    const after = boxes[i + 1];
    if (!after || after.y !== box.y) return;
    ctx.beginPath(); ctx.moveTo(box.x + box.width, box.y + box.height / 2); ctx.lineTo(after.x, after.y + after.height / 2); ctx.stroke();
  });
  tested.forEach((result, i) => node(ctx, result, boxes[i]));
  canvas.setAttribute('aria-label', `Score picture: ${survived} of ${total} disasters survived`);
}
