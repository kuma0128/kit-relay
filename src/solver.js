// Two ways to run the desk.
//
// firstCome: walk the line once; each event takes its best time that still has the whole kit.
//
// createDesk: the exact plan. Among every way to give events one time each (or none), where
// no time hands out more than it has and no kit is split, pick the plan with
//   1. the most events holding a whole kit
//   2. then the fewest events off their first-choice time
//   3. then the fewest total steps down everyone's list of times
//   4. then the better spot for the earlier ticket, compared down the line
// Rule 4 compares every event, so two different plans never tie: the best plan is unique.
//
// Method: dynamic programming over sets of events. After some times are processed,
// best[set] is the lowest price at which exactly that set can be fully served in them.
// Adding a time tries every group that fits into it next to every disjoint set already served.
// With n events and S times that is at most S * 3^n combinations: 3,188,646 at the
// 12 x 6 limit. There is no time-out and no "good enough" exit.

import { LIMITS, applyChange } from './model.js';

/** Turns rules 2 to 4 into one whole number, in the way digits make one number. */
export function priceUnits(n, S) {
  const base = S + 1;
  const line = new Array(n).fill(0);
  let unit = 1;
  for (let i = n - 1; i >= 0; i -= 1) {
    line[i] = unit;
    unit *= base;
  }
  const step = unit;
  const move = step * (n * (S - 1) + 1);
  return { line, step, move, ceiling: move * (n + 1) };
}

export function compile(board) {
  const n = board.requests.length;
  const S = board.slots.length;
  const K = board.items.length;
  if (n > LIMITS.requests || S > LIMITS.slots || K > LIMITS.items) {
    throw new RangeError('This board is larger than the exact solver accepts.');
  }
  const slotAt = new Map(board.slots.map((slot, s) => [slot.id, s]));
  const itemAt = new Map(board.items.map((item, k) => [item.id, k]));

  const cap = board.slots.map(() => board.items.map((item) => item.count));
  for (const extra of board.extras) cap[slotAt.get(extra.slot)][itemAt.get(extra.item)] += extra.count;

  const need = board.requests.map((request) => {
    const row = new Array(K).fill(0);
    for (const line of request.kit) row[itemAt.get(line.item)] = line.count;
    return row;
  });

  // rank[i][s]: 0 for a first choice, 1 for a second, ... and -1 when the event cannot use the time.
  const rank = board.requests.map((request) => {
    const row = new Array(S).fill(-1);
    request.slots.forEach((slotId, place) => { row[slotAt.get(slotId)] = place; });
    return row;
  });

  const fixed = board.requests.map((r) => r.issued ? slotAt.get(r.issued) : -1);
  let promised = 0;
  fixed.forEach((s, i) => {
    if (s < 0) return;
    promised |= 1 << i;
    // Keep the real preference rank for tie breaks. Only the promised column is legal.
    rank[i] = rank[i].map((value, j) => j === s ? value : -1);
  });
  const choices = board.requests.map((r) => r.slots.map((id) => slotAt.get(id)));
  return { n, S, K, cap, need, rank, choices, fixed, promised, loads: loadsBySet(need, n, K), units: priceUnits(n, S) };
}

/** loads[set * K + k]: how many of item k the whole set of events needs together. */
function loadsBySet(need, n, K) {
  const loads = new Int32Array((1 << n) * K);
  for (let set = 1; set < 1 << n; set += 1) {
    const i = 31 - Math.clz32(set);
    const rest = set ^ (1 << i);
    for (let k = 0; k < K; k += 1) loads[set * K + k] = loads[rest * K + k] + need[i][k];
  }
  return loads;
}

function priceOf(p, i, s) {
  const rank = p.rank[i][s];
  return rank === 0 ? 0 : rank * p.units.line[i] + rank * p.units.step + p.units.move;
}

