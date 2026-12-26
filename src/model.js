// The board: what it may contain, how it is checked, and the pure edits on it.
// Every board in the app (typed, imported, restored) passes validateBoard first.

export const FORMAT = 'kit-relay-board';
export const VERSION = 3;

export const LIMITS = Object.freeze({
  requests: 12,
  slots: 6,
  items: 12,
  count: 99,
  ticket: 999,
  title: 48,
  event: 40,
  group: 40,
  label: 24,
  name: 24,
  time: 24,
  fileBytes: 64 * 1024,
});

export const ART_KEYS = Object.freeze([
  'camera', 'tripod', 'mic', 'speaker', 'projector', 'table',
  'light', 'reel', 'tent', 'radio', 'board', 'case', 'sign', 'cooler', 'net', 'wagon',
]);

const ID = /^[a-z][a-z0-9-]{0,23}$/;
// Control characters, zero-width marks and text-direction overrides.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

// Long runs of digits that are not phone numbers: 2026-12-19, 19.12.2026, and spans like 2026-2027.
const DATE = /\b(?:19|20)\d{2}([-.])\d{1,2}\1\d{1,2}\b|\b\d{1,2}([-.])\d{1,2}\2(?:19|20)\d{2}\b/g;
const YEAR_SPAN = /^(?:19|20)\d{2}\s*-\s*(?:19|20)\d{2}[\s().+-]*$/;

/** Catches e-mail addresses and handles, and (optionally) phone-length numbers. Cannot spot names. */
export function looksLikeContact(text, phone = false) {
  if (/\S@\S|(^|\s)@\S/.test(text)) return true;
  if (!phone) return false;
  const runs = text.replace(DATE, ' / ').match(/(?:\d[\s().+-]*){7,}/g) ?? [];
  // A span has to be the whole run, so a phone number cannot hide beside one.
  return runs.some((run) => !YEAR_SPAN.test(run));
}

/* ---------- strict reading ---------- */

function record(value, keys, at, fail) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(at, 'This should be an object');
    return null;
  }
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined) fail(at, `Unknown field "${unknown.slice(0, 24)}"`);
  const missing = keys.find((key) => !Object.hasOwn(value, key));
  if (missing !== undefined) {
    fail(at, `Missing field "${missing}"`);
    return null;
  }
  return value;
}

function list(value, { at, min = 0, max, few, many }, fail) {
  if (!Array.isArray(value)) {
    fail(at, 'This should be a list');
    return [];
  }
  if (value.length < min) fail(at, few);
  if (value.length > max) {
    fail(at, many);
    return [];
  }
  return value;
}

function text(value, { at, what, max, required = false, phone = false }, fail) {
  if (typeof value !== 'string') {
    fail(at, `${what} should be text`);
    return '';
  }
  const clean = value.normalize('NFC').trim();
  if (required && clean === '') fail(at, `${what} is needed`);
  if (clean.length > max) fail(at, `${what} is over ${max} characters`);
  if (HIDDEN.test(clean)) fail(at, `${what} contains hidden characters`);
  if (looksLikeContact(clean, phone)) fail(at, `${what} looks like contact details. Keep people off the board`, { readable: true });
  return clean;
}

function whole(value, { at, what, min, max }, fail) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(at, `${what} should be a whole number from ${min} to ${max}`);
    return min;
  }
  return value;
}

function identifier(value, taken, at, fail) {
  if (typeof value !== 'string' || !ID.test(value)) {
    fail(at, 'This id is not valid');
    return '';
  }
  if (taken.has(value)) fail(at, `The id "${value}" is used twice`);
  taken.add(value);
  return value;
}

function reference(value, known, at, what, fail) {
  if (typeof value !== 'string' || !known.has(value)) {
    fail(at, `${what} is not on this board`);
    return '';
  }
  return value;
}

function onlyOnce(value, seen, at, message, fail) {
  const key = value.toLowerCase();
  if (key !== '' && seen.has(key)) fail(at, message);
  seen.add(key);
}

/**
 * Checks a value against the whole format and rebuilds it from known fields only.
 * Returns { ok: true, board } or { ok: false, errors: [{ at, text }] }.
 * When contact details are the only problem, a refusal also carries the board as `readable`, so
 * that one saved in this browser before a check was tightened can be shown and corrected.
 */
