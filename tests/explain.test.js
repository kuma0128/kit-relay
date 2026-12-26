import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exampleBoard, withLateRequest } from '../src/example.js';
import {
  analyse, diffPlans, explainStay, explainWaiting, findRescues, handoffCount, handoffs, shortages, singleChanges, usedAt,
} from '../src/explain.js';
import { applyChange, stockAt } from '../src/model.js';
import { bruteForce, randomBoard } from './oracle.js';

const [THU, FRI, SAT] = [0, 1, 2];

function board(items, requests, labels = ['Fri']) {
  return {
    format: 'kit-relay-board',
    version: 1,
    title: 'Test',
    slots: labels.map((label) => ({ id: label.toLowerCase(), label, out: '', back: '' })),
    items: Object.entries(items).map(([id, count]) => ({ id, name: id, art: 'case', count })),
    extras: [],
    requests: requests.map(({ kit, slots }, i) => ({
      id: `r-${i + 1}`,
      ticket: i + 1,
      event: `Event ${i + 1}`,
      group: '',
      slots,
      kit: Object.entries(kit).map(([item, count]) => ({ item, count })),
    })),
  };
}

test('the example: first come serves 3 of 5, the relay serves all 5 by moving two events', () => {
  const a = analyse(exampleBoard());
  assert.equal(a.first.booked, 3);
  assert.deepEqual(a.relay, { slotOf: [THU, SAT, SAT, FRI, FRI], booked: 5, off: 2, steps: 2 });
  assert.deepEqual(diffPlans(a.first, a.relay), { moves: [0, 1], gains: [3, 4], loses: [] });
});

test('the example: the paper needs both moves, because its kit is all or nothing', () => {
  const a = analyse(exampleBoard());
  const stay = (index) => {
    const { booked, gains, loses, rule } = explainStay(a, index, FRI);
    return { booked, gains, loses, rule };
  };
  assert.deepEqual(stay(0), { booked: 4, gains: [], loses: [3], rule: 'kits' });
  assert.deepEqual(stay(1), { booked: 3, gains: [], loses: [3, 4], rule: 'kits' });
});

test('first come reasons name the pieces and the earlier tickets holding them', () => {
  const a = analyse(exampleBoard());
  assert.deepEqual(shortages(a.board, a.first, 3, { earlierOnly: true }), [{
    slot: 'fri',
    lines: [
      { item: 'camera', need: 1, have: 1, left: 0, short: 1, holders: [0] },
      { item: 'mic', need: 1, have: 2, left: 0, short: 1, holders: [1] },
    ],
  }]);
});

test('the late request: only one of two events can have the Friday camera', () => {
  const a = analyse(withLateRequest(exampleBoard()));
  assert.equal(a.relay.booked, 5);
  assert.equal(a.relay.slotOf[5], -1);
  const { plan, ...why } = explainWaiting(a, 5);
  assert.deepEqual(plan.slotOf, [THU, SAT, SAT, -1, FRI, FRI]);
  assert.deepEqual(why, { possible: true, booked: 5, moves: [], loses: [3], alsoGains: [], rule: 'line', decider: 3 });
});

test('a line order tie names the ticket that settled it, not the one that loses its kit', () => {
  const a = analyse(board({ camera: 1 }, [
    { kit: { camera: 1 }, slots: ['fri', 'sat'] },
    { kit: { camera: 1 }, slots: ['fri'] },
    { kit: { camera: 1 }, slots: ['fri', 'sat'] },
  ], ['Fri', 'Sat']));
  assert.deepEqual(a.relay.slotOf, [0, -1, 1]);
  const { plan, ...why } = explainWaiting(a, 1);
  assert.deepEqual(plan.slotOf, [1, 0, -1]);
  assert.deepEqual(why, { possible: true, booked: 2, moves: [0], loses: [2], alsoGains: [], rule: 'line', decider: 0 });
});

test('on random boards the deciding ticket is the first to differ, and does worse in the other plan', () => {
  let settled = 0;
  for (let seed = 8000; seed < 8300; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [2, 5] }));
    const place = (plan, i) => (plan.slotOf[i] < 0 ? Infinity : a.board.requests[i].slots.indexOf(a.board.slots[plan.slotOf[i]].id));
    a.relay.slotOf.forEach((s, i) => {
      if (s >= 0) return;
      const { possible, plan, rule, decider } = explainWaiting(a, i);
      if (!possible || rule !== 'line') return;
      assert.deepEqual(plan.slotOf.slice(0, decider), a.relay.slotOf.slice(0, decider), `seed ${seed}, event ${i}`);
      assert.ok(place(plan, decider) > place(a.relay, decider), `seed ${seed}, event ${i}`);
      settled += 1;
    });
  }
  assert.ok(settled > 0, 'no board was settled by line order');
});

