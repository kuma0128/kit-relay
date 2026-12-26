import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GEAR_DRAWINGS, GEAR_LABELS } from '../src/art.js';
import { blankBoard, exampleBoard, withLateRequest } from '../src/example.js';
import { analyse, handoffs } from '../src/explain.js';
import {
  UNREADABLE, kitFromCounts, readCount, requestDraft, requestForm, setupDraft, setupForm, unreadableCounts,
} from '../src/forms.js';
import { html } from '../src/html.js';
import { ART_KEYS, applyChange, applySetup, putRequest, validateBoard } from '../src/model.js';
import { lendingSheet, slips } from '../src/print.js';
import { counter, notBackCard, summary } from '../src/view.js';

const plain = (markup) => String(markup).replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const count = (source, pattern) => [...String(source).matchAll(pattern)].length;
const example = analyse(exampleBoard());
const late = analyse(withLateRequest(exampleBoard()));

/** A small analysed board. Each request is [times, kit], and times are named by their labels. */
function desk(labels, stock, requests) {
  return analyse({
    ...blankBoard(),
    slots: labels.map((label) => ({ id: label.toLowerCase(), label, out: '', back: '' })),
    items: Object.entries(stock).map(([name, owned]) => ({ id: name.toLowerCase(), name, art: 'case', count: owned })),
    requests: requests.map(([slots, kit], i) => ({
      id: `r-${i + 1}`,
      ticket: i + 1,
      event: `Event ${i + 1}`,
      group: '',
      slots: slots.map((label) => label.toLowerCase()),
      kit: Object.entries(kit).map(([name, needed]) => ({ item: name.toLowerCase(), count: needed })),
    })),
  });
}

const card = (a, id) => plain(String(counter(a, 'relay')).split('data-tag="').find((part) => part.startsWith(`${id}"`)));

test('the headline states the problem, then the payoff', () => {
  assert.deepEqual(summary(example, 'first'), {
    score: '3/5',
    line: 'events leave with the whole kit.',
    notes: ['2 go empty-handed.'],
    spoken: '3 of 5 events leave with the whole kit. 2 go empty-handed.',
  });
  const due = '3 pieces must be back on time for the next pickup.';
  const against = ['2 change time compared with first come.', 'Everyone who had a kit keeps one.'];
  assert.deepEqual(summary(example, 'relay').notes, [...against, due]);
  assert.equal(summary(example, 'relay').score, '5/5');
  assert.deepEqual(summary(late, 'relay').notes, [...against, '1 still waits.', due]);
});

test('the headline admits it when an early ticket loses its kit', () => {
  const board = blankBoard();
  board.requests = [[1, 2], [2, 1], [3, 1]].map(([ticket, mics]) => ({
    id: `r-${ticket}`, ticket, event: `Event ${ticket}`, group: '', slots: ['s-1'], kit: [{ item: 'i-2', count: mics }],
  }));
  assert.deepEqual(summary(analyse(board), 'relay').notes, ['01 gives up the kit first come gave it.', '1 still waits.']);
});

test('first come shows two empty-handed events and names who holds each piece', () => {
  const markup = counter(example, 'first');
  assert.equal(count(markup, /class="tag is-waiting"/g), 2);
  assert.equal(count(markup, /class="piece is-missing"/g), 3);
  const text = plain(markup);
  assert.match(text, /Empty-handed/);
  assert.match(text, /Camera: 0 left, out with ticket 01/);
  assert.match(text, /Mic: 0 left, out with ticket 02/);
});

test('the relay view shows both moves with what staying would cost', () => {
  const markup = counter(example, 'relay');
  assert.equal(count(markup, /class="tag is-moved"/g), 2);
  assert.equal(count(markup, /class="tag is-found"/g), 2);
  assert.equal(count(markup, /is-missing/g), 0);
  const text = plain(markup);
  assert.match(text, /First come gave it Fri evening\. If it stayed: 4\/5 , without ticket 04/);
  assert.doesNotMatch(text, /\bWas (?:Thu|Fri|Sat)/, '"was" would not say which plan it means');
  assert.match(text, /If it stayed: 3\/5 , without ticket 04 ticket 05/);
  assert.match(text, /Straight on to Fri evening: Camera/);
  assert.match(text, /A late request walks in/);
});

