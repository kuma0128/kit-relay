// "It's not back": one late piece, checked against every possible assignment.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { exampleBoard, withLateRequest } from '../src/example.js';
import { analyse, handoffs, whatIfNotBack } from '../src/explain.js';
import { applyChange, serializeBoard, validateBoard } from '../src/model.js';
import { counter, notBackCard } from '../src/view.js';
import { bruteForce, bruteForceLate, randomBoard } from './oracle.js';

const [THU, FRI, SAT] = [0, 1, 2];
const plain = (markup) => String(markup).replace(/<svg.*?<\/svg>/gs, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

/** Each request is [times, kit]. Times and gear are named by their labels. */
function desk(labels, stock, requests, extras = []) {
  return analyse({
    format: 'kit-relay-board',
    version: 1,
    title: 'Test',
    slots: labels.map((label) => ({ id: label.toLowerCase(), label, out: '', back: '' })),
    items: Object.entries(stock).map(([name, count]) => ({ id: name.toLowerCase(), name, art: 'case', count })),
    extras: extras.map(([slot, item, count]) => ({ slot: slot.toLowerCase(), item: item.toLowerCase(), count })),
    requests: requests.map(([slots, kit], i) => ({
      id: `r-${i + 1}`,
      ticket: i + 1,
      event: `Event ${i + 1}`,
      group: '',
      slots: slots.map((label) => label.toLowerCase()),
      kit: Object.entries(kit).map(([name, count]) => ({ item: name.toLowerCase(), count })),
    })),
  });
}

const links = (a) => handoffs(a.board, a.relay);
const outcome = ({ plan, moves, gains, loses, standIn, isRestored }) => ({
  slotOf: plan.slotOf, booked: plan.booked, moves, gains, loses, standIn, isRestored,
});
const borrowOne = (slot, item) => ({ type: 'borrow', slot, item, count: 1 });

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

test('the example: each late piece costs exactly one event, and one borrowed unit keeps the plan', () => {
  const a = analyse(exampleBoard());
  const [camera, mic, speaker] = links(a);
  const kept = { booked: 4, moves: [], gains: [], isRestored: true };
  assert.deepEqual(outcome(whatIfNotBack(a, camera)), {
    ...kept, slotOf: [THU, SAT, SAT, -1, FRI], loses: [3], standIn: borrowOne('fri', 'camera'),
  });
  assert.deepEqual(outcome(whatIfNotBack(a, mic)), {
    ...kept, slotOf: [THU, -1, SAT, FRI, FRI], loses: [1], standIn: borrowOne('sat', 'mic'),
  });
  assert.deepEqual(outcome(whatIfNotBack(a, speaker)), {
    ...kept, slotOf: [THU, -1, SAT, FRI, FRI], loses: [1], standIn: borrowOne('sat', 'speaker'),
  });
});

test('every handoff on random boards agrees with writing down every assignment', () => {
  let checked = 0;
  let hit = 0;
  let borrowed = 0;
  for (let seed = 11000; seed < 11120; seed += 1) {
    const board = randomBoard(seed, { events: [2, 5], times: [2, 3] });
    // The same board as it is, and with one unit borrowed at each time in turn.
    const boards = [board, ...board.slots.map((slot) => applyChange(board, borrowOne(slot.id, board.items[0].id)))];
    for (const version of boards) {
      const a = analyse(version);
      for (const handoff of links(a)) {
        const at = `seed ${seed}, extras ${JSON.stringify(version.extras)}, ${handoff.item} for time ${handoff.to}`;
        const late = whatIfNotBack(a, handoff);
        const expected = bruteForceLate(version, a.relay, handoff);
        assert.deepEqual(late.plan, { slotOf: expected.slotOf, booked: expected.booked }, at);

        // One unit short of what the plan needs is exactly when somebody is hit.
        const isHit = late.moves.length + late.loses.length > 0;
        assert.equal(isHit, late.left < late.needed, at);
        // The stand-in is for the missed time, never an earlier one, and it always brings the plan back.
        assert.equal(late.standIn.slot, version.slots[handoff.to].id, at);
        assert.equal(late.isRestored, true, at);
        // Whoever loses a kit is short of something at every time that is left.
        for (const { short } of late.why) {
          for (const { slot, lines } of short) {
            assert.ok(version.slots.findIndex((entry) => entry.id === slot) >= handoff.to, at);
            assert.ok(lines.length > 0, at);
          }
        }
        checked += 1;
        if (isHit) hit += 1;
        if (version.extras.some((extra) => extra.item === handoff.item)) borrowed += 1;
      }
    }
  }
  assert.ok(checked > 50 && hit > 20 && borrowed > 20, `checked ${checked}, hit ${hit}, borrowed ${borrowed}`);
});

test('a borrowed piece for the missed time still counts, and only the owned one is late', () => {
  const cam = { Camera: 1 };
  const a = desk(['Fri', 'Sat'], { Camera: 1 }, [[['Fri'], cam], [['Sat'], cam], [['Sat'], cam]], [['Sat', 'Camera', 1]]);
  assert.deepEqual(a.relay.slotOf, [0, 1, 1]);
  const [handoff] = links(a);
  const late = whatIfNotBack(a, handoff);
  assert.deepEqual([late.left, late.needed, late.plan.slotOf, late.loses], [1, 2, [0, 1, -1], [2]]);
  assert.equal(late.isRestored, true);
});

test('a piece borrowed for the time before has gone back, so the owned one is all the next time had', () => {
  const cam = { Camera: 1 };
  const a = desk(['Fri', 'Sat'], { Camera: 1 }, [[['Fri'], cam], [['Fri'], cam], [['Sat'], cam]], [['Fri', 'Camera', 1]]);
  const [handoff] = links(a);
  const late = whatIfNotBack(a, handoff);
  assert.deepEqual([late.left, late.plan.slotOf, late.loses], [0, [0, 0, -1], [2]]);
  assert.match(plain(notBackCard(a, handoff)), /One Camera from ticket 01 or ticket 02 misses Sat\./);
});

test('a second choice stays a second choice after the first has passed', () => {
  const cam = { Camera: 1 };
  const a = desk(['Thu', 'Fri', 'Sat'], { Camera: 2 }, [
    [['Thu'], { Camera: 2 }],
    [['Thu', 'Fri', 'Sat'], cam],
    [['Fri', 'Sat'], cam],
  ]);
  assert.deepEqual(a.relay.slotOf, [THU, FRI, FRI]);
  // 02 is off its first choice either way, so 03 keeps Friday. With Thursday struck off the lists,
  // both would seem to want Friday most, and 02 would win on line order.
  const late = whatIfNotBack(a, links(a)[0]);
  assert.deepEqual([late.plan.slotOf, late.moves, late.loses], [[THU, SAT, FRI], [1], []]);
  assert.match(plain(notBackCard(a, links(a)[0])), /3 of 3 events leave with the whole kit, the same number as planned\. Who is hit ticket 02 Event 2 goes Sat instead of Fri\./);
});

test('nobody is sent back to a time that has passed, even when its shelf had room', () => {
  const cam = { Camera: 1 };
  const a = desk(['Thu', 'Fri'], { Camera: 2 }, [[['Thu'], cam], [['Fri', 'Thu'], cam], [['Fri', 'Thu'], cam]]);
  assert.deepEqual(a.relay.slotOf, [0, 1, 1]);
  const late = whatIfNotBack(a, links(a)[0]);
  assert.deepEqual([late.plan.slotOf, late.loses], [[0, 1, -1], [2]]);
  assert.deepEqual(late.why[0].short.map(({ slot }) => slot), ['fri']);
});

test('the piece is back for the time after the missed one', () => {
  const cam = { Camera: 1 };
  const a = desk(['Thu', 'Fri', 'Sat'], { Camera: 1 }, [[['Thu'], cam], [['Fri', 'Sat'], cam]]);
  assert.deepEqual(a.relay.slotOf, [THU, FRI]);
  const late = whatIfNotBack(a, links(a)[0]);
  assert.deepEqual([late.plan.slotOf, late.moves, late.loses], [[THU, SAT], [1], []]);
});

test('one late piece out of several can be covered, and the card says so', () => {
  const a = desk(['Fri', 'Sat'], { Table: 4 }, [[['Fri'], { Table: 3 }], [['Sat'], { Table: 2 }]]);
  const [handoff] = links(a);
  assert.equal(handoff.count, 1);
  const late = whatIfNotBack(a, handoff);
  assert.deepEqual([late.plan.slotOf, late.left, late.needed], [[0, 1], 3, 2]);
  const text = plain(notBackCard(a, handoff));
  assert.match(text, /Nobody is hit Table: Sat needs 2 and the desk still has 3\./);
  assert.doesNotMatch(text, /Who is hit|Borrow/);
});

test('an unchanged score does not hide a swap', () => {
  const a = desk(['Fri', 'Sat'], { Camera: 1, Mic: 1 }, [
    [['Fri'], { Camera: 1 }],
    [['Sat'], { Camera: 1, Mic: 1 }],
    [['Sat'], { Mic: 1 }],
  ]);
  assert.deepEqual(a.relay.slotOf, [0, 1, -1]);
  const [handoff] = links(a);
  const late = whatIfNotBack(a, handoff);
  assert.deepEqual([late.plan.booked, late.loses, late.gains], [2, [1], [2]]);
  const text = plain(notBackCard(a, handoff));
  assert.match(text, /2 of 3 events leave with the whole kit, the same number as planned\./);
  assert.match(text, /ticket 02 Event 2 loses its Sat kit\. No plan for the times left can serve it\. Camera: needs 1, desk has 0/);
  assert.match(text, /ticket 03 Event 3 was waiting and gets a kit, Sat\./);
});

test('when two events could share the loss, the card names the rule that chose', () => {
  const a = desk(['Fri', 'Sat'], { Mic: 2 }, [[['Fri'], { Mic: 2 }], [['Sat'], { Mic: 1 }], [['Sat'], { Mic: 1 }]]);
  const [handoff] = links(a);
  const late = whatIfNotBack(a, handoff);
  assert.deepEqual(late.loses, [2]);
  const [{ short, forced }] = late.why;
  assert.deepEqual(short, [{ slot: 'sat', lines: [{ item: 'mic', need: 1, have: 1, left: 0, short: 1, holders: [1] }] }]);
  assert.deepEqual([forced.possible, forced.rule], [true, 'line']);
  const text = plain(notBackCard(a, handoff));
  assert.match(text, /It could go out instead of another kit\. Moves and steps tie too, so line order decides: ticket 02 is compared first and would wait\./);
  assert.match(text, /This tests one late Mic, while the plan counts on 2 coming back\./);
});

test('the question leaves the board, the plan and later answers exactly as they were', () => {
  const a = analyse(deepFreeze(withLateRequest(exampleBoard())));
  deepFreeze(a.relay);
  deepFreeze(a.first);
  const before = { board: serializeBoard(a.board), relay: JSON.stringify(a.relay), desk: JSON.stringify(a.desk.planWith(5)) };
  for (const handoff of links(a)) {
    const { rest } = whatIfNotBack(a, handoff);
    String(notBackCard(a, handoff));
    // The board made for the question is not one the app could save or open.
    assert.equal(validateBoard(rest).ok, false);
  }
  assert.deepEqual({ board: serializeBoard(a.board), relay: JSON.stringify(a.relay), desk: JSON.stringify(a.desk.planWith(5)) }, before);
  assert.deepEqual(a.relay, bruteForce(a.board));

  // Asking again gives the same answer, in any order.
  const [camera, mic] = links(a);
  const first = outcome(whatIfNotBack(a, camera));
  whatIfNotBack(a, mic);
  assert.deepEqual(outcome(whatIfNotBack(a, camera)), first);
});

test('the page action behind the button never commits, saves or replaces a board', async () => {
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  const body = source.match(/^ {2}'not-back'\(el\) \{([\s\S]*?)^ {2}\},/m)?.[1];
  assert.ok(body?.includes('notBackCard('));
  assert.doesNotMatch(body, /store|commit|keep\(|localStorage|setMode|render\(/);
});

test('the example cards say who is hit, why, and what to borrow', () => {
  const a = analyse(exampleBoard());
  const [camera, mic, speaker] = links(a).map((handoff) => plain(notBackCard(a, handoff)));
  assert.match(camera, /^One Camera from ticket 01 misses Fri evening and is back for Sat morning\. 4 of 5 events leave with the whole kit, not 5\./);
  assert.match(camera, /ticket 04 Council Debate, Live loses its Fri evening kit\. No plan for the times left can serve it\. Camera: needs 1, desk has 0/);
  assert.match(camera, /Borrow 1 more Camera for Fri evening \(pickup Fri 16:30\)\. Every ticket then goes out as planned\./);
  assert.match(mic, /^One Mic from ticket 04 misses Sat morning\. 4 of 5/);
  assert.match(mic, /ticket 02 Open Mic Warm-up loses its Sat morning kit\. No plan for the times left can serve it\. Mic: needs 2, desk has 1/);
  assert.match(speaker, /Borrow 1 more Speaker for Sat morning \(pickup Sat 09:30\)/);
});

test('every relay handoff has a button, and first come has none', () => {
  const a = analyse(exampleBoard());
  const buttons = (markup) => [...String(markup).matchAll(/data-act="not-back" data-item="([^"]+)" data-from="(\d)"/g)].map(([, item, from]) => [item, Number(from)]);
  assert.deepEqual(buttons(counter(a, 'relay')), links(a).map(({ item, from }) => [item, from]));

  const cam = { Camera: 1 };
  const plainWeek = desk(['Fri', 'Sat'], { Camera: 1 }, [[['Fri'], cam], [['Sat'], cam]]);
  assert.match(plain(counter(plainWeek, 'first')), /Straight on to Sat: Camera/);
  assert.deepEqual(buttons(counter(plainWeek, 'first')), []);
  assert.deepEqual(buttons(counter(plainWeek, 'relay')), [['camera', 0]]);
});
