// Markup for the two working sheets: one event, and the desk's times and gear.

import { GEAR_LABELS, gear } from './art.js';
import { html } from './html.js';
import { ART_KEYS, LIMITS } from './model.js';

/** Stands in a draft for a count that was typed but is not a number. No valid count looks like it. */
export const UNREADABLE = '?';

/**
 * Reads a number field. For text like "1e" the browser reports an empty value, the same as for a
 * field left blank, and only `badInput` tells them apart. "1e1" would be read as ten, which nobody
 * means on a lending desk, so that is not accepted either.
 */
export function readCount({ value, validity }) {
  if (validity.badInput || /e/i.test(value)) return UNREADABLE;
  return value.trim() === '' ? NaN : Number(value);
}

const shown = (count) => (Number.isNaN(count) || count === UNREADABLE ? '' : count);
export const spokenCount = (count) => (count === UNREADABLE ? 'not a number' : shown(count) || 0);
// A repaint cannot put "1e" back into a number field, so the field is marked instead.
const mark = (count) => count === UNREADABLE && html` placeholder="?" aria-invalid="true"`;

/** A problem for each count that could not be read, so that no piece leaves a kit unnoticed. */
export function unreadableCounts(kind, board, draft) {
  const isRequest = kind === 'request';
  const rows = isRequest ? board.items.map(({ id, name }) => ({ name, count: draft.counts[id] })) : draft.items;
  return rows.filter(({ count }) => count === UNREADABLE).map(({ name }) => ({
    text: `The count for ${name || 'the new gear'} is not a number. Type a whole number${isRequest ? ', or 0 to leave it out' : ''}`,
  }));
}

function sheetHead(title) {
  return html`<header class="sheet-head"><h2 id="sheet-title">${title}</h2><button type="button" class="close-button" data-act="leave-form" data-focus="leave"><span aria-hidden="true">×</span><span class="sr">Close</span></button></header>`;
}

export function problems(errors, notice) {
  const lines = [...new Set(errors.map((error) => error.text))];
  if (lines.length === 0 && !notice) return html`<div class="problems" role="alert"></div>`;
  return html`<div class="problems is-shown" role="alert" tabindex="-1" data-focus="problems">${lines.map((text) => html`<p>${text}.</p>`)}${notice && html`<p>${notice}</p>`}</div>`;
}

export function requestDraft(board, request) {
  const counts = Object.fromEntries(board.items.map((item) => [item.id, 0]));
  for (const line of request?.kit ?? []) counts[line.item] = line.count;
  return {
    id: request?.id ?? null,
    ticket: request?.ticket ?? null,
    event: request?.event ?? '',
    group: request?.group ?? '',
    slots: [...(request?.slots ?? [])],
    counts,
  };
}

/** Blank counts mean "not in the kit". Anything else, UNREADABLE too, goes on to the validator untouched. */
export function kitFromCounts(board, counts) {
  return board.items
    .map((item) => ({ item: item.id, count: counts[item.id] }))
    .filter((line) => line.count !== 0 && !Number.isNaN(line.count));
}

export function requestForm(board, draft, { errors = [], notice = '' } = {}) {
  return html`${sheetHead(draft.id ? `Ticket ${String(draft.ticket).padStart(2, '0')}` : 'Add an event')}
  ${problems(errors, notice)}
  <div class="pair">
    <label class="field"><span>Event</span><input type="text" data-field="event" data-focus="event" value="${draft.event}" maxlength="${LIMITS.event}" autocomplete="off"></label>
    <label class="field"><span>Club or group <small>no people’s names</small></span><input type="text" data-field="group" data-focus="group" value="${draft.group}" maxlength="${LIMITS.group}" autocomplete="off"></label>
  </div>
  <fieldset class="block"><legend>Times that work <small>tap in order, first choice first</small></legend>
    <div class="picks">${board.slots.map((slot) => {
    const place = draft.slots.indexOf(slot.id);
    return html`<button type="button" class="pick" data-act="pick-slot" data-slot="${slot.id}" data-focus="pick-${slot.id}" aria-pressed="${place >= 0 ? 'true' : 'false'}"><span class="pick-no" aria-hidden="true">${place >= 0 && place + 1}</span>${slot.label}${place >= 0 && html`<span class="sr">, choice ${place + 1}</span>`}</button>`;
  })}</div>
  </fieldset>
  <fieldset class="block"><legend>The whole kit <small>all of it, or it waits</small></legend>
    <ul class="stock">${board.items.map((item) => {
    const count = draft.counts[item.id];
    const now = html`, now <span data-now>${spokenCount(count)}</span>`;
    return html`<li class="stock-row${count > 0 && ' is-in'}">${gear(item.art, { patch: count > 0 })}
      <label for="count-${item.id}">${item.name} <small>desk has ${item.count}</small></label>
      <span class="stepper">
        <button type="button" data-act="count" data-item="${item.id}" data-step="-1" data-focus="less-${item.id}"><span aria-hidden="true">−</span><span class="sr">One fewer ${item.name}${now}</span></button>
        <input type="number" inputmode="numeric" min="0" max="${LIMITS.count}" step="1" id="count-${item.id}" data-field="counts.${item.id}" data-focus="count-${item.id}" value="${shown(count)}"${mark(count)}>
        <button type="button" data-act="count" data-item="${item.id}" data-step="1" data-focus="more-${item.id}"><span aria-hidden="true">+</span><span class="sr">One more ${item.name}${now}</span></button>
      </span></li>`;
  })}</ul>
  </fieldset>
  <footer class="sheet-foot">
    <button type="submit" class="main-button" data-focus="save">${draft.id ? 'Save ticket' : 'Join the line'}</button>
    ${draft.id && html`<button type="button" class="plain-button" data-act="remove-request" data-id="${draft.id}">Remove event</button>`}
  </footer>`;
}

