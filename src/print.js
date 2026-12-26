// Paper for the counter: one lending sheet for the desk, one slip per event.

import { handoffs, shortages, usedAt } from './explain.js';
import { html } from './html.js';
import { planFor, ticketNo, times } from './view.js';

const box = html`<span class="p-box"></span>`;
const blank = html`<span class="p-blank"></span>`;
const nameOf = (board, id) => board.items.find((item) => item.id === id).name;
const tickets = (board, indexes, separator = ', ') => indexes.map((i) => ticketNo(board.requests[i])).join(separator);
const paperTitle = (board, plan, mode) => {
  if (!plan.slotOf.some((s, i) => s >= 0 && !board.requests[i].issued) && plan.booked) return 'Issued plan';
  return 'Draft · ' + planName(mode);
};
const planName = (mode) => ({ first: 'First come plan', relay: 'Relay plan', keep: 'Protected plan' })[mode];

export function lendingSheet(a, mode) {
  const { board } = a;
  const plan = planFor(a, mode);
  const total = board.requests.length;
  const due = handoffs(board, plan);
  const waiting = board.requests.map((_, i) => i).filter((i) => plan.slotOf[i] < 0);

  return html`<article class="p-sheet">
    <header class="p-head"><div><p class="p-kicker">Kit Relay lending sheet</p><h1>${board.title}</h1></div>
      <p class="p-score">${paperTitle(board, plan, mode)}<br><b>${plan.booked} of ${total} whole kits</b></p></header>
    ${board.slots.map((slot, s) => {
    const here = board.requests.map((_, i) => i).filter((i) => plan.slotOf[i] === s);
    const borrow = board.extras.filter((extra) => extra.slot === slot.id);
    const inbound = due.filter((entry) => entry.to === s);
    return html`<section class="p-slot">
      <h2>${slot.label}</h2><p class="p-when">Pickup ${slot.out || blank} &nbsp; Return ${slot.back || blank}</p>
      ${borrow.length > 0 && html`<p class="p-alert"><b>Borrow in first:</b> ${borrow.map((extra) => times(extra.count, nameOf(board, extra.item))).join(', ')}</p>`}
      ${inbound.map((entry) => html`<p class="p-alert"><b>Check it is back:</b> ${times(entry.count, nameOf(board, entry.item))} from ${tickets(board, entry.givers)}, needed by ${tickets(board, entry.takers)}</p>`)}
      ${here.length === 0 ? html`<p>No events.</p>` : html`<table>
        <thead><tr><th scope="col">No.</th><th scope="col">Event</th><th scope="col">Whole kit</th><th scope="col">Out</th><th scope="col">Back</th></tr></thead>
        <tbody>${here.map((i) => {
    const request = board.requests[i];
    return html`<tr><td class="p-no">${ticketNo(request)}${request.issued && html`<small>Issued</small>`}</td><td><b>${request.event}</b>${request.group && html`<br>${request.group}`}</td>
          <td>${request.kit.map((line) => html`<span class="p-piece">${box} ${times(line.count, nameOf(board, line.item))}</span>`)}</td>
          <td class="p-tick">${box}</td><td class="p-tick">${box}</td></tr>`;
  })}</tbody></table>`}
    </section>`;
  })}
    ${waiting.length > 0 && html`<section class="p-slot"><h2>Waiting, no kit</h2><ul>${waiting.map((i) => {
    const request = board.requests[i];
    const short = shortages(board, plan, i, { earlierOnly: mode === 'first' });
    return html`<li><b>${ticketNo(request)} ${request.event}</b>: ${short.map(({ slot, lines }) => (
      `${board.slots.find((entry) => entry.id === slot).label} is short of ${lines.map((line) => times(line.short, nameOf(board, line.item))).join(' and ')}`
    )).join('; ')}</li>`;
  })}</ul></section>`}
  </article>`;
}

/* A handoff can be shared by several events, but a slip speaks for one kit only. */

const ownCount = (board, index, itemId) => board.requests[index].kit.find((line) => line.item === itemId).count;