/** Every group of events that time s can serve in full, with its price. Includes nobody. */
function groupsThatFit(p, s) {
  let open = 0;
  for (let i = 0; i < p.n; i += 1) if (p.rank[i][s] >= 0) open |= 1 << i;

  const groups = [];
  for (let set = open; ; set = (set - 1) & open) {
    let fits = true;
    for (let k = 0; k < p.K && fits; k += 1) fits = p.loads[set * p.K + k] <= p.cap[s][k];
    if (fits) {
      let price = 0;
      for (let i = 0; i < p.n; i += 1) if (set & (1 << i)) price += priceOf(p, i, s);
      groups.push({ set, price });
    }
    if (set === 0) break;
  }
  return groups;
}

function emptyTable(n) {
  const best = new Float64Array(1 << n).fill(Infinity);
  best[0] = 0;
  return { best, pick: null, slot: -1, prev: null, combinations: 0 };
}

function addSlot(table, p, s) {
  const full = (1 << p.n) - 1;
  const best = new Float64Array(full + 1).fill(Infinity);
  const pick = new Uint16Array(full + 1);
  let combinations = table.combinations;

  for (const { set, price } of groupsThatFit(p, s)) {
    const room = full ^ set;
    for (let served = room; ; served = (served - 1) & room) {
      const total = table.best[served] + price;
      const both = served | set;
      if (total < best[both]) {
        best[both] = total;
        pick[both] = set;
      }
      combinations += 1;
      if (served === 0) break;
    }
  }
  return { best, pick, slot: s, prev: table, combinations };
}

function describe(p, slotOf) {
  let booked = 0;
  let off = 0;
  let steps = 0;
  slotOf.forEach((s, i) => {
    if (s < 0) return;
    booked += 1;
    steps += p.rank[i][s];
    if (p.rank[i][s] > 0) off += 1;
  });
  return { slotOf, booked, off, steps };
}

/** Best plan in a finished table. `must` is a set of events that have to be served. */
function readPlan(table, p, must = 0) {
  must |= p.promised;
  let winner = -1;
  let winnerCount = -1;
  let winnerPrice = Infinity;
  for (let set = 0; set < table.best.length; set += 1) {
    if ((set & must) !== must || table.best[set] === Infinity) continue;
    let count = 0;
    let price = table.best[set];
    for (let i = 0; i < p.n; i += 1) {
      if (set & (1 << i)) count += 1;
      else price += p.S * p.units.line[i]; // waiting is worse than any listed time, for rule 4 only
    }
    if (count > winnerCount || (count === winnerCount && price < winnerPrice)) {
      winner = set;
      winnerCount = count;
      winnerPrice = price;
    }
  }
  if (winner < 0) return null;

  const slotOf = new Array(p.n).fill(-1);
  let left = winner;
  for (let step = table; step.prev; step = step.prev) {
    const group = step.pick[left];
    for (let i = 0; i < p.n; i += 1) if (group & (1 << i)) slotOf[i] = step.slot;
    left ^= group;
  }
  return describe(p, slotOf);
}

/**
 * Solves a board once and answers the follow-up questions the explanations need.
 * A plan is { slotOf, booked, off, steps }; slotOf[i] is a slot index or -1 for waiting.
 */
export function createDesk(board) {
  const p = compile(board);
  const every = board.slots.map((_, s) => s);
  const serve = (problem, slots) => slots.reduce(
    (table, s) => addSlot(table, problem, s),
    emptyTable(problem.n),
  );
  const table = serve(p, every);
  const tableWithout = new Map();
  const tried = new Map();

  return {
    plan: readPlan(table, p),
    combinations: table.combinations,

    /** Keep all first-come recipients on the list. Their times can still change. */
    keepingClubs(first) {
      const must = first.slotOf.reduce((mask, s, i) => (s < 0 ? mask : mask | (1 << i)), 0);
      return readPlan(table, p, must);
    },

    /** Best plan that serves event i, or null when no plan can. Reads the table already built. */
    planWith(i) {
      return readPlan(table, p, 1 << i);
    },

    /** Best plan that serves event i at time s, or null. */
    planHolding(i, s) {
      const rank = p.rank.map((row, j) => (j === i ? row.map((value, t) => (t === s ? value : -1)) : row));
      const held = { ...p, rank };
      return readPlan(serve(held, every), held, 1 << i);
    },

    /**
     * Best plan after one change (see applyChange). A change touches a single time, so the
     * table for all the other times is kept and only the changed time is added again.
     */
    planIf(change) {
      const key = JSON.stringify([change.type, change.slot, change.item ?? change.request, change.count ?? 0]);
      if (!tried.has(key)) {
        const s = board.slots.findIndex((slot) => slot.id === change.slot);
        if (!tableWithout.has(s)) tableWithout.set(s, serve(p, every.filter((t) => t !== s)));
        const changed = compile(applyChange(board, change));
        tried.set(key, readPlan(addSlot(tableWithout.get(s), changed, s), changed));
      }
      return tried.get(key);
    },
  };
}

