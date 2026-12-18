// Run with: node --test tv/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { Cutter, inPieces } = createRequire(import.meta.url)('./streams.js');

class ShakaError {
  constructor(severity, category, code, ...data) { Object.assign(this, { severity, category, code, data }); }
}
ShakaError.Severity = { RECOVERABLE: 1, CRITICAL: 2 };
ShakaError.Category = { NETWORK: 1 };
ShakaError.Code = { HTTP_ERROR: 1002, OPERATION_ABORTED: 7001 };

class AbortableOperation {
  constructor(promise, onAbort) { this.promise = promise; this.onAbort = onAbort; }
  abort() { return this.onAbort(); }
  static failed(error) { const p = Promise.reject(error); p.catch(() => {}); return new AbortableOperation(p, () => Promise.resolve()); }
}

/** Shaka tries a recoverable failure again, and waits forever after an aborted request. */
const isFinal = (e) => e.severity === ShakaError.Severity.CRITICAL && e.code !== ShakaError.Code.OPERATION_ABORTED;

/** A stand-in for Shaka with just what the cutter touches; each request stays open until told otherwise. */
function fakeShaka({ fetch = true } = {}) {
  const schemes = {};
  const requests = [];
  const plugin = (name) => ({
    isSupported: () => fetch,
    parse: (uri) => {
      const request = { uri, name, aborted: false };
      request.promise = new Promise((resolve, reject) => { request.answer = resolve; request.fail = reject; });
      request.abort = () => { request.aborted = true; request.fail(new Error('aborted')); return Promise.resolve(); };
      requests.push(request);
      return request;
    },
  });
  const NetworkingEngine = {
    PluginPriority: { APPLICATION: 3 },
    registerScheme: (scheme, parse, priority, progress) => { schemes[scheme] = { parse, priority, progress }; },
  };
  return {
    requests,
    schemes,
    shaka: {
      net: { NetworkingEngine, HttpFetchPlugin: plugin('fetch'), HttpXHRPlugin: plugin('xhr') },
      util: { AbortableOperation, Error: ShakaError },
    },
  };
}

test('a new station cuts the requests of the one still connecting', async () => {
  const { shaka, schemes, requests } = fakeShaka();
  const cutter = new Cutter();
  cutter.install(shaka);
  const operations = [schemes.https.parse('https://slow/live.m3u8'), schemes.http.parse('http://slow/other.m3u8')];
  cutter.cut();
  for (const operation of operations) await assert.rejects(operation.promise, isFinal);
  // Not just ignored: the connections close.
  assert.deepEqual(requests.map((r) => r.aborted), [true, true]);
});

test('the old station cannot try again until the new one opens', async () => {
  const { shaka, schemes, requests } = fakeShaka();
  const cutter = new Cutter();
  cutter.install(shaka);
  cutter.cut();
  // A retry that was waiting its turn when the listener moved on.
  await assert.rejects(schemes.https.parse('https://slow/live.m3u8').promise, isFinal);
  assert.equal(requests.length, 0);
  await cutter.open();
  schemes.https.parse('https://new/live.m3u8');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].aborted, false);
});

test('a request that already ended is left alone', async () => {
  const { shaka, schemes, requests } = fakeShaka();
  const cutter = new Cutter();
  cutter.install(shaka);
  const ok = schemes.https.parse('https://a/1.ts');
  const bad = schemes.https.parse('https://a/2.ts');
  requests[0].answer('audio');
  requests[1].fail(new Error('HTTP 404'));
  assert.equal(await ok.promise, 'audio');
  await assert.rejects(bad.promise);
  await new Promise(setImmediate);
  cutter.cut();
  assert.deepEqual(requests.map((r) => r.aborted), [false, false]);
});

test('shaka can still cancel its own requests', async () => {
  const { shaka, schemes, requests } = fakeShaka();
  new Cutter().install(shaka);
  const operation = schemes.https.parse('https://a/1.ts');
  operation.abort();
  await assert.rejects(operation.promise, { message: 'aborted' });
  assert.equal(requests[0].aborted, true);
});

test('an old tv without fetch streaming uses the plain requests', () => {
  const { shaka, schemes, requests } = fakeShaka({ fetch: false });
  new Cutter().install(shaka);
  schemes.https.parse('https://a/live.m3u8');
  assert.equal(requests[0].name, 'xhr');
  assert.equal(schemes.https.priority, 3);
});

test('cutting before the player has loaded, or with an unknown player, breaks nothing', async () => {
  const cutter = new Cutter();
  cutter.cut();
  await cutter.open();
  assert.equal(cutter.install(undefined), false);
  assert.equal(cutter.install({}), false);
});

/** A Shaka player whose attach and load end when the test says. */
function slowPlayer(shaka) {
  const calls = [];
  const step = (name) => function () { return new Promise((resolve, reject) => calls.push({ name, resolve, reject })); };
  shaka.Player = class {};
  Object.assign(shaka.Player.prototype, { attach: step('attach'), load: step('load'), unload() { calls.push({ name: 'unload' }); return Promise.resolve(); } });
  return calls;
}

const turn = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the new station waits for one that was still starting to let go of the player', async () => {
  const { shaka, schemes } = fakeShaka();
  const calls = slowPlayer(shaka);
  const cutter = new Cutter();
  cutter.install(shaka);
  const player = new shaka.Player();
  // As the framework does: attach, then load, even when the station was left in between.
  const old = player.attach().then(() => player.load()).catch(() => {});
  cutter.cut();
  let opened = false;
  const open = cutter.open().then(() => { opened = true; });
  await turn();
  assert.equal(opened, false);
  calls[0].resolve();
  await turn();
  assert.equal(opened, false);
  await assert.rejects(schemes.https.parse('https://slow/live.m3u8').promise, isFinal);
  calls[1].reject(new Error('failed for good'));
  await Promise.all([old, open]);
  // And the player is left empty, so the old one cannot take the sound back.
  assert.equal(calls.at(-1).name, 'unload');
  assert.equal(cutter.closed, false);
});

test('a station chosen while another waits its turn keeps the door closed', async () => {
  const { shaka } = fakeShaka();
  const calls = slowPlayer(shaka);
  const cutter = new Cutter();
  cutter.install(shaka);
  new shaka.Player().load().catch(() => {});
  cutter.cut();
  const second = cutter.open();
  cutter.cut();
  calls[0].reject(new Error('cut'));
  await second;
  assert.equal(cutter.closed, true);
  await cutter.open();
  assert.equal(cutter.closed, false);
});

test('a player that never lets go does not silence the tv', async () => {
  const { shaka } = fakeShaka();
  slowPlayer(shaka);
  const cutter = new Cutter(20);
  cutter.install(shaka);
  new shaka.Player().load();
  cutter.cut();
  await cutter.open();
  assert.equal(cutter.closed, false);
});

test('a station in pieces waits for shaka itself, any other starts at once', async () => {
  const cutter = new Cutter();
  await cutter.open();
  let opened = false;
  const open = cutter.open(true).then(() => { opened = true; });
  await turn();
  assert.equal(opened, false);
  cutter.install(fakeShaka().shaka);
  await open;
  assert.equal(opened, true);
});

test('which stations come in pieces', () => {
  for (const type of ['application/x-mpegURL', 'application/vnd.apple.mpegurl', 'audio/mpegurl']) assert.equal(inPieces(type), true, type);
  for (const type of ['audio/mpeg', 'audio/aac', '', undefined]) assert.equal(inPieces(type), false, String(type));
});
