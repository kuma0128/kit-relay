// What an edit changed next to the previous relay plan, and which slips it put in doubt.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blankBoard, exampleBoard, withLateRequest } from '../src/example.js';
import { analyse } from '../src/explain.js';
import { applyChange, dropRequest, putRequest } from '../src/model.js';
import { slips } from '../src/print.js';
import { replanNote, slipTexts, staleNotice, staleSlips, whatChanged } from '../src/replan.js';
import { createStore } from '../src/store.js';

const plain = (markup) => String(markup).replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const brief = (changes) => changes.map(({ kind, request, was, now }) => [request.ticket, kind, was?.id ?? null, now?.id ?? null]);
const stale = (earlier, now) => {
  const { replace, takeBack } = staleSlips(earlier.map(slipTexts), slipTexts(now));
  return { replace: replace.map(({ no }) => no), takeBack: takeBack.map(({ no }) => no) };
};
const note = (before, after) => replanNote(whatChanged(before, after), staleSlips([slipTexts(before)], slipTexts(after)));

const example = analyse(exampleBoard());
const late = analyse(withLateRequest(exampleBoard()));

test('removing an event lists who moved, who left and whose slip differs, handoffs included', () => {
  const after = analyse(dropRequest(example.board, 'debate'));
  assert.deepEqual(brief(whatChanged(example, after)), [[1, 'moved', 'thu', 'fri'], [4, 'left', 'fri', null]]);
  // 02 keeps its time, but its slip told the desk to wait for a mic from 04.
  assert.deepEqual(stale([example], after), { replace: ['01', '02'], takeBack: ['04'] });
});

test('a fix that moves nobody still changes the slips on both sides of a handoff', () => {
  const opened = analyse(applyChange(late.board, { type: 'open', request: 'r-1', slot: 'sat' }));
  assert.deepEqual(brief(whatChanged(late, opened)), [[6, 'gained', null, 'sat']]);
  assert.deepEqual(stale([late], opened), { replace: ['04'], takeBack: [] });

  const borrowed = analyse(applyChange(late.board, { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }));
  assert.deepEqual(brief(whatChanged(late, borrowed)), [[6, 'gained', null, 'fri']]);
  assert.deepEqual(stale([late], borrowed), { replace: ['01', '04'], takeBack: [] });
});

test('a ticket that loses its kit to an edit is named, and its slip is to be taken back', () => {
  const mics = (board, count) => putRequest(board, { id: null, event: `Mics ${count}`, group: '', slots: ['s-1'], kit: [{ item: 'i-2', count }] });
  const before = analyse(mics(blankBoard(), 2));
  const after = analyse(mics(mics(before.board, 1), 1));
  assert.deepEqual(brief(whatChanged(before, after)), [[1, 'lost', 's-1', null]]);
  assert.deepEqual(stale([before], after), { replace: [], takeBack: ['01'] });
  const text = plain(note(before, after));
  assert.match(text, /ticket 01 Mics 2: had Fri evening, now waits without a kit/);
  assert.match(text, /No slip now: ticket 01 No kit in this plan, so take back any earlier slip\./);
  assert.doesNotMatch(text, /Replacement slips/);
});

test('a changed kit at the same time needs a new slip, and renaming the board needs none', () => {
  const zine = example.board.requests[2];
  const smaller = analyse(putRequest(example.board, { ...zine, kit: [{ item: 'table', count: 2 }, { item: 'canopy', count: 1 }] }));
  assert.deepEqual(whatChanged(example, smaller), []);
  assert.deepEqual(stale([example], smaller), { replace: ['03'], takeBack: [] });
  assert.match(plain(note(example, smaller)), /No ticket changed time, got a kit or lost one\. Replacement slips: ticket 03/);

  const renamed = analyse({ ...example.board, title: 'Another name' });
  assert.equal(String(note(example, renamed)), '');
});

test('slips from before several edits stay on the list until the note is cleared', () => {
  const one = analyse(dropRequest(example.board, 'debate'));
  const two = analyse(dropRequest(one.board, 'cinema'));
  assert.deepEqual(brief(whatChanged(one, two)), [[2, 'moved', 'sat', 'fri'], [5, 'left', 'fri', null]]);
  assert.deepEqual(stale([one], two), { replace: ['02'], takeBack: ['05'] });
  assert.deepEqual(stale([example, one], two), { replace: ['01', '02'], takeBack: ['04', '05'] });
});

