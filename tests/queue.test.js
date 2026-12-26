import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exampleBoard, withLateRequest } from '../src/example.js';
import { analyse } from '../src/explain.js';
import { queueTest, solve } from '../src/solver.js';
import { queueCard } from '../src/view.js';
import { randomBoard } from './oracle.js';

// An independent tiny desk. Per slot and item, count the kits already handed out.
// This uses a fresh sheet per order and has no dependency on the solver's compiler.
function exhaustive(board) {
  const n = board.requests.length;
  const misses = Array(n).fill(0);
  const bins = Array(n + 1).fill(0);
  let count = 0;
  function visit(line, rest) {
    if (rest.length) {
      for (const i of rest) visit([...line, i], rest.filter((j) => j !== i));
      return;
    }
    const ledger = [];
    for (const i of line) {
      const request = board.requests[i];
      const when = request.slots.find((slot) => request.kit.every(({ item, count: need }) => {
        const stock = board.items.find((g) => g.id === item).count;
        const extra = board.extras.find((g) => g.slot === slot && g.item === item)?.count || 0;
        let taken = 0;
        for (const loan of ledger) if (loan.slot === slot) taken += loan.kit.find((g) => g.item === item)?.count || 0;
        return need + taken <= stock + extra;
      }));
      if (when) ledger.push({ slot: when, kit: request.kit });
      else misses[i] += 1;
    }
    bins[ledger.length] += 1;
    count += 1;
  }
  visit([], board.requests.map((_, i) => i));
  return { exact: true, count, bins, misses };
}

test('all 120 arrival orders reveal the three outcomes, including 45 ties', () => {
  const b = exampleBoard();
  const all = queueTest(b);
  assert.deepEqual(all, { exact: true, count: 120, bins: [0, 0, 0, 45, 30, 45], misses: [0, 0, 0, 75, 45] });
  assert.deepEqual(all, exhaustive(b));
  const other = { ...b, requests: b.requests.toReversed() };
  const reversed = queueTest(other);
  assert.deepEqual(reversed.bins, all.bins);
  assert.deepEqual(reversed.misses, all.misses.toReversed());
  assert.equal(solve(other).booked, 5);
  const late = withLateRequest(b);
  assert.deepEqual(queueTest(late), exhaustive(late));
});

test('arrival counts agree with a separate item ledger on small boards, including extras', () => {
  for (let seed = 30; seed <= 87; seed += 1) {
    const b = randomBoard(seed, { events: [1, 6] });
    assert.deepEqual(queueTest(b), exhaustive(b), 'seed ' + seed);
  }
});

test('the larger sample is reproducible and gives everyone the same exposure to the first place', () => {
  const b = exampleBoard();
  b.requests = Array.from({ length: 12 }, (_, i) => ({
    ...b.requests[3], id: 'r-' + i, ticket: i + 1, event: 'Name ' + i,
  }));
  const initial = JSON.stringify(b);
  const a = queueTest(b);
  assert.equal(a.exact, false);
  assert.equal(a.count, 12288);
  assert.equal(a.bins[1], a.count);
  assert.deepEqual(a.misses, Array(12).fill(a.count - 1024));
  assert.deepEqual(a, queueTest(b));
  assert.match(String(queueCard(analyse(b))), /Sampled queues/);
  assert.equal(JSON.stringify(b), initial);
  b.requests.length = 8;
  const all = queueTest(b);
  assert.equal(all.exact, true);
  assert.equal(all.count, 40320);
});

test('the chart states its scope, labels a tie and escapes event names', () => {
  const b = exampleBoard();
  assert.match(String(queueCard(analyse(b))), /75 of 120/);
  b.requests.length = 2;
  b.requests[0].event = '<em>" &';
  const html = String(queueCard(analyse(b)));
  assert.match(html, /matches the relay count/);
  assert.match(html, /&lt;em&gt;&quot; &amp;/);
  assert.doesNotMatch(html, /<em>/);
});
