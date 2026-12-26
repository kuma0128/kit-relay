// Everything the desk says about a plan is computed here, by solving the board again
// with one thing changed. No explanation is written without a plan behind it.

import { LIMITS, applyChange, extraAt, stockAt } from './model.js';
import { createDesk, decidingRule, firstCome } from './solver.js';

export function analyse(board) {
  const desk = createDesk(board);
  const first = firstCome(board);
  const relay = desk.plan;
  const protectedPlan = first.slotOf.some((s, i) => s >= 0 && relay.slotOf[i] < 0)
    ? desk.keepingClubs(first) : relay;
  return { board, desk, first, relay, protectedPlan };
}

/** Compare reservations with restarting the whole queue under the protective rule. */
export function restartCost(board) {
  const released = { ...board, requests: board.requests.map(({ issued, ...request }) => request) };
  const fresh = analyse(released);
  const affected = [];
  board.requests.forEach((r, i) => {
    if (!r.issued) return;
    const target = board.slots[fresh.protectedPlan.slotOf[i]];
    if (target?.id !== r.issued) affected.push({ request: r, from: r.issued, to: target?.id ?? null });
  });
  return { affected, fresh: fresh.protectedPlan.booked };
}

/** Event indexes that change between two plans of the same board. */
export function diffPlans(from, to) {
  const moves = [];
  const gains = [];
  const loses = [];
  from.slotOf.forEach((before, i) => {
    const after = to.slotOf[i];
    if (before === after) return;
    if (before < 0) gains.push(i);
    else if (after < 0) loses.push(i);
    else moves.push(i);
  });
  return { moves, gains, loses };
}

function holdersOf(board, plan, s, itemId) {
  const holders = [];
  let count = 0;
  board.requests.forEach((request, i) => {
    if (plan.slotOf[i] !== s) return;
    const line = request.kit.find((entry) => entry.item === itemId);
    if (!line) return;
    holders.push(i);
    count += line.count;
  });
  return { holders, count };
}

export function usedAt(board, plan, s, itemId) {
  return holdersOf(board, plan, s, itemId).count;
}

/**
 * For each time an unserved event could use: the pieces it is short of, and who has them.
 * `earlierOnly` looks at the shelf as it was when this event reached the counter.
 */
export function shortages(board, plan, index, { earlierOnly = false } = {}) {
  const seen = earlierOnly
    ? { slotOf: plan.slotOf.map((s, i) => (i < index || board.requests[i].issued ? s : -1)) }
    : { slotOf: plan.slotOf.map((s, i) => (i === index ? -1 : s)) };
  return board.requests[index].slots.map((slotId) => {
    const s = board.slots.findIndex((slot) => slot.id === slotId);
    const lines = [];
    for (const { item, count: need } of board.requests[index].kit) {
      const { holders, count: taken } = holdersOf(board, seen, s, item);
      const have = stockAt(board, slotId, item);
      const left = have - taken;
      if (need > left) lines.push({ item, need, have, left, short: need - left, holders });
    }
    return { slot: slotId, lines };
  });
}

/**
 * Another plan next to the chosen one: who moves, gains or loses, and the rule that decided.
 * Rule 4 is settled by the first ticket down the line whose time differs. That is `decider`, and
 * it always does worse in the other plan. It need not be the event that loses its kit.
 */
function compareWith(chosen, plan) {
  const rule = decidingRule(chosen, plan);
  const decider = rule === 'line' ? chosen.slotOf.findIndex((s, i) => s !== plan.slotOf[i]) : null;
  return { plan, booked: plan.booked, ...diffPlans(chosen, plan), rule, decider };
}

/** What the best plan would look like if this waiting event had to be served. */
export function explainWaiting(a, index) {
  const forced = a.desk.planWith(index);
  if (!forced) return { possible: false };
  const { gains, ...rest } = compareWith(a.relay, forced);
  return { possible: true, ...rest, alsoGains: gains.filter((i) => i !== index) };
}

/** What a moved event would cost everyone by keeping the time first come gave it. */
export function explainStay(a, index, slotIndex) {
  return compareWith(a.relay, a.desk.planHolding(index, slotIndex));
}

/** Every single change worth testing for one waiting event. At most 72 + 72 + 60 of them. */
export function singleChanges(a, index) {
  const { board, relay } = a;
  const changes = [];
  const room = (slot, item, count) => extraAt(board, slot, item) + count <= LIMITS.count;

  for (const slot of board.slots) {
    for (const item of board.items) {
      const wanted = board.requests.some((request) => (
        request.slots.includes(slot.id) && request.kit.some((line) => line.item === item.id)
      ));
      if (wanted && room(slot.id, item.id, 1)) changes.push({ type: 'borrow', slot: slot.id, item: item.id, count: 1 });
    }
  }
  for (const { slot, lines } of shortages(board, relay, index)) {
    for (const { item, short } of lines) {
      if (short > 1 && room(slot, item, short)) changes.push({ type: 'borrow', slot, item, count: short });
    }
  }
  for (const request of board.requests) {
    if (request.issued) continue;
    for (const slot of board.slots) {
      if (!request.slots.includes(slot.id)) changes.push({ type: 'open', request: request.id, slot: slot.id });
    }
  }
  return changes;
}

const KIND_ORDER = { own: 0, borrow: 1, other: 2 };

const gentlestFirst = (x, y) => (
  x.loses.length - y.loses.length
  || x.moves.length - y.moves.length
  || KIND_ORDER[x.kind] - KIND_ORDER[y.kind]
  || (x.change.count ?? 0) - (y.change.count ?? 0)
);

/**
 * Re-solves the full board for every single change and keeps those that serve this event
 * and raise the total. Returns the gentlest of each kind, with the handoffs needed before and
 * after it as `due`. Handoffs are shown, not ranked. Also returns:
 *   ahead  a change that raises the total but serves others first
 *   swap   the gentlest change that serves this event only by taking a kit from another
 */