export function setupDraft(board) {
  const { title, slots, items, extras } = structuredClone(board);
  return { title, slots, items, extras };
}

export function setupForm(draft, { errors = [], notice = '' } = {}) {
  const slotName = (id) => draft.slots.find((slot) => slot.id === id)?.label ?? '';
  const itemName = (id) => draft.items.find((item) => item.id === id)?.name ?? '';
  return html`${sheetHead('Gear and times')}
  ${problems(errors, notice)}
  <label class="field"><span>Board name</span><input type="text" data-field="title" data-focus="title" value="${draft.title}" maxlength="${LIMITS.title}" autocomplete="off"></label>
  <fieldset class="block"><legend>Times <small>in order; gear is back before the next one starts</small></legend>
    <ol class="rows">${draft.slots.map((slot, i) => html`<li class="row slot-row">
      <label class="field"><span>Name</span><input type="text" data-field="slots.${i}.label" data-focus="slot-${slot.id}" value="${slot.label}" maxlength="${LIMITS.label}" autocomplete="off"></label>
      <label class="field"><span>Pickup</span><input type="text" data-field="slots.${i}.out" data-focus="out-${slot.id}" value="${slot.out}" maxlength="${LIMITS.time}" placeholder="Fri 16:30" autocomplete="off"></label>
      <label class="field"><span>Return</span><input type="text" data-field="slots.${i}.back" data-focus="back-${slot.id}" value="${slot.back}" maxlength="${LIMITS.time}" placeholder="Sat 09:00" autocomplete="off"></label>
      <span class="row-tools">
        <button type="button" class="small-button" data-act="raise-slot" data-index="${i}" data-focus="raise-${slot.id}" aria-disabled="${i === 0 ? 'true' : 'false'}">Earlier<span class="sr">: ${slot.label}</span></button>
        <button type="button" class="small-button" data-act="drop-slot" data-index="${i}">Remove<span class="sr"> ${slot.label}</span></button>
      </span></li>`)}</ol>
    ${draft.slots.length < LIMITS.slots && html`<button type="button" class="plain-button" data-act="add-slot" data-focus="add-slot">Add a time</button>`}
  </fieldset>
  <fieldset class="block"><legend>Gear the desk owns</legend>
    <ul class="rows">${draft.items.map((item, i) => html`<li class="row item-row">${gear(item.art, { patch: true })}
      <label class="field"><span>Picture</span><select data-field="items.${i}.art" data-focus="art-${item.id}">${ART_KEYS.map((key) => html`<option value="${key}"${key === item.art && ' selected'}>${GEAR_LABELS[key]}</option>`)}</select></label>
      <label class="field"><span>Name</span><input type="text" data-field="items.${i}.name" data-focus="item-${item.id}" value="${item.name}" maxlength="${LIMITS.name}" autocomplete="off"></label>
      <label class="field count-field"><span>How many</span><input type="number" inputmode="numeric" min="0" max="${LIMITS.count}" step="1" data-field="items.${i}.count" data-focus="owned-${item.id}" value="${shown(item.count)}"${mark(item.count)}></label>
      <span class="row-tools"><button type="button" class="small-button" data-act="drop-item" data-index="${i}">Remove<span class="sr"> ${item.name}</span></button></span></li>`)}</ul>
    ${draft.items.length < LIMITS.items && html`<button type="button" class="plain-button" data-act="add-item" data-focus="add-item">Add gear</button>`}
  </fieldset>
  ${draft.extras.length > 0 && html`<fieldset class="block"><legend>Borrowed in <small>for one time only</small></legend>
    <ul class="rows">${draft.extras.map((extra, i) => html`<li class="row extra-row"><span>${extra.count} ${itemName(extra.item)}, ${slotName(extra.slot)}</span>
      <button type="button" class="small-button" data-act="drop-extra" data-index="${i}">Remove<span class="sr"> borrowed ${itemName(extra.item)}</span></button></li>`)}</ul>
  </fieldset>`}
  <footer class="sheet-foot"><button type="submit" class="main-button" data-focus="save">Save the desk</button></footer>`;
}
