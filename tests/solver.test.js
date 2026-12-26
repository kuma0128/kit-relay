import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exampleBoard } from '../src/example.js';
import { analyse, singleChanges } from '../src/explain.js';
import { LIMITS, applyChange, validateBoard } from '../src/model.js';
import { createDesk, firstCome, priceUnits, solve } from '../src/solver.js';
import { bruteForce, randomBoard } from './oracle.js';

function fullBoard({ demand, stock }) {
  const slots = Array.from({ length: LIMITS.slots }, (_, s) => ({ id: `s-${s}`, label: `Time ${s}`, out: '', back: '' }));
  const items = Array.from({ length: LIMITS.items }, (_, k) => ({ id: `i-${k}`, name: `Gear ${k}`, art: 'case', count: stock }));
  const requests = Array.from({ length: LIMITS.requests }, (_, i) => ({
    id: `r-${i}`,
    ticket: i + 1,
    event: `Event ${i}`,
    group: '',
    slots: slots.map((_, s) => slots[(s + i) % slots.length].id),
    kit: items.map((item) => ({ item: item.id, count: demand })),
  }));
  return { format: 'kit-relay-board', version: 1, title: 'Full', slots, items, extras: [], requests };
}

test('the random boards used below are valid boards', () => {
  for (let seed = 1; seed <= 60; seed += 1) assert.equal(validateBoard(randomBoard(seed)).ok, true, `seed ${seed}`);
});

test('the solver finds the same single best plan as brute force on 500 boards', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const board = randomBoard(seed);
    assert.deepEqual(solve(board), bruteForce(board), `seed ${seed}`);
  }
});

test('it also agrees on longer lines with fewer times', () => {
  for (let seed = 1000; seed < 1030; seed += 1) {
    const board = randomBoard(seed, { events: [7, 8], times: [2, 2], gear: [2, 4] });
    assert.deepEqual(solve(board), bruteForce(board), `seed ${seed}`);
  }
});

test('insisting on an event, or on an event at one time, matches brute force', () => {
  for (let seed = 2000; seed < 2120; seed += 1) {
    const board = randomBoard(seed, { events: [1, 5] });
    const desk = createDesk(board);
    board.requests.forEach((request, i) => {
      assert.deepEqual(desk.planWith(i), bruteForce(board, [i]), `seed ${seed}, event ${i}`);
      for (const slotId of request.slots) {
        const s = board.slots.findIndex((slot) => slot.id === slotId);
        const held = desk.planHolding(i, s);
        const expected = bruteForce(board, [i, s]);
        assert.deepEqual(held, expected, `seed ${seed}, event ${i} at ${s}`);
      }
    });
  }
});

test('testing a change gives exactly the plan of the changed board', () => {
  let compared = 0;
  for (let seed = 3000; seed < 3080; seed += 1) {
    const board = randomBoard(seed, { events: [2, 5] });
    const a = analyse(board);
    const waiting = a.relay.slotOf.indexOf(-1);
    if (waiting < 0) continue;
    for (const change of singleChanges(a, waiting)) {
      const changed = applyChange(board, change);
      const plan = a.desk.planIf(change);
      assert.deepEqual(plan, solve(changed), `seed ${seed}`);
      assert.deepEqual(plan, bruteForce(changed), `seed ${seed}`);
      compared += 1;
    }
  }
  assert.ok(compared > 100, `only ${compared} changes were compared`);
});

test('the relay never serves fewer events than first come', () => {
  for (let seed = 4000; seed < 4300; seed += 1) {
    const board = randomBoard(seed, { events: [0, 7] });
    assert.ok(solve(board).booked >= firstCome(board).booked, `seed ${seed}`);
  }
});

test('first come serves strictly in line order and skips what does not fit', () => {
  const plan = firstCome(exampleBoard());
  assert.deepEqual(plan, { slotOf: [1, 1, 2, -1, -1], booked: 3, off: 0, steps: 0 });
});

test('first come tries an event’s other times before turning it away', () => {
  const board = exampleBoard();
  board.requests[3].slots = ['fri', 'thu'];
  assert.deepEqual(firstCome(board).slotOf, [1, 1, 2, 0, -1]);
});

test('an empty line is a valid board with an empty plan', () => {
  const board = { ...exampleBoard(), requests: [] };
  assert.deepEqual(solve(board), { slotOf: [], booked: 0, off: 0, steps: 0 });
  assert.deepEqual(firstCome(board), { slotOf: [], booked: 0, off: 0, steps: 0 });
});

test('work stays within S x 3^n at the size limit, even when everything fits', () => {
  const desk = createDesk(fullBoard({ demand: 1, stock: LIMITS.requests }));
  assert.equal(desk.combinations, LIMITS.slots * 3 ** LIMITS.requests);
  assert.equal(desk.plan.booked, LIMITS.requests);
  assert.equal(desk.plan.off, 0);
});

test('a full board with one kit per time serves exactly one event per time', () => {
  const { plan, combinations } = createDesk(fullBoard({ demand: 2, stock: 3 }));
  assert.equal(plan.booked, LIMITS.slots);
  assert.equal(new Set(plan.slotOf.filter((s) => s >= 0)).size, LIMITS.slots);
  assert.ok(combinations < LIMITS.slots * 3 ** LIMITS.requests);
});

test('packed prices stay exact at the size limit and keep the rules in order', () => {
  const { line, step, move, ceiling } = priceUnits(LIMITS.requests, LIMITS.slots);
  assert.ok(Number.isSafeInteger(ceiling));
  const worstLine = line.reduce((sum, unit) => sum + unit * LIMITS.slots, 0);
  const worstSteps = LIMITS.requests * (LIMITS.slots - 1) * step;
  assert.ok(worstLine < step, 'line order can never outweigh one step');
  assert.ok(worstSteps + worstLine < move, 'steps can never outweigh one moved event');
});

test('boards above the limit are refused instead of being solved badly', () => {
  const board = fullBoard({ demand: 1, stock: 1 });
  board.requests.push({ ...board.requests[0], id: 'r-extra', ticket: 13 });
  assert.throws(() => solve(board), RangeError);
});
