// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { StartClock } = createRequire(import.meta.url)('./start.js');

function run(steps) {
  let now = 1000;
  const clock = new StartClock(() => now);
  let last = null;
  for (const [ms, step, ahead] of steps) { now = 1000 + ms; last = step === 'chosen' ? clock.chosen() : clock.mark(step, ahead); }
  return last;
}

test('a slow start says where the time went', () => {
  assert.equal(
    run([[0, 'chosen'], [200, 'loadstart'], [900, 'loadedmetadata'], [14200, 'playing', 12.34]]),
    'Empezó en 14.2 s · pedida 0.2 · contesta 0.9 · audio junto 12.3 s');
});

test('a quick start says nothing', () => {
  assert.equal(run([[0, 'chosen'], [100, 'loadstart'], [400, 'loadedmetadata'], [4900, 'playing', 3]]), null);
});

test('a pause or a cut later on is not a start', () => {
  assert.equal(run([[0, 'chosen'], [100, 'loadstart'], [400, 'loadedmetadata'], [900, 'playing', 3], [60000, 'playing', 3]]), null);
});

test('choosing another station starts the count again, and only its own steps count', () => {
  assert.equal(
    run([[0, 'chosen'], [100, 'loadstart'], [9000, 'chosen'], [9500, 'loadstart'], [10000, 'loadedmetadata'], [16000, 'playing', 6]]),
    'Empezó en 7.0 s · pedida 0.5 · contesta 1.0 · audio junto 6.0 s');
});

test('the first mark of each step counts, and a step that never came is left out', () => {
  assert.equal(run([[0, 'chosen'], [300, 'loadstart'], [800, 'loadstart'], [8000, 'playing', NaN]]), 'Empezó en 8.0 s · pedida 0.3');
});