function inboundText(board, index, entry) {
  const count = Math.min(entry.count, ownCount(board, index, entry.item));
  const givers = tickets(board, entry.givers, count < entry.givers.length ? ' or ' : ', ');
  const shared = entry.takers.length > 1 && ` ${tickets(board, entry.takers)} share this handoff: ${entry.count} must be back in all.`;
  return html`<p class="p-alert"><b>Desk:</b> check ${times(count, nameOf(board, entry.item))} is back from ${givers} before handing over.${shared}</p>`;
}

function outboundText(board, plan, index, entry) {
  const own = ownCount(board, index, entry.item);
  const count = Math.min(entry.count, own);
  // When the others' pieces could cover part of the handoff, this kit is not certain to be the one used.
  const others = usedAt(board, plan, entry.from, entry.item) - own;
  const isCertain = entry.count - others >= count;
  const takers = tickets(board, entry.takers, count < entry.takers.length ? ' or ' : ', ');
  return html`<p class="p-alert"><b>Please be on time:</b> ${times(count, nameOf(board, entry.item))} ${isCertain ? 'goes straight on to' : 'may be needed straight away by'} ${takers}.</p>`;
}

function slip(a, mode, index) {
  const { board } = a;
  const plan = planFor(a, mode);
  const request = board.requests[index];
  const s = plan.slotOf[index];
  const slot = board.slots[s];
  const links = handoffs(board, plan);
  const inbound = links.filter((entry) => entry.to === s && entry.takers.includes(index));
  const outbound = links.filter((entry) => entry.from === s && entry.givers.includes(index));

  return html`<article class="p-slip">
    <header class="p-head"><div><p class="p-kicker"><b>${request.issued ? 'Issued' : 'Draft · ' + planName(mode)}</b> · ${board.title}</p><h1>${request.event}</h1>${request.group && html`<p>${request.group}</p>`}</div>
      <div class="p-ticket">#${ticketNo(request)}</div></header>
    <dl class="p-times"><div><dt>Pick up</dt><dd>${slot.out || blank}</dd></div><div><dt>Bring back</dt><dd>${slot.back || blank}</dd></div><div><dt>For</dt><dd>${slot.label}</dd></div></dl>
    <table><thead><tr><th scope="col">Piece</th><th scope="col">Qty</th><th scope="col">Out</th><th scope="col">Back</th><th scope="col">Condition</th></tr></thead>
      <tbody>${request.kit.map((line) => html`<tr><td><b>${nameOf(board, line.item)}</b></td><td>${line.count}</td><td class="p-tick">${box}</td><td class="p-tick">${box}</td><td class="p-notes"></td></tr>`)}</tbody></table>
    ${inbound.map((entry) => inboundText(board, index, entry))}
    ${outbound.map((entry) => outboundText(board, plan, index, entry))}
    <p class="p-rule">Hand over only when every Out box is ticked. Desk initials: out ${blank} back ${blank}</p>
    <footer class="p-stub"><b>${ticketNo(request)} ${request.event}</b> (${request.issued ? 'Issued' : 'Draft · ' + planName(mode)}) Pick up ${slot.out || blank} Bring back ${slot.back || blank}<br>${request.kit.map((line) => times(line.count, nameOf(board, line.item))).join(', ')}</footer>
  </article>`;
}

/** Slips for some events (one id or a list) or for every event that has a kit, in pickup order. */
export function slips(a, mode, only = null) {
  const plan = planFor(a, mode);
  const wanted = only === null ? null : [only].flat();
  const order = a.board.requests.map((_, i) => i)
    .filter((i) => plan.slotOf[i] >= 0 && (wanted === null || wanted.includes(a.board.requests[i].id)))
    .sort((i, j) => plan.slotOf[i] - plan.slotOf[j] || i - j);
  if (order.length === 0) return html`<p>No event has a kit to print.</p>`;
  return html`${order.map((i) => slip(a, mode, i))}`;
}