export function validateBoard(input) {
  const errors = [];
  let isReadable = true;
  const fail = (at, message, { readable = false } = {}) => {
    errors.push({ at, text: message });
    if (!readable) isReadable = false;
  };
  const board = readBoard(input, fail);
  if (errors.length === 0) return { ok: true, board };
  return isReadable ? { ok: false, errors, readable: board } : { ok: false, errors };
}

const KEYS = ['format', 'version', 'title', 'slots', 'items', 'extras', 'nextTicket', 'requests'];
const KEYS_V1 = KEYS.filter((key) => key !== 'nextTicket');

function readBoard(input, fail) {
  // Version 1 had no ticket counter. Such a board carries on from the last ticket in its line.
  const isV1 = input?.version === 1;
  const top = record(input, isV1 ? KEYS_V1 : KEYS, 'board', fail);
  if (!top) return null;
  if (top.format !== FORMAT) fail('format', 'This is not a Kit Relay board');
  if (!isV1 && top.version !== 2 && top.version !== VERSION) fail('version', `This app reads board versions 1 to ${VERSION}`);

  const title = text(top.title, { at: 'title', what: 'Board name', max: LIMITS.title, required: true, phone: true }, fail);

  const slotIds = new Set();
  const labels = new Set();
  const slots = [];
  list(top.slots, {
    at: 'slots', min: 1, max: LIMITS.slots, few: 'Add at least one time', many: `A board holds up to ${LIMITS.slots} times`,
  }, fail).forEach((value, index) => {
    const at = `slots[${index}]`;
    const slot = record(value, ['id', 'label', 'out', 'back'], at, fail);
    if (!slot) return;
    const id = identifier(slot.id, slotIds, `${at}.id`, fail);
    const label = text(slot.label, { at: `${at}.label`, what: 'Time name', max: LIMITS.label, required: true }, fail);
    onlyOnce(label, labels, `${at}.label`, `Two times are called "${label}"`, fail);
    const out = text(slot.out, { at: `${at}.out`, what: 'Pickup', max: LIMITS.time }, fail);
    const back = text(slot.back, { at: `${at}.back`, what: 'Return', max: LIMITS.time }, fail);
    slots.push({ id, label, out, back });
  });

  const itemIds = new Set();
  const names = new Set();
  const items = [];
  list(top.items, {
    at: 'items', min: 1, max: LIMITS.items, few: 'Add at least one piece of gear', many: `A board holds up to ${LIMITS.items} kinds of gear`,
  }, fail).forEach((value, index) => {
    const at = `items[${index}]`;
    const item = record(value, ['id', 'name', 'art', 'count'], at, fail);
    if (!item) return;
    const id = identifier(item.id, itemIds, `${at}.id`, fail);
    const name = text(item.name, { at: `${at}.name`, what: 'Gear name', max: LIMITS.name, required: true, phone: true }, fail);
    onlyOnce(name, names, `${at}.name`, `Two pieces of gear are called "${name}"`, fail);
    if (!ART_KEYS.includes(item.art)) fail(`${at}.art`, 'This picture does not exist');
    const count = whole(item.count, { at: `${at}.count`, what: `Count for ${name || 'gear'}`, min: 0, max: LIMITS.count }, fail);
    items.push({ id, name, art: item.art, count });
  });

  const pairs = new Set();
  const extras = [];
  list(top.extras, {
    at: 'extras', max: LIMITS.slots * LIMITS.items, many: 'Too many borrowed pieces',
  }, fail).forEach((value, index) => {
    const at = `extras[${index}]`;
    const extra = record(value, ['slot', 'item', 'count'], at, fail);
    if (!extra) return;
    const slot = reference(extra.slot, slotIds, `${at}.slot`, 'This time', fail);
    const item = reference(extra.item, itemIds, `${at}.item`, 'This gear', fail);
    const pair = `${slot}/${item}`;
    if (pairs.has(pair)) fail(at, 'The same gear is borrowed twice for one time');
    pairs.add(pair);
    const count = whole(extra.count, { at: `${at}.count`, what: 'Borrowed count', min: 1, max: LIMITS.count }, fail);
    extras.push({ slot, item, count });
  });

  const requestIds = new Set();
  const requests = [];
  let lastTicket = 0;
  list(top.requests, {
    at: 'requests', max: LIMITS.requests, many: `A board holds up to ${LIMITS.requests} events`,
  }, fail).forEach((value, index) => {
    const at = `requests[${index}]`;
    const fields = ['id', 'ticket', 'event', 'group', 'slots', 'kit'];
    if (top.version === 3 && value && Object.hasOwn(value, 'issued')) fields.push('issued');
    const request = record(value, fields, at, fail);
    if (!request) return;
    const id = identifier(request.id, requestIds, `${at}.id`, fail);
    const ticket = whole(request.ticket, { at: `${at}.ticket`, what: 'Ticket number', min: 1, max: LIMITS.ticket }, fail);
    if (ticket <= lastTicket) fail(`${at}.ticket`, 'Ticket numbers should go up along the line');
    lastTicket = ticket;
    const event = text(request.event, { at: `${at}.event`, what: 'Event name', max: LIMITS.event, required: true, phone: true }, fail);
    const group = text(request.group, { at: `${at}.group`, what: 'Club or group', max: LIMITS.group, phone: true }, fail);

    const chosen = new Set();
    list(request.slots, {
      at: `${at}.slots`, min: 1, max: LIMITS.slots, few: 'Pick at least one time', many: 'Too many times',
    }, fail).forEach((slotId, place) => {
      const slot = reference(slotId, slotIds, `${at}.slots[${place}]`, 'This time', fail);
      if (chosen.has(slot)) fail(`${at}.slots[${place}]`, 'The same time is picked twice');
      chosen.add(slot);
    });

    const packed = new Set();
    const kit = [];
    list(request.kit, {
      at: `${at}.kit`, min: 1, max: LIMITS.items, few: 'Put at least one piece in the kit', many: 'Too many kinds of gear in one kit',
    }, fail).forEach((entry, place) => {
      const lineAt = `${at}.kit[${place}]`;
      const line = record(entry, ['item', 'count'], lineAt, fail);
      if (!line) return;
      const item = reference(line.item, itemIds, `${lineAt}.item`, 'This gear', fail);
      if (packed.has(item)) fail(lineAt, 'The same gear is listed twice in one kit');
      packed.add(item);
      const count = whole(line.count, { at: `${lineAt}.count`, what: 'Kit count', min: 1, max: LIMITS.count }, fail);
      kit.push({ item, count });
    });

    const clean = { id, ticket, event, group, slots: [...chosen], kit };
    if (fields.includes('issued')) {
      clean.issued = reference(request.issued, chosen, at + '.issued', 'The issued time for ticket ' + ticket, fail);
    }
    requests.push(clean);
  });

  let nextTicket = lastTicket + 1;
  if (!isV1) {
    nextTicket = whole(top.nextTicket, { at: 'nextTicket', what: 'Next ticket number', min: 1, max: LIMITS.ticket + 1 }, fail);
    if (nextTicket <= lastTicket) fail('nextTicket', 'The next ticket number should be above every ticket in the line');
  }

  const board = { format: FORMAT, version: VERSION, title, slots, items, extras, nextTicket, requests };
  // Validate the promised subset independently of the optimizer, including shared pieces.
  for (const slot of slots) {
    const issued = requests.filter((r) => r.issued && r.issued === slot.id);
    if (!issued.length) continue;
    for (const item of items) {
      const users = issued.filter((r) => r.kit.some((piece) => piece.item === item.id));
      const need = users.reduce((sum, r) => sum + r.kit.find((piece) => piece.item === item.id).count, 0);
      if (need > stockAt(board, slot.id, item.id)) {
        fail('requests', `Issued tickets ${users.map((r) => r.ticket).join(', ')} need ${need} × ${item.name} for ${slot.label}. Release a ticket first`);
      }
    }
  }
  return board;
}