export function solve(board) {
  return createDesk(board).plan;
}

// Both the actual queue and the arrival-order check use this same checkout rule.
function unclaimed(p) {
  const stock = p.cap.map((row) => [...row]);
  p.fixed.forEach((s, i) => {
    if (s >= 0) for (let k = 0; k < p.K; k += 1) stock[s][k] -= p.need[i][k];
  });
  return stock;
}

function checkout(p, left, i) {
  if (p.fixed[i] >= 0) return p.fixed[i];
  choice: for (const s of p.choices[i]) {
    const row = left[s];
    for (let k = 0; k < p.K; k += 1) if (p.need[i][k] > row[k]) continue choice;
    for (let k = 0; k < p.K; k += 1) row[k] -= p.need[i][k];
    return s;
  }
  return -1;
}

export function firstCome(board) {
  const p = compile(board);
  const left = unclaimed(p);
  return describe(p, board.requests.map((_, i) => checkout(p, left, i)));
}

/**
 * The relay's maximum count cannot depend on arrival order. Who gets served can.
 * Hold the actual relay fixed and compare it with first come under different queues.
 * Through eight tickets we take every order. Above that we rotate each shuffle so
 * each ticket gets the same number of turns in every place. Nothing is rescheduled.
 */
export function queueTest(board) {
  const p = compile(board);
  const n = p.n;
  const order = board.requests.map((_, i) => i);
  const bins = new Array(n + 1).fill(0);
  const misses = new Array(n).fill(0);
  const available = unclaimed(p);
  const left = available.map((row) => [...row]);
  let count = 0;
  function check(start) {
    for (let s = 0; s < p.S; s += 1) {
      for (let k = 0; k < p.K; k += 1) left[s][k] = available[s][k];
    }
    let booked = 0;
    for (let j = 0; j < n; j += 1) {
      const i = order[(start + j) % n];
      if (checkout(p, left, i) < 0) misses[i] += 1;
      else booked += 1;
    }
    bins[booked] += 1;
    count += 1;
  }

  function swap(i, j) {
    const old = order[i];
    order[i] = order[j];
    order[j] = old;
  }
  function visit(i) {
    if (i === n) { check(0); return; }
    for (let j = i; j < n; j += 1) {
      swap(i, j);
      visit(i + 1);
      swap(i, j);
    }
  }

  const exact = n <= 8;
  if (exact) {
    visit(0);
  } else {
    // Same 1,024 shuffles on a given line length every time the desk opens.
    let seed = 271828;
    for (let pass = 0; pass < 1024; pass += 1) {
      for (let j = n - 1; j > 0; j -= 1) {
        seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
        swap(j, Math.floor(seed / 4294967296 * (j + 1)));
      }
      for (let start = 0; start < n; start += 1) check(start);
    }
  }
  return { exact, count, bins, misses };
}

/** The first rule on which the chosen plan beats another one. */
export function decidingRule(chosen, other) {
  if (chosen.booked !== other.booked) return 'kits';
  if (chosen.off !== other.off) return 'moves';
  if (chosen.steps !== other.steps) return 'steps';
  return 'line';
}
