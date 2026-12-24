// Runs the checks one by one. Each line is a check that runs at that moment on this workflow.
// The work takes milliseconds, so the pace is set for people to follow along.
import { LEVELS } from '../engine/problems.js';
import { $, make, makeIcon, count, pause } from './dom.js';

const TOTAL_MS = 8400;
const LAST_LOOK_MS = 700;
const MAX_LOOKS = 5;
const worse = (a, b) => LEVELS.find((level) => level === a || level === b);
const weigh = (scope) => (scope.length ? 1 + Math.min(scope.length, 12) / 12 : 0.4);

function addLine(title) {
  const note = make('small', { textContent: 'Looking for steps it applies to' });
  const mark = make('span', { className: 'spin' });
  const line = make('li', {}, mark, make('span', { textContent: title }), note);
  $('log').append(line);
  $('log').scrollTop = $('log').scrollHeight;
  const read = (names) => { note.textContent = `Reading “${names[0]}”${names.length > 1 ? ` and ${names.length - 1} more` : ''}`; };
  const finish = ({ scope, found, bad, level, told, result }) => {
    const tone = !scope.length ? 'skip' : !found.length ? 'good' : level === 'first' || result?.failed ? 'bad' : 'warn';
    line.dataset.tone = tone;
    mark.replaceWith(makeIcon({ skip: 'remove', bad: 'warning', warn: 'warning', good: 'check_circle' }[tone]));
    note.textContent = !scope.length ? 'Nothing to check' : `${count(scope.length, 'step')} read${found.length ? `, ${bad.length ? `${bad.length} to fix` : '1 to fix'}` : ''}${told ? '. It stops, but you get told' : ''}`;
  };
  return { read, finish };
}

/** Returns every outcome, or null when the visitor leaves before the end. */
export async function runScan(checks, stage, signal) {
  $('log').replaceChildren();
  $('bar').setAttribute('aria-valuemax', checks.length);
  const bar = $('bar').firstElementChild;
  const flags = new Map();
  const outcomes = [];
  const progress = () => {
    const found = outcomes.filter((o) => o.found.length).length;
    $('bar').setAttribute('aria-valuenow', outcomes.length);
    bar.style.transform = `scaleX(${outcomes.length / checks.length})`;
    $('scan-done').textContent = `${outcomes.length} of ${checks.length} checks`;
    $('scan-found').textContent = found ? `${found} with problems` : '';
  };
  progress();
  stage.flag(flags);
  stage.fit();

  let remaining = TOTAL_MS;
  for (const [i, check] of checks.entries()) {
    const line = addLine(check.title);
    const outcome = { ...check, ...check.run() };
    // Busy checks stay longer, and the rest of the time is shared out evenly.
    const share = Math.min(remaining, (remaining / (checks.length - i)) * (i === checks.length - 1 ? 1 : weigh(outcome.scope) / 1.2));
    remaining -= share;
    // Step through what this check reads, a few steps at a time when there are many.
    const size = Math.max(1, Math.ceil(outcome.scope.length / MAX_LOOKS));
    const looks = Array.from({ length: Math.max(1, Math.ceil(outcome.scope.length / size)) }, (_, n) => outcome.scope.slice(n * size, (n + 1) * size));
    for (const names of looks) {
      stage.probe(names);
      if (names.length) line.read(names);
      await pause(share / looks.length, signal);
      if (signal.aborted) break;
    }
    if (signal.aborted) { stage.probe([]); return null; }
    line.finish(outcome);
    outcomes.push(outcome);
    outcome.bad.forEach((name) => flags.set(name, { count: (flags.get(name)?.count ?? 0) + 1, level: worse(flags.get(name)?.level, outcome.level) }));
    if (outcome.bad.length) stage.flag(flags);
    progress();
  }
  stage.probe([]);
  $('scan-title').textContent = 'All checks done';
  await pause(LAST_LOOK_MS, signal);
  return signal.aborted ? null : outcomes;
}
