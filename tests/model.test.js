import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blankBoard, exampleBoard, isDisposable, isExample, withLateRequest } from '../src/example.js';
import {
  LIMITS, applyChange, applySetup, boardFileName, dropRequest, freshId, looksLikeContact, parseBoardFile, putRequest,
  serializeBoard, stockAt, validateBoard,
} from '../src/model.js';
import { createStore } from '../src/store.js';

const refusedAt = (board) => {
  const result = validateBoard(board);
  assert.equal(result.ok, false);
  return result.errors.map((error) => error.at);
};
const changed = (edit) => {
  const board = exampleBoard();
  edit(board);
  return board;
};

test('built-in boards are valid and come back from a file unchanged', () => {
  for (const board of [exampleBoard(), withLateRequest(exampleBoard()), blankBoard()]) {
    const result = parseBoardFile(serializeBoard(board));
    assert.equal(result.ok, true);
    assert.equal(serializeBoard(result.board), serializeBoard(board));
    assert.equal(isDisposable(result.board), true);
  }
  assert.equal(isExample(exampleBoard()), true);
  assert.equal(isExample(withLateRequest(exampleBoard())), false);
  assert.equal(isDisposable(changed((b) => { b.title = 'Ours'; })), false);
});

test('files that are not boards are refused', () => {
  for (const source of ['', 'not json', 'null', '[]', '7', '{}', '{"format":"kit-relay-board"}']) {
    assert.equal(parseBoardFile(source).ok, false, source);
  }
  const huge = parseBoardFile(`"${'x'.repeat(LIMITS.fileBytes)}"`);
  assert.deepEqual(huge.errors.map((error) => error.at), ['file']);
});

test('unknown fields are refused at every level, including __proto__', () => {
  assert.deepEqual(refusedAt({ ...exampleBoard(), note: 'hi' }), ['board']);
  assert.deepEqual(refusedAt(changed((b) => { b.slots[0].room = 'A'; })), ['slots[0]']);
  assert.deepEqual(refusedAt(changed((b) => { b.requests[0].phone = '1'; })), ['requests[0]']);
  assert.deepEqual(refusedAt(changed((b) => { b.requests[0].kit[0].size = 1; })), ['requests[0].kit[0]']);
  const sneaky = serializeBoard(exampleBoard()).replace('{', '{"__proto__": {"ok": true},');
  assert.equal(parseBoardFile(sneaky).ok, false);
});

test('wrong versions, counts, ids and references are refused where they are', () => {
  const cases = [
    [(b) => { b.version = 4; }, 'version'],
    [(b) => { b.nextTicket = 5; }, 'nextTicket'],
    [(b) => { b.nextTicket = '6'; }, 'nextTicket'],
    [(b) => { b.title = '   '; }, 'title'],
    [(b) => { b.slots = []; }, 'slots'],
    [(b) => { b.slots[1].id = 'thu'; }, 'slots[1].id'],
    [(b) => { b.slots[1].label = 'THU evening'; }, 'slots[1].label'],
    [(b) => { b.items[0].count = 1.5; }, 'items[0].count'],
    [(b) => { b.items[0].count = -1; }, 'items[0].count'],
    [(b) => { b.items[0].count = '1'; }, 'items[0].count'],
    [(b) => { b.items[0].art = 'laser'; }, 'items[0].art'],
    [(b) => { b.requests[1].ticket = 1; }, 'requests[1].ticket'],
    [(b) => { b.requests[0].slots = []; }, 'requests[0].slots'],
    [(b) => { b.requests[0].slots = ['fri', 'fri']; }, 'requests[0].slots[1]'],
    [(b) => { b.requests[0].slots = ['sun']; }, 'requests[0].slots[0]'],
    [(b) => { b.requests[0].kit = []; }, 'requests[0].kit'],
    [(b) => { b.requests[0].kit[0].count = 0; }, 'requests[0].kit[0].count'],
    [(b) => { b.requests[0].kit[0].item = 'drone'; }, 'requests[0].kit[0].item'],
    [(b) => { b.extras = [{ slot: 'fri', item: 'drone', count: 1 }]; }, 'extras[0].item'],
  ];
  // The first error is the cause; a broken time can also break the tickets that point at it.
  for (const [edit, at] of cases) assert.equal(refusedAt(changed(edit))[0], at);
});

test('size limits are enforced', () => {
  const tooMany = changed((b) => {
    for (let i = 0; i < LIMITS.requests; i += 1) b.requests.push({ ...b.requests[0], id: `x-${i}`, ticket: 10 + i });
  });
  assert.deepEqual(refusedAt(tooMany), ['requests']);
  assert.deepEqual(refusedAt(changed((b) => { b.requests[0].event = 'a'.repeat(LIMITS.event + 1); })), ['requests[0].event']);
});

test('text that carries contact details or hidden characters is refused', () => {
  for (const text of ['ask kim@example.edu', '@handle', 'call 555 010 9999', '+1 (555) 010-9999']) {
    assert.deepEqual(refusedAt(changed((b) => { b.requests[0].event = text; })), ['requests[0].event'], text);
  }
  assert.deepEqual(refusedAt(changed((b) => { b.title = 'desk\u202egnirps'; })), ['title']);
  for (const text of ['Hack Night 2026-12-19', 'Fair 19.12.2026', 'Club Fair 2026-2027', 'Demo @ noon', 'Class of 2027', 'Café 24/7']) {
    assert.equal(looksLikeContact(text, true), false, text);
  }
  assert.equal(looksLikeContact('Call 555 2026-2027', true), true);
});