/** Confirm the current allocation. A new arrival can only use what is left. */
export function issuePlan(board, plan) {
  return {
    ...board, version: VERSION,
    requests: board.requests.map((r, i) => r.issued || plan.slotOf[i] < 0 ? r : { ...r, issued: board.slots[plan.slotOf[i]].id }),
  };
}

export function releaseTicket(board, id) {
  const requests = board.requests.map((r) => {
    if (r.id !== id) return r;
    const { issued, ...free } = r;
    return free;
  });
  return { ...board, requests };
}

/** An edit cannot change a commitment. Opening another file starts a different board. */
export function issueConflicts(before, after) {
  return before.requests.flatMap((r) => {
    if (!r.issued) return [];
    const req = after.requests.find((row) => row.id === r.id);
    const fingerprint = (b, row) => {
      const time = b.slots.find((s) => s.id === r.issued);
      const kit = row?.kit.map((p) => [p.item, b.items.find((k) => k.id === p.item)?.name, p.count]);
      return JSON.stringify([row?.issued, row?.ticket, row?.event, row?.group, kit, time?.label, time?.out, time?.back]);
    };
    if (fingerprint(before, r) === fingerprint(after, req)) return [];
    return [{ at: 'requests', text: `Release ticket ${r.ticket} (${r.event}) before changing its booking` }];
  });
}

