// A matched simulation. Input seeds and sums are enough to reproduce the table.
// Run from the project root with node study/run.js. No network or packages.
import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyse, diffPlans, handoffCount, handoffs, whatIfNotBack } from '../src/explain.js';
import { firstCome, queueTest } from '../src/solver.js';
import { validateBoard } from '../src/model.js';
import { outdoorWeek } from './outdoor.js';

const reference = outdoorWeek(20261226, 8, true, 4);
deepStrictEqual(reference, validateBoard(JSON.parse(readFileSync(new URL('./example.json', import.meta.url)))).board);
const sample = analyse(reference);
console.log('One importable example', sample.first, sample.relay, queueTest(reference));
console.log('events,weekday,flexible,weeks,first,tightestFirst,relay,beatFirst,beatTightest,plansDisplacingSomeone,firstHandoffs,relayHandoffs,weeksVulnerable,missTests,missesReducingService,protectedKits,protectedWins,tiesWithLossAvoided,protectUnderMax,protectedHandoffs,protectDisplaced');
for (const n of [6, 8, 10]) {
  for (const clustered of [false, true]) {
    for (const flex of [0, n / 2, n]) {
      const stats = {
        weeks: 0, first: 0, narrow: 0, relay: 0, gain: 0, gainOverNarrow: 0, loss: 0,
        firstDue: 0, relayDue: 0, vulnerable: 0, tests: 0, failures: 0,
        keep: 0, keepWin: 0, recover: 0, lower: 0, keepDue: 0, keepLost: 0,
      };
      for (let seed = 1; seed <= 300; seed += 1) {
        const b = outdoorWeek(seed, n, clustered, flex);
        equal(validateBoard(b).ok, true);
        const a = analyse(b);
        const narrow = firstCome({
          ...b, requests: b.requests.toSorted((x, y) => x.slots.length - y.slots.length),
        });
        const { first, relay } = a;
        ok(relay.booked >= Math.max(first.booked, narrow.booked));
        stats.weeks += 1;
        stats.first += first.booked;
        stats.narrow += narrow.booked;
        stats.relay += relay.booked;
        stats.gain += Number(relay.booked > first.booked);
        stats.gainOverNarrow += Number(relay.booked > narrow.booked);
        stats.loss += Number(diffPlans(first, relay).loses.length > 0);
        stats.firstDue += handoffCount(b, first);
        stats.relayDue += handoffCount(b, relay);
        let hit = false;
        for (const h of handoffs(b, relay)) {
          stats.tests += 1;
          const trial = whatIfNotBack(a, h);
          ok(Number.isInteger(trial.plan.booked));
          if (trial.plan.booked < relay.booked) {
            hit = true;
            stats.failures += 1;
          }
        }
        stats.vulnerable += Number(hit);

        // Added after seeing how often maximum throughput displaced a first-come event.
        const kept = a.protectedPlan;
        ok(first.booked <= kept.booked && kept.booked <= relay.booked);
        const keptLost = diffPlans(first, kept).loses.length;
        equal(keptLost, 0);
        stats.keep += kept.booked;
        stats.keepWin += Number(kept.booked > first.booked);
        stats.recover += Number(kept.booked === relay.booked && diffPlans(first, relay).loses.length > 0);
        stats.lower += Number(kept.booked < relay.booked);
        stats.keepDue += handoffCount(b, kept);
        stats.keepLost += keptLost;
      }
      console.log([n, clustered ? 'peak' : 'even', flex, ...Object.values(stats)].join(','));
    }
  }
}
