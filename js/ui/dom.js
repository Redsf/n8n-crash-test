// Small helpers shared by the screens.
export const $ = (id) => document.getElementById(id);
export const make = (tag, props = {}, ...children) => {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
};
export const makeIcon = (name) => {
  const icon = make('span', { className: 'icon', textContent: name });
  icon.setAttribute('aria-hidden', 'true');
  return icon;
};
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const pause = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});
