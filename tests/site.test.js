// Checks on the files as shipped: wiring between page and script, and no outside requests.

import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const scripts = (await readdir(new URL('../src/', import.meta.url))).filter((name) => name.endsWith('.js')).map((name) => `src/${name}`);
const matches = (source, pattern) => new Set([...source.matchAll(pattern)].map((match) => match[1]));

test('every element the script looks up exists in the page', async () => {
  const ids = matches(await read('index.html'), /\sid="([^"]+)"/g);
  const wanted = matches(await read('src/app.js'), /\$\('([^']+)'\)/g);
  assert.ok(wanted.size > 10);
  for (const id of wanted) assert.ok(ids.has(id), `#${id} is missing from index.html`);
});

test('every button has an action, and every action has a button', async () => {
  const sources = await Promise.all(['index.html', ...scripts].map(read));
  const used = matches(sources.join('\n'), /data-act="([a-z-]+)"/g);
  const defined = matches(await read('src/app.js'), /^ {2}(?:async )?'([a-z-]+)'\(/gm);
  assert.deepEqual([...used].sort(), [...defined].sort());
});

test('the offline copy contains every file the page needs', async () => {
  const worker = await read('sw.js');
  for (const path of ['index.html', 'styles.css', 'icon.svg', ...scripts]) assert.ok(worker.includes(`'./${path}'`), path);
});

test('no control is disabled in a way that would drop keyboard focus', async () => {
  const page = await read('index.html');
  for (const id of ['undo', 'redo']) assert.match(page, new RegExp(`id="${id}" data-act="${id}" aria-disabled="true"`));
  assert.doesNotMatch(page, /<button[^>]*\sdisabled/);
  assert.doesNotMatch(await read('src/app.js'), /\.disabled\s*=/);
});

test('ordering a time puts the focus back on its own button', async () => {
  const body = (await read('src/app.js')).match(/^ {2}'raise-slot'\(el\) \{([\s\S]*?)^ {2}\},/m)?.[1];
  assert.match(body, /repaintEdited\(`raise-\$\{slots\[index - 1\]\.id\}`\)/);
});

test('refusing a sheet does not repaint it, which would wipe unreadable text', async () => {
  const body = (await read('src/app.js')).match(/^function refuse\([\s\S]*?^\}/m)?.[0];
  assert.match(body, /\.problems/);
  assert.doesNotMatch(body, /paintForm/);
});

test('nothing in the app points at another address', async () => {
  for (const path of ['index.html', 'styles.css', ...scripts]) {
    assert.doesNotMatch(await read(path), /https?:\/\/|\/\/cdn|@import|XMLHttpRequest|sendBeacon|WebSocket|\bfetch\(/, path);
  }
  assert.match(await read('index.html'), /default-src 'none'; script-src 'self'; style-src 'self'/);
});