export function findRescues(a, index) {
  const { board, relay } = a;
  const changes = singleChanges(a, index);
  const works = [];
  const swaps = [];
  let ahead = null;

  for (const change of changes) {
    const plan = a.desk.planIf(change);
    const isServed = plan.slotOf[index] >= 0;
    const isMore = plan.booked > relay.booked;
    if (!isServed && !isMore) continue;
    const { moves, gains, loses } = diffPlans(relay, plan);
    if (!isServed) {
      ahead ??= { change, gains, loses };
      continue;
    }
    const kind = change.type === 'borrow' ? 'borrow' : change.request === board.requests[index].id ? 'own' : 'other';
    (isMore ? works : swaps).push({ change, kind, plan, moves, loses, alsoGains: gains.filter((i) => i !== index) });
  }

  works.sort(gentlestFirst);
  swaps.sort(gentlestFirst);
  const rescues = works
    .filter((rescue, place) => works.findIndex((other) => other.kind === rescue.kind) === place)
    .map((rescue) => ({
      ...rescue,
      due: { before: handoffCount(board, relay), after: handoffCount(applyChange(board, rescue.change), rescue.plan) },
    }));
  return { tested: changes.length, rescues, ahead, swap: swaps[0] ?? null };
}

/**
 * Pieces that must come back from one time for the very next one to work.
 * Assumes borrowed-in pieces are used first and go back after their own time.
 */
export function handoffs(board, plan) {
  const list = [];
  for (let s = 0; s + 1 < board.slots.length; s += 1) {
    for (const item of board.items) {
      const out = holdersOf(board, plan, s, item.id);
      const next = holdersOf(board, plan, s + 1, item.id);
      const ownedOut = Math.max(0, out.count - extraAt(board, board.slots[s].id, item.id));
      const ready = stockAt(board, board.slots[s + 1].id, item.id) - ownedOut;
      if (next.count > ready) {
        list.push({ item: item.id, count: next.count - ready, from: s, to: s + 1, givers: out.holders, takers: next.holders });
      }
    }
  }
  return list;
}

/** How many pieces a plan needs straight back. */
export function handoffCount(board, plan) {
  return handoffs(board, plan).reduce((sum, entry) => sum + entry.count, 0);
}

/**
 * "It's not back": one unit of one relay handoff misses the next time and is there again after it.
 *
 * The question is solved on a board made for it and thrown away. `a` is only read.
 *   - Events served before the missed time keep their time, so they are left out of the solve.
 *   - Passed times have empty shelves, so nobody new is sent there.
 *   - Everyone still to come keeps their whole list of times. A second choice stays a second
 *     choice after the first has passed, so the four rules mean what they meant before.
 *   - The missed time has one unit fewer. Pieces borrowed for that time are still there.
 *
 * With one stand-in unit at the missed time, the rest of the relay plan is again the best plan for
 * the rest of the line: a better one would have made the whole relay plan better too. That is
 * solved here as well (`isRestored`) and not taken on trust.
 *
 * `why` has an entry for each event that loses its kit: what it is then short of at the times left,
 * and the best plan that still serves it. Indexes are those of the whole board, except inside
 * `forced`, which belongs to `rest`.
 */
export function whatIfNotBack(a, { item, to }) {
  const { board, relay } = a;
  const slot = board.slots[to].id;
  const open = relay.slotOf.flatMap((s, i) => (s < 0 || s >= to ? [i] : []));
  const passed = new Set(board.slots.slice(0, to).map((entry) => entry.id));
  // Counts below zero take pieces off a shelf. The board format refuses them, so this board
  // could not be saved or opened even by mistake.
  const rest = applyChange({
    ...board,
    requests: open.map((i) => board.requests[i]),
    extras: [
      ...board.extras.filter((extra) => !passed.has(extra.slot)),
      ...[...passed].flatMap((id) => board.items.map((owned) => ({ slot: id, item: owned.id, count: -owned.count }))),
    ],
  }, { type: 'borrow', slot, item, count: -1 });
  const desk = createDesk(rest);

  const withPast = (part) => {
    const slotOf = [...relay.slotOf];
    open.forEach((i, place) => { slotOf[i] = part.slotOf[place]; });
    return { slotOf, booked: slotOf.filter((s) => s >= 0).length };
  };
  // A late return can make the issued subset itself impossible. Name every affected
  // recipient and stop. Replanning in that case would revoke a promise by stealth.
  if (!desk.plan) {
    const atRisk = open.filter((i) => board.requests[i].issued === slot && board.requests[i].kit.some((x) => x.item === item));
    return { atRisk, left: stockAt(rest, slot, item), needed: usedAt(board, relay, to, item), plan: null };
  }
  const plan = withPast(desk.plan);
  const changed = diffPlans(relay, plan);
  const standIn = { type: 'borrow', slot, item, count: 1 };
  const restored = withPast(desk.planIf(standIn));

  const why = changed.loses.map((index) => {
    const place = open.indexOf(index);
    const short = shortages(rest, desk.plan, place)
      .filter((entry) => !passed.has(entry.slot))
      .map((entry) => ({
        slot: entry.slot,
        lines: entry.lines.map((line) => ({ ...line, holders: line.holders.map((i) => open[i]) })),
      }));
    return { index, short, forced: explainWaiting({ board: rest, desk, relay: desk.plan }, place) };
  });

  return {
    ...changed,
    plan,
    rest,
    why,
    left: stockAt(rest, slot, item),
    needed: usedAt(board, relay, to, item),
    standIn,
    isRestored: restored.slotOf.every((s, i) => s === relay.slotOf[i]),
  };
}
