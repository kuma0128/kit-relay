import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exampleBoard, tradeOffBoard } from '../src/example.js';
import { analyse } from '../src/explain.js';
import { validateBoard } from '../src/model.js';
import { lendingSheet, slips } from '../src/print.js';
import { keepCard, planFor } from '../src/view.js';
import { bruteForceKeeping, randomBoard } from './oracle.js';

test('protected plan agrees with complete enumeration on 500 independent small boards', () => {
  for (let seed = 8000; seed < 8500; seed += 1) {
    const b = randomBoard(seed);
    const a = analyse(b);
    const plan = planFor(a, 'keep');
    assert.deepEqual(plan, bruteForceKeeping(b, a.first), 'seed ' + seed);
    assert.ok(plan.booked >= a.first.booked && plan.booked <= a.relay.booked);
    assert.ok(a.first.slotOf.every((s, i) => s < 0 || plan.slotOf[i] >= 0));
    assert.equal(a.protectedPlan === a.relay,
      a.first.slotOf.every((s, i) => s < 0 || a.relay.slotOf[i] >= 0));
  }
});

test('the trade-off has three plans, each with the right paper trail', () => {
  const b = tradeOffBoard();
  assert.ok(validateBoard(b).ok);
  const a = analyse(b);
  assert.deepEqual([a.first.booked, a.relay.booked, a.protectedPlan.booked], [2, 4, 3]);
  assert.deepEqual(a.protectedPlan.slotOf, [1, 0, -1, -1, 1]);
  assert.match(String(keepCard(a)), /serve 1 fewer/);
  const paper = String(slips(a, 'keep'));
  assert.equal(paper.match(/Protected plan/g).length, 6);
  assert.match(paper, /Panel recording/);
  assert.match(paper, /Match photos/);
  assert.doesNotMatch(paper, /Zine interview|Poetry circle/);
  assert.match(String(lendingSheet(a, 'keep')), /Protected plan[\s\S]+3 of 5 whole kits/);
  assert.doesNotMatch(String(slips(a, 'relay')), /Panel recording/);
  assert.doesNotMatch(String(slips(a, 'first')), /Match photos/);
});

test('when no first-come event loses its booking, reusing the relay suffices', () => {
  const a = analyse(exampleBoard());
  assert.equal(a.protectedPlan, a.relay);
  assert.deepEqual(a.desk.keepingClubs(a.first), a.relay);
});
