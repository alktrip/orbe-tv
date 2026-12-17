// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { readCity, cityLayout, belongsTo, globeTarget } = createRequire(import.meta.url)('./city.js');

const station = { place: 'Bouches-du-Rhône, Francia' };

test('a city message keeps the town, the photo and the weather', () => {
  assert.deepEqual(
    readCity({ type: 'city', city: 'Marsella', photo: 'https://x.org/M.jpg?width=1920', weather: '14° 🌧️ Lluvia ligera' }),
    { city: 'Marsella', photo: 'https://x.org/M.jpg?width=1920', weather: '14° 🌧️ Lluvia ligera' },
  );
});

test('only https photos are kept, and long texts are cut', () => {
  assert.equal(readCity({ type: 'city', photo: 'http://x.org/a.jpg' }).photo, null);
  assert.equal(readCity({ type: 'city', photo: 'javascript:alert(1)' }).photo, null);
  assert.equal(readCity({ type: 'city', city: 'a'.repeat(500) }).city.length, 80);
  assert.equal(readCity({ type: 'city', weather: 'b'.repeat(500) }).weather.length, 60);
  assert.equal(readCity('nonsense'), null);
  assert.equal(readCity(null), null);
});

test('until the photo has loaded the screen stays as today, with the weather', () => {
  const city = { city: 'Marsella', photo: 'https://x.org/M.jpg', weather: '14° 🌧️ Lluvia ligera' };
  assert.deepEqual(cityLayout({ station, city, photoReady: false }), {
    photo: null, placeText: 'Bouches-du-Rhône, Francia', weather: '14° 🌧️ Lluvia ligera',
  });
});

test('with the photo loaded, the town is named after it', () => {
  const city = { city: 'Marsella', photo: 'https://x.org/M.jpg', weather: null };
  assert.deepEqual(cityLayout({ station, city, photoReady: true }), {
    photo: 'https://x.org/M.jpg', placeText: 'Marsella', weather: null,
  });
});

test('nothing known (or switched off) is the screen of today', () => {
  assert.deepEqual(cityLayout({ station, city: null, photoReady: false }), {
    photo: null, placeText: 'Bouches-du-Rhône, Francia', weather: null,
  });
  assert.deepEqual(cityLayout({ station, city: { city: null, photo: null, weather: null }, photoReady: true }), {
    photo: null, placeText: 'Bouches-du-Rhône, Francia', weather: null,
  });
});

test('a city message only counts for the station it was sent for', () => {
  // The TV knows the station by its media id: a plain uuid, or a queue item ending in the uuid.
  assert.equal(belongsTo('9617a958-0601-11e8-ae97-52543be04c81', '9617a958-0601-11e8-ae97-52543be04c81'), true);
  assert.equal(belongsTo('orbe:favorites|9617a958-0601-11e8-ae97-52543be04c81', '9617a958-0601-11e8-ae97-52543be04c81'), true);
  assert.equal(belongsTo('orbe:favorites|aaaa', '9617a958-0601-11e8-ae97-52543be04c81'), false);
  // Without an id (an older phone) the message is taken.
  assert.equal(belongsTo('aaaa', null), true);
});

test('the globe faces the station, or its country when only that is known', () => {
  assert.deepEqual(globeTarget({ lat: 43.3, lon: 5.37, view: { lat: 46.6, lon: 2.4 } }), { lat: 43.3, lon: 5.37, dot: true });
  // Only the country: face it, without a dot, since where the station is is unknown.
  assert.deepEqual(globeTarget({ lat: null, lon: null, view: { lat: 48.86, lon: 2.35 } }), { lat: 48.86, lon: 2.35, dot: false });
  assert.equal(globeTarget({ lat: null, lon: null, view: null }), null);
  assert.equal(globeTarget({ lat: null, lon: null, view: { lat: 'x', lon: 2 } }), null);
});