test('a waiting event gets a verdict and three tested ways in', () => {
  const markup = counter(late, 'relay');
  const text = plain(markup);
  assert.match(text, /Put it in and ticket 04 waits instead/);
  assert.match(text, /Could it also go Sat morning\? 6\/6 , nobody else moves, 1 more handoff \(3 to 4\)/);
  assert.match(text, /Borrow 1 more Camera for Fri evening\? 6\/6 , nobody else moves, 1 more handoff \(3 to 4\)/);
  assert.match(text, /Could 04 Council Debate, Live also go Thu evening\? 6\/6 , 01 moves to Sat morning, 04 moves to Thu evening, 1 more handoff \(3 to 4\)/);
  assert.match(text, /from 23 single changes/);

  const [, attribute] = String(markup).match(/data-change="([^"]+)"/);
  const change = JSON.parse(attribute.replaceAll('&quot;', '"'));
  assert.equal(analyse(applyChange(late.board, change)).relay.booked, 6);
});

test('a fix that needs no extra handoff says that too', () => {
  const a = desk(['Fri'], { Camera: 1 }, [[['Fri'], { Camera: 1 }], [['Fri'], { Camera: 1 }]]);
  assert.match(card(a, 'r-2'), /Borrow 1 more Camera for Fri\? 2\/2 , nobody else moves, handoffs stay at 0/);
});

test('a tie on line order blames the ticket that settled it, even when a later one loses its kit', () => {
  const a = desk(['Fri', 'Sat'], { Camera: 1 }, [
    [['Fri', 'Sat'], { Camera: 1 }],
    [['Fri'], { Camera: 1 }],
    [['Fri', 'Sat'], { Camera: 1 }],
  ]);
  const text = card(a, 'r-2');
  assert.match(text, /Put it in and ticket 03 waits instead\. Same score, 2\/3\. Moves and steps tie too, so line order decides: ticket 01 is compared first and would drop to Sat\./);
  assert.doesNotMatch(text, /earlier ticket/);
  assert.match(card(late, 'r-1'), /line order decides: ticket 04 is compared first and would wait\./);
});

test('a waiting card admits a change that would seat it at the cost of another event', () => {
  const a = desk(['Fri'], { Camera: 1, Mic: 1 }, [
    [['Fri'], { Camera: 2, Mic: 1 }],
    [['Fri'], { Camera: 1, Mic: 1 }],
  ]);
  const text = card(a, 'r-1');
  assert.match(text, /None gets this kit out without costing another event its kit\. Borrowing 1 more Camera for Fri would seat it, but then ticket 02 waits, so the score stays 1\/2\./);
  assert.doesNotMatch(text, /None gets this kit out\./);
});

test('"if it stayed" names who would lose and gain a kit when the score is the same', () => {
  const a = desk(['Thu', 'Fri', 'Sat'], { Camera: 1 }, [
    [['Fri', 'Sat'], { Camera: 1 }],
    [['Fri'], { Camera: 1 }],
    [['Fri', 'Thu', 'Sat'], { Camera: 1 }],
    [['Thu'], { Camera: 1 }],
  ]);
  assert.match(card(a, 'r-1'), /First come gave it Fri\. If it stayed: still 3\/4, with ticket 03 instead of ticket 02 , but further from first choices\./);
});

test('board text is always escaped', () => {
  const nasty = '"><img src=x onerror=alert(1)>';
  assert.equal(String(html`<p title="${nasty}">${nasty}</p>`).includes('<img'), false);

  const board = withLateRequest(exampleBoard());
  board.title = nasty;
  board.slots.forEach((slot, i) => Object.assign(slot, { label: `${nasty}${i}`, out: nasty, back: nasty }));
  board.items.forEach((item, i) => { item.name = `${nasty}${i}`; });
  board.requests.forEach((request) => Object.assign(request, { event: nasty, group: nasty }));
  const a = analyse(board);
  const pages = [
    counter(a, 'first'), counter(a, 'relay'), lendingSheet(a, 'relay'), slips(a, 'relay'),
    requestForm(board, requestDraft(board, board.requests[0]), { errors: [{ text: nasty }], notice: nasty }),
    setupForm(setupDraft(board), { errors: [], notice: nasty }),
    ...handoffs(board, a.relay).map((handoff) => notBackCard(a, handoff)),
  ];
  assert.ok(pages.length > 6);
  for (const page of pages) assert.equal(String(page).includes('<img'), false);
});

