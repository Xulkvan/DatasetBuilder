// node --test tests/js
//
// Contract tests for the fetch-level de-duplication (ADR-0018). The module is
// loaded with a fresh query string per test so its module-local cache and
// `installed` flag cannot leak between cases; `window` is a plain fake with a
// counting fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The module ships as a browser ES module (`.js`); the package is CommonJS, so
// Node would parse it as CJS. The source text is imported through a data URL
// instead, with a per-test cache-buster so module-local cache and the
// `installed` flag never leak between cases. One source of truth, no shim.
const SOURCE = await readFile(new URL('../../js/features/request-dedupe.js', import.meta.url), 'utf8');

const ORIGIN = 'http://app.local';
let seq = 0;
let calls = [];
let version = 0;

function freshWindow() {
  seq = 0;
  calls = [];
  return {
    location: { origin: ORIGIN },
    fetch: async (url, init) => {
      calls.push({ url: String(url), method: String(init?.method || 'GET').toUpperCase() });
      seq += 1;
      return new Response(JSON.stringify({ seq, path: String(url) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
}

async function freshModule() {
  globalThis.window = freshWindow();
  version += 1;
  const code = `${SOURCE}\n// instance ${version}\n`;
  const url = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(url);
}

test('in-flight: concurrent reads share one upstream request', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  const [a, b, c] = await Promise.all([
    window.fetch('/api/models'),
    window.fetch('/api/models'),
    window.fetch('/api/models'),
  ]);
  assert.equal(calls.length, 1, 'three callers, one request');
  const bodies = await Promise.all([a.json(), b.json(), c.json()]);
  assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual(bodies[0], bodies[2]);
});

test('cache: a sequential duplicate inside the TTL is served locally', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe({ ttl: 5000 });
  const first = await (await window.fetch('/api/auth/status')).json();
  const second = await (await window.fetch('/api/auth/status')).json();
  assert.equal(calls.length, 1);
  assert.deepEqual(first, second);
});

test('cache: an expired entry is requested again', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe({ ttl: 10 });
  await window.fetch('/api/projects/trash');
  await new Promise((resolve) => setTimeout(resolve, 25));
  await window.fetch('/api/projects/trash');
  assert.equal(calls.length, 2);
});

test('each caller gets its own body (Response.clone)', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  const first = await window.fetch('/api/models');
  const textA = await first.text();
  const second = await window.fetch('/api/models');
  const textB = await second.text();
  assert.equal(textA, textB);
  assert.equal(calls.length, 1);
});

test('mutation clears the cache', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  await window.fetch('/api/projects/trash');
  await window.fetch('/api/projects/3/images', { method: 'POST' });
  await window.fetch('/api/projects/trash');
  const gets = calls.filter((c) => c.method === 'GET').length;
  assert.equal(gets, 2, 'the read after the write must hit the network');
});

test('a GET in flight when a mutation lands does not repopulate the cache', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  const pending = window.fetch('/api/models');
  await window.fetch('/api/projects/1/images', { method: 'PATCH' });
  await pending;
  await window.fetch('/api/models');
  // The first GET was invalidated by the mutation; the second must not read
  // the entry the first one would have written.
  const gets = calls.filter((c) => c.method === 'GET').length;
  assert.equal(gets, 2);
});

test('signal bypasses de-duplication', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  const controller = new AbortController();
  await window.fetch('/api/models', { signal: controller.signal });
  await window.fetch('/api/models', { signal: controller.signal });
  assert.equal(calls.length, 2);
});

test("cache: 'no-store' bypasses de-duplication", async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  await window.fetch('/api/models', { cache: 'no-store' });
  await window.fetch('/api/models', { cache: 'no-store' });
  assert.equal(calls.length, 2);
  // …and it did not seed the cache for a normal caller either.
  await window.fetch('/api/models');
  assert.equal(calls.length, 3);
});

test('paths outside the allow-list are never cached', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  await window.fetch('/api/projects');
  await window.fetch('/api/projects');
  await window.fetch('/api/projects/12/images?limit=10');
  await window.fetch('/api/projects/12/images?limit=10');
  assert.equal(calls.length, 4);
});

test('trash paths are keyed per project, not merged', async () => {
  const mod = await freshModule();
  mod.installRequestDedupe();
  await window.fetch('/api/projects/trash');
  await window.fetch('/api/projects/12/trash');
  assert.equal(calls.length, 2);
});