test('an id that is used again does not pass one event off as another', () => {
  const again = analyse(withLateRequest(dropRequest(late.board, 'r-1')));
  assert.equal(again.board.requests.at(-1).id, 'r-1');
  assert.deepEqual(whatChanged(late, again), []);
  const helped = analyse(applyChange(late.board, { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }));
  assert.deepEqual(brief(whatChanged(helped, again)), [[6, 'left', 'fri', null]]);
});

test('the note compares with the previous relay plan, says so, and never claims anything was printed', () => {
  const after = analyse(dropRequest(example.board, 'debate'));
  const text = plain(note(example, after));
  assert.match(text, /Against the relay plan before this edit, not against first come\./);
  assert.match(text, /ticket 01 Golden Hour Walk: Thu evening, now Fri evening/);
  assert.match(text, /Replacement slips: ticket 01 ticket 02 Any slip from an earlier relay plan may be out of date\./);
  assert.match(text, /Print these 2 slips/);
  assert.doesNotMatch(text, /you printed|were printed|was printed|already printed|have been printed/i);
  assert.equal(staleNotice({ replace: [{ no: '01' }], takeBack: [{ no: '04' }] }), ' Any earlier relay slip for 01, 04 may be out of date.');
  assert.equal(staleNotice({ replace: [], takeBack: [] }), '');
});

test('no change means no note, and a new event alone does not raise one', () => {
  assert.equal(String(note(example, example)), '');
  assert.equal(String(note(example, late)), '');
});

test('the note escapes event and time names', () => {
  const nasty = '"><img src=x onerror=alert(1)>';
  const board = exampleBoard();
  board.slots.forEach((slot, i) => { slot.label = `${nasty}${i}`; });
  board.requests.forEach((request) => { request.event = nasty; });
  const text = String(note(analyse(board), analyse(dropRequest(board, 'debate'))));
  assert.ok(text.includes('&lt;img'));
  assert.equal(text.includes('<img'), false);
});

test('the changed slips can be printed as one set, in pickup order', () => {
  const after = analyse(dropRequest(example.board, 'debate'));
  const names = [...String(slips(after, 'relay', ['openmic', 'photo'])).matchAll(/<h1>([^<]+)<\/h1>/g)].map(([, name]) => name);
  assert.deepEqual(names, ['Golden Hour Walk', 'Open Mic Warm-up']);
});

test('every slip and its tear-off stub name the plan they belong to', () => {
  for (const [mode, name, total] of [['relay', 'Relay plan', 5], ['first', 'First come plan', 3]]) {
    const pages = String(slips(example, mode)).split('<article').slice(1);
    assert.equal(pages.length, total);
    for (const page of pages) {
      const [body, stub] = page.split('<footer');
      assert.ok(body.includes(name), `${mode} slip`);
      assert.ok(stub.includes(name), `${mode} stub`);
    }
  }
});

test('the store remembers earlier versions through edits, undo and redo until they are settled', () => {
  const [a, b, c] = [{ step: 'a' }, { step: 'b' }, { step: 'c' }];
  const store = createStore(a);
  assert.deepEqual(store.earlier, []);
  store.commit(b);
  store.commit(c);
  assert.deepEqual(store.earlier, [a, b]);
  store.undo();
  assert.deepEqual([store.board, store.earlier], [b, [a, b, c]]);
  store.settle();
  assert.deepEqual([store.earlier, store.canUndo, store.canRedo], [[], true, true]);
  store.redo();
  assert.deepEqual([store.board, store.earlier], [c, [b]]);
});

test('another board starts its own comparison, and undo returns to the old one', () => {
  const [a, b, other] = [{ step: 'a' }, { step: 'b' }, { step: 'other' }];
  const store = createStore(a);
  store.commit(b);
  store.commit(other, { isNewBoard: true });
  assert.deepEqual(store.earlier, []);
  store.undo();
  assert.deepEqual([store.board, store.earlier], [b, [a]]);
  store.reset({ step: 'fresh' });
  assert.deepEqual(store.earlier, []);
});
