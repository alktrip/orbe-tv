// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { readLogo, keepLogo, MAX_LENGTH } = createRequire(import.meta.url)('./logo.js');

const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

test('a logo sent by the phone is shown for its station', () => {
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: jpeg }, 'abc'), jpeg);
  // Inside a list the station id carries the list in front.
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: jpeg }, 'orbe:favorites#abc'), jpeg);
});

test('a logo for another station is not shown', () => {
  assert.equal(readLogo({ type: 'logo', id: 'other', data: jpeg }, 'abc'), null);
});

test('only small pictures written as data are taken', () => {
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: 'https://x.org/logo.png' }, 'abc'), null);
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: 'data:text/html;base64,PGh0bWw+' }, 'abc'), null);
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: 'data:image/png;base64,<script>' }, 'abc'), null);
  assert.equal(readLogo({ type: 'logo', id: 'abc', data: 'data:image/png;base64,' + 'A'.repeat(MAX_LENGTH) }, 'abc'), null);
  assert.equal(readLogo({ type: 'logo', id: 'abc' }, 'abc'), null);
  assert.equal(readLogo(null, 'abc'), null);
});

test('the same station loaded again keeps the logo the phone sent', () => {
  // A file on the phone means nothing to the TV: the picture already sent stays.
  assert.equal(keepLogo({ id: 'abc', logo: jpeg }, 'abc', 'file:///data/logos/abc.webp'), jpeg);
  // A logo the TV can open wins.
  assert.equal(keepLogo({ id: 'abc', logo: jpeg }, 'abc', 'https://x.org/logo.png'), 'https://x.org/logo.png');
  // Another station starts without it.
  assert.equal(keepLogo({ id: 'abc', logo: jpeg }, 'xyz', 'file:///data/logos/xyz.webp'), 'file:///data/logos/xyz.webp');
  assert.equal(keepLogo(null, 'abc', 'file:///x'), 'file:///x');
});
