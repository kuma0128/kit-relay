import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleBoard, tradeOffBoard, withWalkIn, isIssuedTradeOff } from '../src/example.js';
import { issuePlan, releaseTicket, validateBoard, issueConflicts, parseBoardFile, serializeBoard, applyChange } from '../src/model.js';
import { analyse, findRescues, handoffs, whatIfNotBack, shortages } from '../src/explain.js';
import { slips, lendingSheet } from '../src/print.js';
import { queueTest } from '../src/solver.js';
import { counter, notBackCard, bookingCard } from '../src/view.js';
import { bruteForce, bruteForceKeeping, bruteForceLate, randomBoard } from './oracle.js';

const base = tradeOffBoard();
const fixed = issuePlan(base, analyse(base).protectedPlan);
const arrival = withWalkIn(fixed);

test('a sixth club would have taken 05’s camera, but cannot displace a confirmed ticket', () => {
  assert.deepEqual(analyse(withWalkIn(base)).protectedPlan.slotOf, [1, 1, -1, -1, -1, 0]);
  assert.ok(isIssuedTradeOff(fixed));
  assert.ok(!isIssuedTradeOff(arrival));
  const a = analyse(arrival);
  for (const plan of [a.relay, a.first, a.protectedPlan]) assert.deepEqual(plan.slotOf, [1, 0, -1, -1, 1, -1]);
  assert.deepEqual(queueTest(arrival).misses, [0, 0, 720, 720, 0, 720]);
  assert.equal(a.desk.planWith(5), null);
  assert.equal(a.desk.planHolding(1, 1), null);
  assert.equal(a.desk.planHolding(1, 0).booked, 3);
  const { rescues } = findRescues(a, 5);
  assert.ok(rescues.length);
  for (const rescue of rescues) {
    assert.deepEqual(rescue.plan, bruteForce(applyChange(arrival, rescue.change)));
    assert.equal(rescue.plan.slotOf[5], 0);
    assert.deepEqual(rescue.loses, []);
  }
  assert.match(String(counter(a, 'relay')), /current stock and issued tickets/);
  assert.match(String(counter(a, 'relay')), /Campus portraits\s+would move from Thu evening to Fri evening/);
  assert.match(String(counter(a, 'relay')), /Match photos\s+would lose its kit/);
  assert.deepEqual(analyse(releaseTicket(arrival, 't-1')).relay.slotOf, [-1, 0, 1, 1, 1, -1]);
});

test('issued slips are distinct from drafts and both modes honor the chosen column', () => {
  const a = analyse(fixed);
  assert.match(String(slips(analyse(base), 'keep')), /Draft · Protected plan/);
  assert.match(String(bookingCard(analyse(base), 'keep')), /Match photos/);
  assert.match(String(bookingCard(a, 'relay', 't-5')), /Collect the old slip/);
  assert.match(String(counter(a, 'relay')), /A sixth club/);
  for (const mode of ['relay', 'first']) {
    const sheet = String(lendingSheet(a, mode));
    const stubs = String(slips(a, mode));
    assert.match(sheet, /Issued plan/);
    assert.equal(stubs.match(/<b>Issued<\/b>/g).length, 3);
    assert.doesNotMatch(stubs, /Poetry circle|Zine interview|Draft/);
  }
});

test('version 2 is still readable, version 3 carries promises on file and refuses overbooking', () => {
  const prior = { ...base, version: 2 };
  assert.deepEqual(parseBoardFile(serializeBoard(prior)).board, base);
  assert.deepEqual(parseBoardFile(serializeBoard(fixed)).board, fixed);
  assert.ok(!validateBoard({ ...fixed, version: 2 }).ok);
  const invalid = structuredClone(fixed);
  invalid.requests[0].issued = 'thu';
  assert.ok(!validateBoard(invalid).ok);
  const tooMany = structuredClone(arrival);
  tooMany.requests[5].issued = 'thu';
  assert.match(validateBoard(tooMany).errors[0].text, /2, 6 need 2 × Camera/);
  const fewer = structuredClone(fixed);
  fewer.items.find((k) => k.id === 'mic').count = 1;
  assert.match(validateBoard(fewer).errors[0].text, /Issued tickets 1/);
  const edited = structuredClone(fixed);
  edited.slots[1].out = 'Fri 17:00';
  assert.equal(issueConflicts(fixed, edited).length, 2);
  assert.deepEqual(issueConflicts(fixed, withWalkIn(fixed)), []);
});

test('a held camera misses a return without silently breaking a promise', () => {
  const a = analyse(arrival);
  const h = handoffs(arrival, a.relay)[0];
  const trial = whatIfNotBack(a, h);
  assert.equal(trial.plan, null);
  assert.deepEqual(trial.atRisk, [4]);
  assert.match(String(notBackCard(a, h)), /Issued tickets at risk[\s\S]+Match photos/);
  assert.equal(a.relay.slotOf[4], 1);
});

test('a later issued ticket outranks an earlier unconfirmed request on the shelf', () => {
  const b = exampleBoard();
  b.requests[3].issued = 'fri';
  const a = analyse(b);
  assert.equal(a.first.slotOf[0], 0);
  const noTime = structuredClone(b);
  noTime.requests[0].slots = ['fri'];
  const x = analyse(noTime);
  assert.equal(x.first.slotOf[0], -1);
  assert.deepEqual(shortages(noTime, x.first, 0, { earlierOnly: true })[0].lines[0].holders, [3]);
});

test('partial reservations match independent enumeration, including late pieces and one-change repairs', () => {
  let checked = 0;
  for (let seed = 15500; seed < 16000; seed++) {
    const source = randomBoard(seed);
    const seedPlan = analyse(source);
    let b = issuePlan(source, [seedPlan.first, seedPlan.relay, seedPlan.protectedPlan][seed % 3]);
    b.requests.forEach((r, i) => { if ((seed + 5 * i) % 3 === 1) b = releaseTicket(b, r.id); });
    const a = analyse(b);
    assert.deepEqual(a.relay, bruteForce(b), String(seed));
    assert.deepEqual(a.protectedPlan, bruteForceKeeping(b, a.first));
    b.requests.forEach((r, i) => {
      if (r.issued) {
        checked++;
        assert.equal(b.slots[a.first.slotOf[i]].id, r.issued);
      }
      assert.deepEqual(a.desk.planWith(i), bruteForce(b, [i]));
    });
    for (const h of handoffs(b, a.relay)) {
      const expected = bruteForceLate(b, a.relay, h);
      const late = whatIfNotBack(a, h);
      assert.deepEqual(late.plan?.slotOf, expected?.slotOf);
      if (late.plan) assert.ok(late.isRestored);
      else assert.ok(late.atRisk.length > 0);
    }
  }
  assert.ok(checked > 250);
});
