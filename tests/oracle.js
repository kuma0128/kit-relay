// An independent, deliberately plain check on the solver. It shares no code with src/solver.js:
// it writes down every possible assignment, discards the ones that break a shelf, and compares
// the rest rule by rule as lists instead of as packed numbers.

/** `missing` = { item, to } takes one unit of that item off the shelf at that time only. */
function keepsWithinShelves(board, slotOf, missing = null) {
  return board.slots.every((slot, s) => board.items.every((item) => {
    const borrowed = board.extras
      .filter((extra) => extra.slot === slot.id && extra.item === item.id)
      .reduce((sum, extra) => sum + extra.count, 0);
    const used = board.requests
      .filter((_, i) => slotOf[i] === s)
      .flatMap((request) => request.kit)
      .filter((line) => line.item === item.id)
      .reduce((sum, line) => sum + line.count, 0);
    const late = missing !== null && missing.to === s && missing.item === item.id ? 1 : 0;
    return used <= item.count + borrowed - late;
  }));
}

/** [most kits, fewest off first choice, fewest steps, then each ticket in line order]; smaller is better. */
function verdictOf(board, slotOf) {
  const places = board.requests.map((request, i) => (
    slotOf[i] < 0 ? board.slots.length : request.slots.indexOf(board.slots[slotOf[i]].id)
  ));
  const served = places.filter((_, i) => slotOf[i] >= 0);
  return [
    -served.length,
    served.filter((place) => place > 0).length,
    served.reduce((sum, place) => sum + place, 0),
    ...places,
  ];
}

function isBetter(one, other) {
  const at = one.findIndex((value, i) => value !== other[i]);
  return at >= 0 && one[at] < other[at];
}

/** Best assignment as { slotOf, booked, off, steps }, or null. `must` = [event, slot?] to insist on. */
export function bruteForce(board, must = null) {
  return search(board, (slotOf) => (
    (!must || (slotOf[must[0]] >= 0 && (must[1] === undefined || slotOf[must[0]] === must[1])))
    && keepsWithinShelves(board, slotOf)
  ));
}

/**
 * Best assignment of the whole board when one unit of `item` misses time `to`. Events that `plan`
 * served before that time stay exactly there, and nobody else may use a time that has passed.
 */
export function bruteForceLate(board, plan, { item, to }) {
  return search(board, (slotOf) => (
    slotOf.every((s, i) => (plan.slotOf[i] >= 0 && plan.slotOf[i] < to ? s === plan.slotOf[i] : s < 0 || s >= to))
    && keepsWithinShelves(board, slotOf, { item, to })
  ));
}

export function bruteForceKeeping(board, first) {
  return search(board, (slotOf) => (
    slotOf.every((s, i) => s >= 0 || first.slotOf[i] < 0) && keepsWithinShelves(board, slotOf)
  ));
}

function search(board, isAllowed) {
  const slotOf = new Array(board.requests.length).fill(-1);
  let best = null;
  const visit = (i) => {
    if (i === slotOf.length) {
      if (board.requests.some((r, j) => r.issued && board.slots[slotOf[j]]?.id !== r.issued)) return;
      if (!isAllowed(slotOf)) return;
      const verdict = verdictOf(board, slotOf);
      if (!best || isBetter(verdict, best.verdict)) best = { verdict, slotOf: [...slotOf] };
      return;
    }
    slotOf[i] = -1;
    visit(i + 1);
    for (const slotId of board.requests[i].slots) {
      slotOf[i] = board.slots.findIndex((slot) => slot.id === slotId);
      visit(i + 1);
    }
    slotOf[i] = -1;
  };
  visit(0);
  if (!best) return null;
  const [kits, off, steps] = best.verdict;
  return { slotOf: best.slotOf, booked: kits === 0 ? 0 : -kits, off, steps };
}

/** Small seeded generator, so a failing board can be produced again. */
export function dice(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return (low, high) => low + Math.floor(next() * (high - low + 1));
}

function shuffled(roll, values) {
  const list = [...values];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = roll(0, i);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export function randomBoard(seed, { events = [0, 5], times = [1, 3], gear = [1, 3] } = {}) {
  const roll = dice(seed);
  const slots = Array.from({ length: roll(...times) }, (_, s) => ({ id: `s-${s + 1}`, label: `Time ${s + 1}`, out: '', back: '' }));
  const items = Array.from({ length: roll(...gear) }, (_, k) => ({ id: `i-${k + 1}`, name: `Gear ${k + 1}`, art: 'case', count: roll(0, 3) }));
  const extras = roll(0, 3) === 0 ? [{ slot: slots[0].id, item: items[0].id, count: roll(1, 2) }] : [];
  const requests = Array.from({ length: roll(...events) }, (_, i) => ({
    id: `r-${i + 1}`,
    ticket: i + 1,
    event: `Event ${i + 1}`,
    group: '',
    slots: shuffled(roll, slots.map((slot) => slot.id)).slice(0, roll(1, slots.length)),
    kit: shuffled(roll, items.map((item) => item.id)).slice(0, roll(1, items.length)).map((item) => ({ item, count: roll(1, 2) })),
  }));
  return { format: 'kit-relay-board', version: 1, title: `Random ${seed}`, slots, items, extras, requests };
}