test('staying put can swap one event for another at the same score, and both are reported', () => {
  const a = analyse(board({ camera: 1 }, [
    { kit: { camera: 1 }, slots: ['fri', 'sat'] },
    { kit: { camera: 1 }, slots: ['fri'] },
    { kit: { camera: 1 }, slots: ['fri', 'thu', 'sat'] },
    { kit: { camera: 1 }, slots: ['thu'] },
  ], ['Thu', 'Fri', 'Sat']));
  assert.deepEqual(a.first.slotOf, [FRI, -1, THU, -1]);
  assert.deepEqual(a.relay.slotOf, [SAT, FRI, -1, THU]);
  const { plan, ...stay } = explainStay(a, 0, FRI);
  assert.deepEqual(plan.slotOf, [FRI, -1, SAT, THU]);
  assert.deepEqual(stay, { booked: 3, moves: [0], gains: [2], loses: [1], rule: 'steps', decider: null });
});

test('the late request: three kinds of rescue, each with its real cost', () => {
  const a = analyse(withLateRequest(exampleBoard()));
  const { tested, rescues, ahead } = findRescues(a, 5);
  assert.equal(tested, 23);
  assert.equal(ahead, null);
  assert.deepEqual(rescues.map(({ kind, change, plan, moves, loses }) => ({ kind, change, booked: plan.booked, moves, loses })), [
    { kind: 'own', change: { type: 'open', request: 'r-1', slot: 'sat' }, booked: 6, moves: [], loses: [] },
    { kind: 'borrow', change: { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }, booked: 6, moves: [], loses: [] },
    { kind: 'other', change: { type: 'open', request: 'debate', slot: 'thu' }, booked: 6, moves: [0, 3], loses: [] },
  ]);
});

test('the late request: each rescue needs one more handoff, even the ones that move nobody', () => {
  const a = analyse(withLateRequest(exampleBoard()));
  assert.equal(handoffCount(a.board, a.relay), 3);
  assert.deepEqual(findRescues(a, 5).rescues.map(({ due }) => due), [
    { before: 3, after: 4 },
    { before: 3, after: 4 },
    { before: 3, after: 4 },
  ]);
});

test('the handoffs shown for a rescue are those of the board after the change', () => {
  let changedCount = 0;
  for (let seed = 5200; seed < 5320; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [2, 5], times: [2, 3] }));
    a.relay.slotOf.forEach((s, i) => {
      if (s >= 0) return;
      for (const { change, due } of findRescues(a, i).rescues) {
        const after = analyse(applyChange(a.board, change));
        const expected = { before: handoffCount(a.board, a.relay), after: handoffCount(after.board, after.relay) };
        assert.deepEqual(due, expected, `seed ${seed}`);
        if (due.before !== due.after) changedCount += 1;
      }
    });
  }
  assert.ok(changedCount > 0, 'no rescue changed the number of handoffs');
});

test('every rescue offered on random boards survives brute force', () => {
  let offered = 0;
  for (let seed = 5000; seed < 5150; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [2, 5] }));
    a.relay.slotOf.forEach((s, i) => {
      if (s >= 0) return;
      for (const rescue of findRescues(a, i).rescues) {
        const after = bruteForce(applyChange(a.board, rescue.change));
        assert.ok(after.booked > a.relay.booked, `seed ${seed}`);
        assert.ok(after.slotOf[i] >= 0, `seed ${seed}`);
        const { moves, loses } = diffPlans(a.relay, after);
        assert.deepEqual({ moves: rescue.moves, loses: rescue.loses }, { moves, loses }, `seed ${seed}`);
        offered += 1;
      }
    });
  }
  assert.ok(offered > 50, `only ${offered} rescues were offered`);
});

test('every waiting event is short of something at every time it could use', () => {
  for (let seed = 6000; seed < 6200; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [1, 6] }));
    for (const [plan, options] of [[a.first, { earlierOnly: true }], [a.relay, {}]]) {
      plan.slotOf.forEach((s, i) => {
        if (s >= 0) return;
        for (const { lines } of shortages(a.board, plan, i, options)) assert.ok(lines.length > 0, `seed ${seed}, event ${i}`);
      });
    }
  }
});

test('a kit the desk can never fill is called impossible, not unlucky', () => {
  const a = analyse(board({ camera: 1 }, [{ kit: { camera: 3 }, slots: ['fri'] }]));
  assert.deepEqual(explainWaiting(a, 0), { possible: false });
  const { rescues } = findRescues(a, 0);
  assert.deepEqual(rescues.map((rescue) => rescue.change), [{ type: 'borrow', slot: 'fri', item: 'camera', count: 2 }]);
});

