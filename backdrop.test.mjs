// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { Assembler, MAX_CHARS } = createRequire(import.meta.url)('./backdrop.js');

const whole = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';
const cut = (text, size) => text.match(new RegExp(`.{1,${size}}`, 'g'));
const messages = (id, key, text, size = 10) => {
  const parts = cut(text, size);
  return parts.map((data, part) => ({ type: 'backdrop', id, key, part, parts: parts.length, data }));
};

test('the parts make up the photo once the last one arrives, in any order', () => {
  const a = new Assembler();
  const parts = messages('abc', 'k', whole).reverse();
  parts.slice(0, -1).forEach((m) => assert.equal(a.add(m, 'abc'), undefined));
  assert.equal(a.add(parts.at(-1), 'abc'), whole);
});

test('the photo of a station inside a list is taken', () => {
  const a = new Assembler();
  let result;
  messages('abc', 'k', whole).forEach((m) => { result = a.add(m, 'orbe:favorites#abc'); });
  assert.equal(result, whole);
});

test('a photo for another station is ignored', () => {
  const a = new Assembler();
  messages('other', 'k', whole).forEach((m) => assert.equal(a.add(m, 'abc'), undefined));
});

test('no parts means the station has no photo', () => {
  assert.equal(new Assembler().add({ type: 'backdrop', id: 'abc', key: 'none', part: 0, parts: 0 }, 'abc'), null);
});

test('a new photo in the middle of the old one starts over', () => {
  const a = new Assembler();
  const old = messages('abc', 'old', whole);
  a.add(old[0], 'abc');
  let result;
  messages('abc', 'new', whole).forEach((m) => { result = a.add(m, 'abc'); });
  assert.equal(result, whole);
  assert.equal(a.add(old[1], 'abc'), undefined);
});

test('what is not a JPEG picture, or too big, is never shown', () => {
  let result;
  const a = new Assembler();
  messages('abc', 'k', 'javascript:alert(1)').forEach((m) => { result = a.add(m, 'abc'); });
  assert.equal(result, undefined);
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(MAX_CHARS);
  messages('abc', 'b', big, 40000).forEach((m) => { result = a.add(m, 'abc'); });
  assert.equal(result, undefined);
});

test('odd part numbers are ignored', () => {
  const a = new Assembler();
  assert.equal(a.add({ type: 'backdrop', id: 'abc', key: 'k', part: 3, parts: 2, data: 'x' }, 'abc'), undefined);
  assert.equal(a.add({ type: 'backdrop', id: 'abc', key: 'k', part: 0, parts: 1000, data: 'x' }, 'abc'), undefined);
  assert.equal(a.add({ type: 'backdrop', id: 'abc', key: 'k', part: 0, parts: 1 }, 'abc'), undefined);
});