/* ---------- files ---------- */

export function parseBoardFile(source) {
  if (new TextEncoder().encode(source).length > LIMITS.fileBytes) {
    return { ok: false, errors: [{ at: 'file', text: 'The file is larger than any Kit Relay board' }] };
  }
  let value;
  try {
    value = JSON.parse(source);
  } catch {
    return { ok: false, errors: [{ at: 'file', text: 'The file is not valid JSON' }] };
  }
  return validateBoard(value);
}

export function serializeBoard(board) {
  return `${JSON.stringify(board, null, 2)}\n`;
}

export function boardFileName(board) {
  const slug = board.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `kit-relay-${slug || 'board'}.json`;
}

/* ---------- lookups ---------- */

export function extraAt(board, slotId, itemId) {
  return board.extras.find((extra) => extra.slot === slotId && extra.item === itemId)?.count ?? 0;
}

/** Units available at one time: what the desk owns plus what it borrows in for that time. */
export function stockAt(board, slotId, itemId) {
  const item = board.items.find((entry) => entry.id === itemId);
  return item.count + extraAt(board, slotId, itemId);
}

export function freshId(prefix, taken) {
  const used = new Set(taken);
  let number = 1;
  while (used.has(`${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
}

/* ---------- pure edits (callers validate the result) ---------- */

export function putRequest(board, { id, event, group, slots, kit }) {
  const at = board.requests.findIndex((request) => request.id === id);
  if (at >= 0) {
    const requests = [...board.requests];
    requests[at] = { ...requests[at], event, group, slots, kit };
    return { ...board, requests };
  }
  let line = board.requests;
  // A removed ticket's number is not given out again, so an old slip cannot match a new event.
  // Only undo, or running past 999, winds the numbers back.
  let ticket = Math.max(board.nextTicket ?? 1, (line.at(-1)?.ticket ?? 0) + 1);
  if (ticket > LIMITS.ticket && !line.some((r) => r.issued)) {
    line = line.map((request, index) => ({ ...request, ticket: index + 1 }));
    ticket = line.length + 1;
  }
  const added = {
    id: freshId('r', line.map((request) => request.id)),
    ticket,
    event,
    group,
    slots,
    kit,
  };
  return { ...board, nextTicket: ticket + 1, requests: [...line, added] };
}

export function dropRequest(board, id) {
  return { ...board, requests: board.requests.filter((request) => request.id !== id) };
}

/**
 * Replaces name, times, gear and borrowed pieces together.
 * A removed time disappears from everyone's list; an event left with no time fails validation,
 * and so does removing gear that a kit still uses. A kit is never quietly made smaller.
 */
export function applySetup(board, { title, slots, items, extras }) {
  const slotIds = new Set(slots.map((slot) => slot.id));
  const itemIds = new Set(items.map((item) => item.id));
  return {
    ...board,
    title,
    slots,
    items,
    extras: extras.filter((extra) => slotIds.has(extra.slot) && itemIds.has(extra.item)),
    requests: board.requests.map((request) => ({
      ...request,
      slots: request.slots.filter((slotId) => slotIds.has(slotId)),
    })),
  };
}

/**
 * The two kinds of single change the desk can test:
 *   { type: 'borrow', slot, item, count }  more of one item at one time
 *   { type: 'open', request, slot }        one more time for one event, as its last choice
 */
export function applyChange(board, change) {
  if (change.type === 'borrow') {
    const total = extraAt(board, change.slot, change.item) + change.count;
    const others = board.extras.filter((extra) => extra.slot !== change.slot || extra.item !== change.item);
    return { ...board, extras: [...others, { slot: change.slot, item: change.item, count: total }] };
  }
  if (change.type === 'open') {
    return {
      ...board,
      requests: board.requests.map((request) => (
        request.id === change.request ? { ...request, slots: [...request.slots, change.slot] } : request
      )),
    };
  }
  throw new TypeError('Unknown change');
}
