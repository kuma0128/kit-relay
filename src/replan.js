// What an edit did to the relay plan, and which slips it put out of date.
// The app cannot know whether anything was printed, or under which plan. Every line here is
// therefore about "any slip", and a slip that differs "may be" out of date: after an undo, one
// from an older plan can be right again.

import { html, joined } from './html.js';
import { slips } from './print.js';
import { chipFor, ticketNo } from './view.js';

// An id can be used again after its event is removed. Together with the ticket number it cannot be confused.
const keyOf = (request) => `${request.id}/${request.ticket}`;

/**
 * Tickets whose time or kit differs between two relay plans, in line order.
 * `was` and `now` are times, or null for waiting. New events are left out: they had no plan before.
 */
export function whatChanged(before, after) {
  const tickets = new Map();
  for (const [when, a] of [['was', before], ['now', after]]) {
    a.board.requests.forEach((request, i) => {
      const slot = a.board.slots[a.relay.slotOf[i]] ?? null;
      tickets.set(keyOf(request), { ...tickets.get(keyOf(request)), request, [when]: slot });
    });
  }
  const kindOf = ({ was, now }) => {
    if (was === undefined) return null;
    if (now === undefined) return was && 'left';
    if (was && now) return was.id === now.id ? null : 'moved';
    if (was) return 'lost';
    return now && 'gained';
  };
  return [...tickets.values()]
    .map((entry) => ({ kind: kindOf(entry), ...entry }))
    .filter((entry) => entry.kind)
    .sort((one, other) => one.request.ticket - other.request.ticket);
}

/**
 * Every slip of a relay plan as it would print, by ticket. Comparing the paper itself also catches
 * a changed kit, pickup text or handoff at an unchanged time. The board's name is left out, because
 * renaming the board is no reason to print everything again.
 */
export function slipTexts(a) {
  const unnamed = { ...a, board: { ...a.board, title: '' } };
  return new Map(a.board.requests
    .filter((_, i) => a.relay.slotOf[i] >= 0)
    .map((request) => [keyOf(request), {
      id: request.id, no: ticketNo(request), text: String(slips(unnamed, 'relay', request.id)),
    }]));
}

/** Tickets with a slip in any earlier plan that differs from the slip they have now, or from having none. */
export function staleSlips(earlier, current) {
  const replace = new Map();
  const takeBack = new Map();
  for (const plan of earlier) {
    for (const [key, { id, no, text }] of plan) {
      const now = current.get(key);
      if (now?.text !== text) (now ? replace : takeBack).set(key, { id, no });
    }
  }
  const inOrder = (tickets) => [...tickets.values()].sort((one, other) => Number(one.no) - Number(other.no));
  return { replace: inOrder(replace), takeBack: inOrder(takeBack) };
}

const chipList = (tickets) => joined(tickets.map(({ no }) => chipFor(no)), ' ');

/** One sentence for the toast and for screen readers, which may be far from the note itself. */
export function staleNotice({ replace, takeBack }) {
  const all = [...replace, ...takeBack].map(({ no }) => no);
  return all.length > 0 ? ` Any earlier relay slip for ${all.join(', ')} may be out of date.` : '';
}

function changeText({ kind, was, now }) {
  if (kind === 'moved') return html`${was.label}, now <b>${now.label}</b>`;
  if (kind === 'gained') return html`waited, now <b>${now.label}</b>`;
  if (kind === 'lost') return html`had ${was.label}, now <b>waits without a kit</b>`;
  return html`had ${was.label}, now <b>off the board</b>`;
}

/** The strip above the counter. Empty when the edit changed no time, kit or slip. */
export function replanNote(changes, { replace, takeBack }) {
  if (changes.length + replace.length + takeBack.length === 0) return html``;
  return html`<section class="replan" aria-labelledby="replan-title">
    <div class="replan-words">
      <h3 id="replan-title">What just changed</h3>
      <p class="replan-against">Against the relay plan before this edit, not against first come.</p>
      ${changes.length > 0
    ? html`<ul class="replan-list">${changes.map((entry) => html`<li>${chipFor(ticketNo(entry.request))} ${entry.request.event}: ${changeText(entry)}</li>`)}</ul>`
    : html`<p class="replan-slips">No ticket changed time, got a kit or lost one.</p>`}
      ${replace.length > 0 && html`<p class="replan-slips"><b>Replacement slips:</b> ${chipList(replace)} Any slip from an earlier relay plan may be out of date. The time, the kit or a handoff on it differs.</p>`}
      ${takeBack.length > 0 && html`<p class="replan-slips"><b>No slip now:</b> ${chipList(takeBack)} No kit in this plan, so take back any earlier slip.</p>`}
    </div>
    <div class="replan-tools">
      ${replace.length > 0 && html`<button type="button" class="plain-button" data-act="print-changed" data-focus="print-changed">Print ${replace.length === 1 ? 'this slip' : `these ${replace.length} slips`}</button>`}
      <button type="button" class="plain-button" data-act="replan-clear" data-focus="replan-clear">Clear this note</button>
    </div>
  </section>`;
}