test('board and gear names are checked for phone numbers too', () => {
  assert.deepEqual(refusedAt(changed((b) => { b.title = 'Call 555 010 9999'; })), ['title']);
  assert.deepEqual(refusedAt(changed((b) => { b.items[0].name = 'Camera 555-010-9999'; })), ['items[0].name']);
});

test('a board refused only for contact details can still be shown, so it can be corrected', () => {
  const phone = validateBoard(changed((b) => { b.title = 'Call 555 010 9999'; }));
  assert.equal(phone.ok, false);
  assert.equal(phone.readable.title, 'Call 555 010 9999');
  const broken = validateBoard(changed((b) => { b.title = 'Call 555 010 9999'; b.slots = []; }));
  assert.equal(broken.readable, undefined);
});

test('version 1 boards still open and carry on from their last ticket', () => {
  const { nextTicket, ...rest } = exampleBoard();
  const result = parseBoardFile(JSON.stringify({ ...rest, version: 1 }));
  assert.equal(result.ok, true);
  assert.equal(result.board.nextTicket, nextTicket);
  assert.equal(serializeBoard(result.board), serializeBoard(exampleBoard()));
  assert.deepEqual(refusedAt({ ...exampleBoard(), version: 1 }), ['board']);
});

test('names are trimmed, never otherwise rewritten', () => {
  const result = validateBoard(changed((b) => { b.requests[0].event = '  Golden <b>Hour</b>  '; }));
  assert.equal(result.board.requests[0].event, 'Golden <b>Hour</b>');
});

test('editing a ticket keeps its number, and new tickets never reuse one', () => {
  const board = exampleBoard();
  const edited = putRequest(board, { ...board.requests[1], event: 'Louder' });
  assert.deepEqual([edited.requests[1].ticket, edited.requests[1].event], [2, 'Louder']);

  const later = withLateRequest(dropRequest(board, 'photo'));
  assert.deepEqual(later.requests.map((request) => request.ticket), [2, 3, 4, 5, 6]);
  assert.equal(validateBoard(later).ok, true);

  const removedLast = dropRequest(withLateRequest(board), 'r-1');
  assert.equal(isExample(removedLast), true);
  assert.equal(withLateRequest(removedLast).requests.at(-1).ticket, 7);
  assert.equal(validateBoard(withLateRequest(removedLast)).ok, true);

  const last = changed((b) => { b.requests[4].ticket = LIMITS.ticket; });
  const wrapped = withLateRequest(last);
  assert.deepEqual(wrapped.requests.map((request) => request.ticket), [1, 2, 3, 4, 5, 6]);
});

test('removing a time or gear never quietly changes what an event needs', () => {
  const board = exampleBoard();
  const { title, items, extras, slots } = board;

  const withoutThu = applySetup(board, { title, items, extras, slots: slots.filter((slot) => slot.id !== 'thu') });
  assert.equal(validateBoard(withoutThu).ok, true);
  assert.deepEqual(withoutThu.requests[0].slots, ['fri', 'sat']);

  const withoutFri = applySetup(board, { title, items, extras, slots: slots.filter((slot) => slot.id !== 'fri') });
  assert.deepEqual(refusedAt(withoutFri), ['requests[3].slots', 'requests[4].slots']);

  const withoutMic = applySetup(board, { title, slots, extras, items: items.filter((item) => item.id !== 'mic') });
  assert.deepEqual(refusedAt(withoutMic), ['requests[1].kit[1].item', 'requests[3].kit[1].item']);
});

test('borrowing adds up for one time only, and goes when its time goes', () => {
  const change = { type: 'borrow', slot: 'thu', item: 'camera', count: 1 };
  const board = applyChange(applyChange(exampleBoard(), change), change);
  assert.deepEqual(board.extras, [{ slot: 'thu', item: 'camera', count: 2 }]);
  assert.equal(stockAt(board, 'thu', 'camera'), 3);
  assert.equal(stockAt(board, 'fri', 'camera'), 1);
  const { title, items, extras, slots } = board;
  assert.deepEqual(applySetup(board, { title, items, extras, slots: slots.slice(1) }).extras, []);
});

test('edits leave the original board alone', () => {
  const board = exampleBoard();
  withLateRequest(board);
  applyChange(board, { type: 'open', request: 'debate', slot: 'thu' });
  dropRequest(board, 'photo');
  assert.deepEqual(board, exampleBoard());
});

test('small helpers', () => {
  assert.equal(freshId('s', ['s-1', 's-3']), 's-2');
  assert.equal(boardFileName({ title: 'Our Lending Desk!' }), 'kit-relay-our-lending-desk.json');
  assert.equal(boardFileName({ title: '貸出' }), 'kit-relay-board.json');
});

test('undo and redo walk the same path, and a new edit clears redo', () => {
  const store = createStore({ step: 0 });
  assert.equal(store.undo(), false);
  assert.equal(store.commit({ step: 0 }), false);
  assert.equal(store.canUndo, false);
  store.commit({ step: 1 });
  store.commit({ step: 2 });
  assert.equal(store.undo(), true);
  assert.deepEqual(store.board, { step: 1 });
  assert.equal(store.redo(), true);
  assert.deepEqual(store.board, { step: 2 });
  store.undo();
  store.commit({ step: 3 });
  assert.equal(store.canRedo, false);
  store.undo();
  assert.deepEqual(store.board, { step: 1 });
});

test('starting over leaves no earlier board behind', () => {
  const store = createStore({ step: 0 });
  store.commit({ step: 1 });
  store.commit({ step: 2 });
  store.undo();
  store.reset({ step: 9 });
  assert.deepEqual(store.board, { step: 9 });
  assert.deepEqual([store.canUndo, store.canRedo, store.undo(), store.redo()], [false, false, false, false]);
});
