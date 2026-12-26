// Runs the real sw.js against a small stand-in for the browser's cache storage and network.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const BASE = 'https://desk.example/kit/';
const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const FILES = [...source.matchAll(/^ {2}'(\.\/[^']*)',$/gm)].map((match) => match[1]);
const NAME = source.match(/const CACHE = '([^']+)'/)[1];
const nextRelease = source.replace(`'${NAME}'`, "'kit-relay-next'");

const at = (input) => new URL(typeof input === 'string' ? input : input.url, BASE).href;

const serving = (release) => async (url) => new Response(`${release} ${url}`);
const stalled = () => new Promise(() => { /* never answers */ });
const busy = async () => new Response('busy', { status: 503 });
const offline = async () => { throw new TypeError('Failed to fetch'); };

/** `disk` outlives a worker, as cache storage does. `network` can be swapped at any time. */
function startWorker(disk, network, script = source) {
  const handlers = {};
  const worker = { network, calls: [], tookOver: false };

  const fetch = (input, options = {}) => {
    worker.calls.push({ url: at(input), cache: input.cache ?? options.cache });
    return worker.network(at(input));
  };
  const caches = {
    async open(name) {
      if (!disk.has(name)) disk.set(name, new Map());
      const files = disk.get(name);
      return {
        match: async (input) => files.get(at(input))?.clone(),
        put: async (input, response) => { files.set(at(input), response); },
        async addAll(inputs) {
          const answers = await Promise.all(inputs.map((input) => fetch(input)));
          if (answers.some((answer) => !answer.ok)) throw new TypeError('A file did not arrive');
          inputs.forEach((input, i) => files.set(at(input), answers[i]));
        },
      };
    },
    keys: async () => [...disk.keys()],
    delete: async (name) => disk.delete(name),
  };
  class Request {
    constructor(path, options) { Object.assign(this, options, { url: at(path) }); }
  }
  const self = {
    location: new URL('sw.js', BASE),
    addEventListener: (type, handler) => { handlers[type] = handler; },
    skipWaiting: async () => { worker.tookOver = true; },
    clients: { claim: async () => { worker.tookOver = true; } },
  };
  new Function('self', 'caches', 'fetch', 'Request', script)(self, caches, fetch, Request);

  worker.run = async (type) => {
    const waits = [];
    handlers[type]({ waitUntil: (promise) => waits.push(promise) });
    await Promise.all(waits);
  };
  /** The worker's answer, or null when it leaves the request to the browser. */
  worker.ask = (path, { mode = 'no-cors', method = 'GET' } = {}) => {
    let answer = null;
    handlers.fetch({
      request: { url: at(path), mode, method, redirect: mode === 'navigate' ? 'manual' : 'follow' },
      respondWith: (promise) => { answer = promise; },
    });
    return answer;
  };
  return worker;
}

async function installed(network = serving('old')) {
  const disk = new Map();
  const worker = startWorker(disk, network);
  await worker.run('install');
  await worker.run('activate');
  worker.calls.length = 0;
  return { disk, worker };
}

test('installing stores every built-in file under the release name, past the HTTP cache', async () => {
  const disk = new Map();
  const worker = startWorker(disk, serving('old'));
  await worker.run('install');
  assert.ok(FILES.length > 10);
  assert.deepEqual([...disk.keys()], [NAME]);
  assert.deepEqual([...disk.get(NAME).keys()].sort(), FILES.map(at).sort());
  assert.ok(worker.calls.every((call) => call.cache === 'reload'));
});

for (const [name, network] of [['stalled', stalled], ['answering 503', busy], ['gone', offline]]) {
  test(`with the network ${name}, every built-in file comes from the copy without asking it`, async () => {
    const { worker } = await installed();
    worker.network = network;
    for (const path of FILES) {
      const answer = await worker.ask(path);
      assert.equal(answer.status, 200, path);
      assert.equal(await answer.text(), `old ${at(path)}`, path);
    }
    for (const page of ['./', './index.html', './?from=slip', './index.html?x=1']) {
      assert.equal(await (await worker.ask(page, { mode: 'navigate' })).text(), `old ${at('./')}`, page);
    }
    assert.equal(worker.calls.length, 0);
  });
}

test('anything that is not a built-in file is left to the browser', async () => {
  const { worker } = await installed();
  assert.equal(worker.ask('./README.md'), null);
  assert.equal(worker.ask('./missing.html', { mode: 'navigate' }), null);
  assert.equal(worker.ask('https://other.example/kit/styles.css'), null);
  assert.equal(worker.ask('./styles.css', { method: 'POST' }), null);
});

test('a new release is stored beside the old one and is used only after it takes over', async () => {
  const { disk, worker } = await installed();
  disk.set('another-app', new Map());
  const next = startWorker(disk, serving('new'), nextRelease);
  await next.run('install');
  assert.equal(next.tookOver, false, 'an open page must not be taken over');
  for (const path of FILES) assert.equal(await (await worker.ask(path)).text(), `old ${at(path)}`, path);

  await next.run('activate');
  assert.equal(next.tookOver, false);
  assert.deepEqual([...disk.keys()].sort(), ['another-app', 'kit-relay-next']);
  next.network = stalled;
  for (const path of FILES) assert.equal(await (await next.ask(path)).text(), `new ${at(path)}`, path);
});

test('a release that arrives incomplete is refused, and the old one keeps working', async () => {
  const { disk, worker } = await installed();
  const next = startWorker(disk, async (url) => (url.endsWith('solver.js') ? busy() : serving('new')(url)), nextRelease);
  await assert.rejects(next.run('install'));
  assert.equal(disk.get('kit-relay-next').size, 0);
  assert.equal(await (await worker.ask('./src/solver.js')).text(), `old ${at('./src/solver.js')}`);
});

test('a file missing from the copy is fetched and kept, but an error page is not kept', async () => {
  const { disk, worker } = await installed();
  disk.get(NAME).delete(at('./styles.css'));
  worker.network = busy;
  assert.equal((await worker.ask('./styles.css')).status, 503);
  assert.equal(disk.get(NAME).has(at('./styles.css')), false);

  worker.network = serving('again');
  assert.equal(await (await worker.ask('./styles.css')).text(), `again ${at('./styles.css')}`);
  worker.network = stalled;
  assert.equal(await (await worker.ask('./styles.css')).text(), `again ${at('./styles.css')}`);
});
