// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { Canceller, NOTHING } = createRequire(import.meta.url)('./cancel.js');

function fakes() {
  const audio = { src: 'http://radio.example/stream' };
  const cutter = { cuts: 0, cut() { this.cuts++; } };
  return { audio, cutter, canceller: new Canceller(audio, cutter) };
}

test('a station still connecting is let go at once', () => {
  const { audio, cutter, canceller } = fakes();
  assert.equal(canceller.cancel('BUFFERING'), true);
  assert.equal(audio.src, NOTHING);
  assert.equal(cutter.cuts, 1);
});

test('a station already sounding or paused is left to the framework', () => {
  for (const player of ['PLAYING', 'PAUSED', 'IDLE']) {
    const { audio, cutter, canceller } = fakes();
    assert.equal(canceller.cancel(player), false);
    assert.equal(audio.src, 'http://radio.example/stream');
    assert.equal(cutter.cuts, 0);
  }
});

test('a station the framework starts after it was let go is let go again', () => {
  const { audio, canceller } = fakes();
  canceller.cancel('BUFFERING');
  audio.src = 'http://radio.example/stream';
  canceller.started();
  assert.equal(audio.src, NOTHING);
});

test('the next station asked for plays', () => {
  const { audio, canceller } = fakes();
  canceller.cancel('BUFFERING');
  canceller.loading();
  audio.src = 'http://radio.example/other';
  canceller.started();
  assert.equal(audio.src, 'http://radio.example/other');
});
