// Follow-up after the displacement result. All of these scenarios are fictional.
// The last request in each matched week arrives after the desk has issued its first batch.
import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { analyse, diffPlans, handoffs, whatIfNotBack } from '../src/explain.js';
import { issuePlan, validateBoard } from '../src/model.js';
import { outdoorWeek } from './outdoor.js';

console.log('events,weekday,flexible,weeks,protected,movesFromFirst,missTests,missesThreateningIssued,issuedBeforeLast,brokenIfFresh,timesMovedIfFresh,weeksWithBrokenPromiseIfFresh,issuedThenFit,issuedLost,issuedGain,finalMax,withIssueMaxCost');
for (const n of [6, 8, 10]) {
  for (const peak of [false, true]) {
    for (const flex of [0, n / 2, n]) {
      const totals = {
        weeks: 0, protected: 0, moves: 0, missTests: 0, misses: 0, prior: 0, broken: 0, moved: 0, weeksAffected: 0,
        issuedThenFit: 0, lost: 0, gain: 0, max: 0, opportunity: 0,
      };
      for (let seed = 1; seed <= 300; seed++) {
        const board = outdoorWeek(seed, n, peak, flex);
        const fresh = analyse(board);
        const complete = fresh.protectedPlan;
        totals.weeks++;
        totals.protected += complete.booked;
        totals.moves += diffPlans(fresh.first, complete).moves.length;
        const allIssued = analyse(issuePlan(board, complete));
        deepStrictEqual(allIssued.relay.slotOf, complete.slotOf);
        // Ask whether one missing unit would leave too few units for all issued pickups.
        for (const handoff of handoffs(board, complete)) {
          totals.missTests++;
          const result = whatIfNotBack(allIssued, handoff);
          if (result.atRisk) totals.misses++;
        }

        const early = { ...board, requests: board.requests.slice(0, -1) };
        const prior = analyse(early).protectedPlan;
        totals.prior += prior.booked;
        const change = diffPlans(prior, complete);
        totals.broken += change.loses.length;
        totals.moved += change.moves.length;
        totals.weeksAffected += Number(change.loses.length + change.moves.length > 0);

        const issued = issuePlan(early, prior);
        const after = { ...issued, requests: [...issued.requests, board.requests.at(-1)] };
        equal(validateBoard(after).ok, true);
        const held = analyse(after).relay;
        ok(prior.slotOf.every((s, i) => s < 0 || held.slotOf[i] === s));
        ok(held.booked <= fresh.relay.booked);
        totals.issuedThenFit += held.booked;
        totals.lost += Math.max(0, complete.booked - held.booked);
        totals.gain += Math.max(0, held.booked - complete.booked);
        totals.max += fresh.relay.booked;
        totals.opportunity += fresh.relay.booked - held.booked;
      }
      console.log([n, peak ? 'peak' : 'even', flex, ...Object.values(totals)].join(','));
    }
  }
}