test('when no single change is enough, no rescue is offered', () => {
  const a = analyse(board({ camera: 0, tripod: 0 }, [{ kit: { camera: 1, tripod: 1 }, slots: ['fri'] }]));
  assert.deepEqual(findRescues(a, 0), { tested: 2, rescues: [], ahead: null, swap: null });
});

test('a change that only trades one kit for another is not a rescue, but is reported', () => {
  const a = analyse(board({ camera: 1, mic: 1 }, [
    { kit: { camera: 2, mic: 1 }, slots: ['fri'] },
    { kit: { camera: 1, mic: 1 }, slots: ['fri'] },
  ]));
  assert.deepEqual(a.relay.slotOf, [-1, 0]);
  const { rescues, ahead, swap } = findRescues(a, 0);
  assert.deepEqual([rescues, ahead], [[], null]);
  assert.deepEqual(swap.change, { type: 'borrow', slot: 'fri', item: 'camera', count: 1 });
  assert.deepEqual([swap.plan.slotOf, swap.loses], [[0, -1], [1]]);
});

test('"none gets this kit out" is only true when brute force finds no tested change that seats it', () => {
  let checked = 0;
  for (let seed = 9000; seed < 9080; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [2, 4] }));
    a.relay.slotOf.forEach((s, i) => {
      if (s >= 0) return;
      const { rescues, swap } = findRescues(a, i);
      if (rescues.length > 0) return;
      const seats = singleChanges(a, i).some((change) => bruteForce(applyChange(a.board, change)).slotOf[i] >= 0);
      assert.equal(swap !== null, seats, `seed ${seed}, event ${i}`);
      checked += 1;
    });
  }
  assert.ok(checked > 0, 'every waiting event had a rescue');
});

test('when a change would help another event first, it says so', () => {
  const want = { kit: { camera: 1 }, slots: ['fri'] };
  const a = analyse(board({ camera: 1 }, [want, want, want]));
  assert.deepEqual(a.relay.slotOf, [0, -1, -1]);
  const { rescues, ahead } = findRescues(a, 2);
  assert.deepEqual(rescues, []);
  assert.deepEqual(ahead, { change: { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }, gains: [1], loses: [] });
});

test('serving more events can cost an early ticket its kit, and that is reported', () => {
  const a = analyse(board({ mic: 2 }, [
    { kit: { mic: 2 }, slots: ['fri'] },
    { kit: { mic: 1 }, slots: ['fri'] },
    { kit: { mic: 1 }, slots: ['fri'] },
  ]));
  assert.deepEqual(diffPlans(a.first, a.relay), { moves: [], gains: [1, 2], loses: [0] });
  const { plan, ...why } = explainWaiting(a, 0);
  assert.deepEqual(plan.slotOf, [0, -1, -1]);
  assert.deepEqual(why, { possible: true, booked: 1, moves: [], loses: [1, 2], alsoGains: [], rule: 'kits', decider: null });
});

test('no plan ever hands out more than the shelf holds', () => {
  for (let seed = 7000; seed < 7200; seed += 1) {
    const a = analyse(randomBoard(seed, { events: [0, 7] }));
    for (const plan of [a.first, a.relay]) {
      a.board.slots.forEach((slot, s) => {
        for (const item of a.board.items) {
          assert.ok(usedAt(a.board, plan, s, item.id) <= stockAt(a.board, slot.id, item.id), `seed ${seed}`);
        }
      });
    }
  }
});

test('handoffs list only pieces the next time cannot do without', () => {
  const a = analyse(exampleBoard());
  assert.deepEqual(handoffs(a.board, a.relay), [
    { item: 'camera', count: 1, from: THU, to: FRI, givers: [0], takers: [3] },
    { item: 'mic', count: 1, from: FRI, to: SAT, givers: [3], takers: [1] },
    { item: 'speaker', count: 1, from: FRI, to: SAT, givers: [4], takers: [1] },
  ]);
  assert.deepEqual(handoffs(a.board, a.first), []);
});

test('a piece borrowed for one time is not expected at the next', () => {
  const both = { kit: { camera: 1 } };
  const twoDays = board({ camera: 1 }, [{ ...both, slots: ['fri'] }, { ...both, slots: ['fri'] }, { ...both, slots: ['sat'] }], ['Fri', 'Sat']);
  const a = analyse(applyChange(twoDays, { type: 'borrow', slot: 'fri', item: 'camera', count: 1 }));
  assert.deepEqual(a.relay.slotOf, [0, 0, 1]);
  assert.deepEqual(handoffs(a.board, a.relay), [{ item: 'camera', count: 1, from: 0, to: 1, givers: [0, 1], takers: [2] }]);
});