test('markup carries no inline styles or handlers, which the page policy would block', () => {
  const pages = [
    counter(late, 'first'), counter(late, 'relay'), lendingSheet(late, 'relay'), slips(late, 'relay'),
    requestForm(late.board, requestDraft(late.board, null)), setupForm(setupDraft(late.board)),
    ...handoffs(late.board, late.relay).map((handoff) => notBackCard(late, handoff)),
  ];
  for (const page of pages) assert.doesNotMatch(String(page), /\s(?:style|on[a-z]+)=/);
});

test('ids on the counter are unique', () => {
  const ids = [...String(counter(late, 'relay')).matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('an empty board invites the first event', () => {
  const a = analyse(blankBoard());
  assert.equal(summary(a, 'relay').score, '0');
  const text = plain(counter(a, 'relay'));
  assert.match(text, /No events yet/);
  assert.match(text, /Add an event/);
});

test('the lending sheet lists every kit, borrowed pieces, handoffs and who waits', () => {
  const text = plain(lendingSheet(late, 'relay'));
  assert.match(text, /5 of 6 whole kits/);
  assert.match(text, /Check it is back: Camera from 01, needed by 04/);
  assert.match(text, /06 Robot Demo Stream : Fri evening is short of Camera/);
  const helped = analyse(applyChange(late.board, { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }));
  assert.match(plain(lendingSheet(helped, 'relay')), /Borrow in first: Camera/);
});

test('slips carry the kit, the times and the next ticket in the relay', () => {
  assert.equal(count(slips(late, 'relay'), /class="p-slip"/g), 5);
  const text = plain(slips(late, 'relay', 'debate'));
  assert.match(text, /Pick up Fri 16:30 Bring back Sat 09:00/);
  assert.match(text, /check Camera is back from 01 before handing over/);
  assert.match(text, /Mic goes straight on to 02/);
  assert.match(plain(slips(late, 'relay', 'r-1')), /No event has a kit to print/);
});

test('a slip never asks for more pieces than its own kit holds', () => {
  const mic = { Mic: 1 };
  const shared = desk(['Fri', 'Sat'], { Mic: 2 }, [[['Fri'], mic], [['Fri'], mic], [['Sat'], mic], [['Sat'], mic]]);
  const giver = plain(slips(shared, 'relay', 'r-1'));
  assert.match(giver, /Please be on time: Mic goes straight on to 03 or 04\./);
  assert.doesNotMatch(giver, /×2/);
  const taker = plain(slips(shared, 'relay', 'r-3'));
  assert.match(taker, /check Mic is back from 01 or 02 before handing over\. 03, 04 share this handoff: 2 must be back in all\./);
  assert.doesNotMatch(taker, /×2/);
});

test('a slip says "may be needed" when another event could cover the handoff', () => {
  const mic = { Mic: 1 };
  const a = desk(['Fri', 'Sat'], { Mic: 2 }, [[['Fri'], mic], [['Fri'], mic], [['Sat'], mic]]);
  const spare = desk(['Fri', 'Sat'], { Mic: 2 }, [[['Fri'], mic], [['Fri'], mic], [['Sat'], { Mic: 2 }]]);
  assert.match(plain(slips(a, 'relay', 'r-1')), /Mic may be needed straight away by 03\./);
  assert.match(plain(slips(spare, 'relay', 'r-1')), /Mic goes straight on to 03\./);
  assert.match(plain(slips(spare, 'relay', 'r-3')), /check Mic ×2 is back from 01, 02 before handing over\./);
});

test('the step buttons say what the count is now', () => {
  const board = exampleBoard();
  const text = plain(requestForm(board, requestDraft(board, board.requests[1])));
  assert.match(text, /One fewer Mic, now 2/);
  assert.match(text, /One more Mic, now 2/);
  assert.match(text, /One more Camera, now 0/);
});

test('a form round trip keeps the kit and treats blanks as not needed', () => {
  const board = exampleBoard();
  const draft = requestDraft(board, board.requests[0]);
  assert.deepEqual(kitFromCounts(board, draft.counts), board.requests[0].kit);
  draft.counts.tripod = NaN;
  assert.deepEqual(kitFromCounts(board, draft.counts), [{ item: 'camera', count: 1 }]);
});

/** What a number field reports. Text it cannot read leaves the value empty and sets badInput. */
const field = (value, badInput = false) => ({ value, validity: { badInput } });

test('a number field tells a mistyped count from a blank one', () => {
  assert.equal(readCount(field('', true)), UNREADABLE);
  assert.equal(readCount(field('1e1')), UNREADABLE);
  assert.ok(Number.isNaN(readCount(field(''))));
  assert.equal(readCount(field('2')), 2);
  assert.equal(readCount(field('0')), 0);
});

test('a mistyped mic count on ticket 04 is refused by name and never dropped from the kit', () => {
  const board = exampleBoard();
  const draft = requestDraft(board, board.requests[3]);
  draft.counts.mic = readCount(field('', true));
  assert.deepEqual(unreadableCounts('request', board, draft).map((error) => error.text), [
    'The count for Mic is not a number. Type a whole number, or 0 to leave it out',
  ]);
  // Even without that check, the piece stays in the kit and the validator refuses it.
  const kit = kitFromCounts(board, draft.counts);
  assert.deepEqual(kit.map((line) => line.item), ['camera', 'mic']);
  assert.equal(validateBoard(putRequest(board, { ...board.requests[3], kit })).ok, false);

  draft.counts.mic = readCount(field(''));
  assert.deepEqual(unreadableCounts('request', board, draft), []);
  assert.deepEqual(kitFromCounts(board, draft.counts), [{ item: 'camera', count: 1 }]);
});

test('a mistyped gear count is refused too, and a blank one still is', () => {
  const board = exampleBoard();
  const draft = setupDraft(board);
  draft.items[2].count = readCount(field('', true));
  assert.deepEqual(unreadableCounts('setup', board, draft).map((error) => error.text), ['The count for Mic is not a number. Type a whole number']);
  assert.equal(validateBoard(applySetup(board, draft)).ok, false);
  draft.items[2].count = readCount(field(''));
  assert.deepEqual(unreadableCounts('setup', board, draft), []);
  assert.equal(validateBoard(applySetup(board, draft)).ok, false);
});

test('a repainted form still marks the count it could not read', () => {
  const board = exampleBoard();
  const request = requestDraft(board, board.requests[3]);
  request.counts.mic = UNREADABLE;
  const markup = String(requestForm(board, request));
  assert.match(markup, /data-focus="count-mic" value="" placeholder="\?" aria-invalid="true">/);
  assert.equal(count(markup, /aria-invalid/g), 1);
  assert.match(plain(markup), /One more Mic, now not a number/);

  const setup = setupDraft(board);
  setup.items[2].count = UNREADABLE;
  assert.match(String(setupForm(setup)), /data-focus="owned-mic" value="" placeholder="\?" aria-invalid="true">/);
});

test('every time has an order button to keep the focus on, and the first one is only marked as off', () => {
  const markup = String(setupForm(setupDraft(exampleBoard())));
  const buttons = [...markup.matchAll(/data-focus="raise-(\w+)" aria-disabled="(\w+)"/g)].map(([, id, off]) => [id, off]);
  assert.deepEqual(buttons, [['thu', 'true'], ['fri', 'false'], ['sat', 'false']]);
  assert.doesNotMatch(markup, /\sdisabled/);
});

test('every kind of gear has a drawing and a label', () => {
  assert.deepEqual([...GEAR_DRAWINGS].sort(), [...ART_KEYS].sort());
  assert.deepEqual(Object.keys(GEAR_LABELS).sort(), [...ART_KEYS].sort());
});
