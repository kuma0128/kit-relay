// Turns an analysed board into markup. No DOM access, so tests can read the output.

import { emptyRail, gear, stamped } from './art.js';
import { isExample, isIssuedTradeOff } from './example.js';
import {
  diffPlans, explainStay, explainWaiting, findRescues, handoffCount, handoffs, restartCost, shortages, usedAt, whatIfNotBack,
} from './explain.js';
import { html, joined } from './html.js';
import { queueTest } from './solver.js';
import { LIMITS, extraAt, stockAt } from './model.js';

export const ticketNo = (request) => String(request.ticket).padStart(2, '0');
export const times = (count, name) => (count > 1 ? `${name} ×${count}` : name);
export const planFor = (a, mode) => (mode === 'keep' ? a.protectedPlan : mode === 'first' ? a.first : a.relay);

const one = (count, single, plural) => (count === 1 ? single : plural);
const itemOf = (board, id) => board.items.find((item) => item.id === id);
const labelOf = (board, id) => board.slots.find((slot) => slot.id === id).label;
export const chipFor = (no) => html`<span class="chip"><span class="sr">ticket </span>${no}</span>`;
const chip = (request) => chipFor(ticketNo(request));
const chips = (board, indexes) => joined(indexes.map((i) => chip(board.requests[i])), ' ');

export function ordinal(number) {
  return ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][number - 1] ?? `${number}th`;
}

/** The headline and its small print, shared by the page and the screen reader status. */
export function summary(a, mode) {
  const total = a.board.requests.length;
  const plan = planFor(a, mode);
  const waiting = total - plan.booked;
  if (total === 0) return { score: '0', line: 'The desk is open.', notes: ['Add the first event.'], spoken: 'The desk is open. No events yet.' };

  const notes = [];
  const fixed = a.board.requests.filter((r) => r.issued).length;
  if (fixed) notes.push(`${fixed} issued. Kits and times reserved.`);
  if (mode === 'first') {
    notes.push(waiting === 0 ? 'Nobody goes empty-handed.' : `${waiting} ${one(waiting, 'goes', 'go')} empty-handed.`);
  } else {
    const { moves, gains, loses } = diffPlans(a.first, a.relay);
    if (!fixed && moves.length + gains.length + loses.length === 0) notes.push('First come already found this plan.');
    if (moves.length > 0) notes.push(`${moves.length} ${one(moves.length, 'changes', 'change')} time compared with first come.`);
    if (loses.length > 0) {
      const tickets = loses.map((i) => ticketNo(a.board.requests[i])).join(', ');
      notes.push(`${tickets} ${one(loses.length, 'gives', 'give')} up the kit first come gave ${one(loses.length, 'it', 'them')}.`);
    } else if (moves.length + gains.length > 0) {
      notes.push('Everyone who had a kit keeps one.');
    }
    if (waiting > 0) notes.push(`${waiting} still ${one(waiting, 'waits', 'wait')}.`);
  }
  const due = handoffCount(a.board, plan);
  if (due > 0) notes.push(`${due} ${one(due, 'piece', 'pieces')} must be back on time for the next pickup.`);
  const line = `${one(total, 'event leaves', 'events leave')} with the whole kit.`;
  return {
    score: `${plan.booked}/${total}`,
    line,
    notes,
    spoken: `${plan.booked} of ${total} ${line} ${notes.join(' ')}`,
  };
}

/* ---------- pieces of a ticket ---------- */

function kitPieces(board, request, missing = new Set()) {
  return html`<ul class="kit">${request.kit.map(({ item: id, count }) => {
    const item = itemOf(board, id);
    const gone = missing.has(id);
    return html`<li class="piece${gone && ' is-missing'}">${gear(item.art, { patch: !gone })}<span>${times(count, item.name)}${gone && html`<span class="sr"> (missing)</span>`}</span></li>`;
  })}</ul>`;
}

function ticketHead(request, stampText) {
  return html`
    <div class="tag-top">${stamped(ticketNo(request), 'tag-no')}${stampText && html`<span class="stamp">${stampText}</span>`}</div>
    <h4 class="tag-name"><button type="button" class="tag-open" data-act="edit" data-id="${request.id}" data-focus="tag-${request.id}"><span class="sr">${request.issued ? 'Review issued' : 'Edit'} ticket ${request.ticket}: </span>${request.event}</button></h4>
    ${request.group && html`<p class="tag-group">${request.group}</p>`}`;
}

/** Rule 4 in words: names the ticket that settled it, and what the other plan does to it. */
function lineOrder(board, { plan, decider }) {
  const s = plan.slotOf[decider];
  return html`Moves and steps tie too, so line order decides: ${chip(board.requests[decider])} is compared first and would ${s < 0 ? 'wait' : `drop to ${board.slots[s].label}`}.`;
}

function stayText(a, index, slotIndex) {
  const { board } = a;
  const stay = explainStay(a, index, slotIndex);
  const score = `${stay.booked}/${board.requests.length}`;
  const { gains, loses } = stay;
  if (stay.rule === 'kits') return html`If it stayed: <b>${score}</b>, without ${chips(board, loses)}${gains.length > 0 && html` but with ${chips(board, gains)}`}.`;
  // The same number of kits go out, so everyone who gets in takes the place of someone else.
  const swap = loses.length > 0 && html`, with ${chips(board, gains)} instead of ${chips(board, loses)}`;
  if (stay.rule === 'moves') return html`If it stayed: still ${score}${swap}, but more events leave their first choice.`;
  if (stay.rule === 'steps') return html`If it stayed: still ${score}${swap}, but further from first choices.`;
  return html`If it stayed: still ${score}${swap}. ${lineOrder(board, stay)}`;
}

function bookedTag(a, mode, index) {
  const { board } = a;
  const request = board.requests[index];
  const s = planFor(a, mode).slotOf[index];
  const before = a.first.slotOf[index];
  const moved = mode === 'relay' && before >= 0 && before !== s;
  const found = mode === 'relay' && before < 0;
  const place = request.slots.indexOf(board.slots[s].id);
  const others = request.slots.filter((slotId) => slotId !== board.slots[s].id);

  let note;
  if (request.issued) note = html`<b>Reserved.</b> Select the name to release.`;
  else if (moved) note = html`First come gave it ${board.slots[before].label}. ${stayText(a, index, before)}`;
  else if (others.length === 0) note = html`<b>Only works ${board.slots[s].label}.</b>`;
  else note = html`Also works ${others.map((slotId) => labelOf(board, slotId)).join(', ')}.`;

  return html`<li class="tag${moved && ' is-moved'}${found && ' is-found'}" data-tag="${request.id}"><div class="tag-face">
    ${ticketHead(request, (request.issued && 'Issued') || (moved && 'Moved') || (found && 'Whole kit'))}
    ${kitPieces(board, request)}
    <p class="tag-note">${place > 0 && !moved && html`${ordinal(place + 1)} choice. `}${note}</p>
    <button type="button" class="slip-button" data-act="print-one" data-id="${request.id}" data-focus="slip-${request.id}">Print slip<span class="sr"> for ${request.event}</span></button>
  </div></li>`;
}

/* ---------- why an event waits, and what would change it ---------- */

function reasons(board, short) {
  return html`<ul class="why">${short.map(({ slot, lines }) => html`<li>${short.length > 1 && html`<b>${labelOf(board, slot)}</b> `}${joined(lines.map((line) => {
    const { name } = itemOf(board, line.item);
    if (line.holders.length === 0) return html`${name}: needs ${line.need}, desk has ${line.have}`;
    return html`${name}: ${line.need > 1 && html`needs ${line.need}, `}${line.left} left, out with ${chips(board, line.holders)}`;
  }), html`<br>`)}</li>`)}</ul>`;
}

function verdict(a, index) {
  const why = explainWaiting(a, index);
  const total = a.board.requests.length;
  if (!why.possible && a.board.requests.some((r) => r.issued)) return html`<p class="verdict">No plan can fill this kit with the current stock and issued tickets.</p>`;
  if (!why.possible) return html`<p class="verdict">Even an empty desk cannot fill this kit at a time it can use.</p>`;
  const also = why.alsoGains.length > 0 && html` (${chips(a.board, why.alsoGains)} would get in too)`;
  // lineOrder already says where the deciding ticket would go.
  const moves = why.moves.filter((i) => i !== why.decider);
  const moved = moves.length > 0 && html`, and ${joined(moves.map((i) => html`${chip(a.board.requests[i])} goes ${a.board.slots[why.plan.slotOf[i]].label}`))}`;
  const swap = html`${chips(a.board, why.loses)} ${one(why.loses.length, 'waits', 'wait')} instead${also}${moved}`;
  if (why.rule === 'kits') return html`<p class="verdict">Put it in and the best score drops to <b>${why.booked}/${total}</b>: ${swap}.</p>`;
  let tie = 'This plan keeps more events on their first choice.';
  if (why.rule === 'steps') tie = 'This plan stays closer to first choices.';
  if (why.rule === 'line') tie = lineOrder(a.board, why);
  return html`<p class="verdict">Put it in and ${swap}. Same score, ${why.booked}/${total}. ${tie}</p>`;
}

function rescueQuestion(a, index, change) {
  const when = labelOf(a.board, change.slot);
  if (change.type === 'borrow') return { ask: `Borrow ${change.count} more ${itemOf(a.board, change.item).name} for ${when}?`, yes: 'Yes, add it' };
  const request = a.board.requests.find((entry) => entry.id === change.request);
  const own = request === a.board.requests[index];
  return { ask: own ? `Could it also go ${when}?` : `Could ${ticketNo(request)} ${request.event} also go ${when}?`, yes: 'Yes, open it' };
}

/** A fix that moves nobody can still make the week tighter, so the handoffs are always named. */
function handoffCost({ before, after }) {
  const more = after - before;
  if (more === 0) return `handoffs stay at ${after}`;
  const size = Math.abs(more);
  return `${size} ${more > 0 ? 'more' : 'fewer'} ${one(size, 'handoff', 'handoffs')} (${before} to ${after})`;
}

function rescueCost(a, rescue) {
  const { board } = a;
  const parts = [
    ...rescue.moves.map((i) => `${ticketNo(board.requests[i])} moves to ${board.slots[rescue.plan.slotOf[i]].label}`),
    ...rescue.alsoGains.map((i) => `${ticketNo(board.requests[i])} gets in too`),
    ...rescue.loses.map((i) => `${ticketNo(board.requests[i])} would wait`),
  ];
  return [...(parts.length > 0 ? parts : ['nobody else moves']), handoffCost(rescue.due)].join(', ');
}

/** A tested change as the start of a sentence, for changes that are described but not offered. */
function changeName(a, index, change) {
  const when = labelOf(a.board, change.slot);
  if (change.type === 'borrow') return html`Borrowing ${change.count} more ${itemOf(a.board, change.item).name} for ${when}`;
  const request = a.board.requests.find((entry) => entry.id === change.request);
  return html`Letting ${request === a.board.requests[index] ? 'it' : chip(request)} also go ${when}`;
}

function noRescue(a, index, { tested, ahead, swap }) {
  const { board } = a;
  const waits = (indexes) => html`${chips(board, indexes)} ${one(indexes.length, 'waits', 'wait')}`;
  return html`<p class="rescue-none">Tested ${tested} single ${one(tested, 'change', 'changes')}: more of one piece, or one more open time. ${swap
    ? html`None gets this kit out without costing another event its kit. ${changeName(a, index, swap.change)} would seat it, but then ${waits(swap.loses)}, so the score stays ${swap.plan.booked}/${board.requests.length}.`
    : 'None gets this kit out.'}${ahead && html` ${changeName(a, index, ahead.change)} would help ${chips(board, ahead.gains)} first${ahead.loses.length > 0 && html`, while ${waits(ahead.loses)}`}. Fix that, then look here again.`}</p>`;
}

function rescueList(a, index) {
  const found = findRescues(a, index);
  const { tested, rescues } = found;
  const { id } = a.board.requests[index];
  const total = a.board.requests.length;
  if (rescues.length === 0) return noRescue(a, index, found);
  return html`<ul class="rescues">${rescues.map((rescue, place) => {
    const { ask, yes } = rescueQuestion(a, index, rescue.change);
    const label = `rescue-${id}-${place}`;
    return html`<li class="rescue">
      <p id="${label}"><b>${ask}</b><span class="rescue-cost"><b>${rescue.plan.booked}/${total}</b>, ${rescueCost(a, rescue)}</span></p>
      <button type="button" class="rescue-button" data-act="rescue" data-change="${JSON.stringify(rescue.change)}" data-focus="${label}" aria-describedby="${label}">${yes}</button>
    </li>`;
  })}</ul>
  <p class="rescue-foot">The gentlest of each kind, from ${tested} single changes solved on the full board. A handoff is a piece that must be back on time for the next pickup.</p>`;
}

function waitingTag(a, mode, index) {
  const { board } = a;
  const request = board.requests[index];
  const short = shortages(board, planFor(a, mode), index, { earlierOnly: mode === 'first' });
  const nearest = short.reduce((best, entry) => (entry.lines.length < best.lines.length ? entry : best));
  const only = request.slots.length === 1;
  return html`<li class="tag is-waiting" data-tag="${request.id}"><div class="tag-face">
    ${ticketHead(request, mode === 'first' && 'No kit')}
    ${kitPieces(board, request, new Set(nearest.lines.map((line) => line.item)))}
    <p class="tag-note">${only && html`<b>Only works ${labelOf(board, request.slots[0])}.</b>`}</p>
    ${reasons(board, short)}
    ${mode === 'relay' && html`<div class="ways">${verdict(a, index)}${rescueList(a, index)}</div>`}
  </div></li>`;
}

/* ---------- a piece that is not back ---------- */

/** Why the new plan leaves this event out. Worked out inside the times that are left. */
function lossReason(rest, forced) {
  if (!forced.possible) return 'No plan for the times left can serve it.';
  if (forced.rule === 'kits') return 'Any plan that serves it hands out fewer kits.';
  if (forced.rule === 'moves') return 'It could go out instead of another kit, but more events would be off their first choice.';
  if (forced.rule === 'steps') return 'It could go out instead of another kit, but events would be further from their first choices.';
  return html`It could go out instead of another kit. ${lineOrder(rest, forced)}`;
}

/** "It's not back": one late piece, who it hits, and what keeps the plan. A question, never an edit. */
export function notBackCard(a, handoff) {
  const { board, relay } = a;
  const late = whatIfNotBack(a, handoff);
  const { plan, needed, left } = late;
  const { name } = itemOf(board, handoff.item);
  const total = board.requests.length;
  const next = board.slots[handoff.to];
  const after = board.slots[handoff.to + 1];
  const who = (i) => html`${chip(board.requests[i])} <b>${board.requests[i].event}</b>`;
  const when = (slotOf, i) => board.slots[slotOf[i]].label;

  if (late.atRisk) {
    return html`<p class="queue-scope">Issued tickets at risk</p>
      <p class="queue-lead">One late ${name} leaves too few for ${chips(board, late.atRisk)} at ${next.label}.</p>
      <p>There would be ${left} left. The full plan needs ${needed}.</p>
      <h3>Keep the promises</h3><p>Borrow one ${name} for ${next.label} to cover the missing piece.
      Otherwise, contact ${joined(late.atRisk.map(who), ' and ')} before releasing a ticket.</p>
      <p class="late-rules">This is a test. No issued ticket was released.</p>`;
  }
  const isCovered = left >= needed;
  const hits = !isCovered && html`<h3>Who is hit</h3>
    <ul class="late-list">
      ${late.why.map(({ index, short, forced }) => html`<li>${who(index)} loses its ${when(relay.slotOf, index)} kit. ${lossReason(late.rest, forced)}${reasons(board, short)}</li>`)}
      ${late.moves.map((i) => html`<li>${who(i)} goes ${when(plan.slotOf, i)} instead of ${when(relay.slotOf, i)}.</li>`)}
      ${late.gains.map((i) => html`<li>${who(i)} was waiting and gets a kit, ${when(plan.slotOf, i)}.</li>`)}
    </ul>
    ${late.isRestored && html`<h3>What keeps the plan</h3>
    <p>Borrow ${late.standIn.count} more ${name} for ${next.label}${next.out && ` (pickup ${next.out})`}. Every ticket then goes out as planned.</p>`}`;

  return html`<p>One ${name} from ${joined(handoff.givers.map((i) => chip(board.requests[i])), ' or ')} misses ${next.label}${after && ` and is back for ${after.label}`}.</p>
    <div class="late-score" aria-hidden="true">${stamped(`${relay.booked}/${total}`)}<span class="late-turn"></span>${stamped(`${plan.booked}/${total}`)}</div>
    <p><b>${plan.booked} of ${total}</b> ${one(total, 'event leaves', 'events leave')} with the whole kit, ${plan.booked === relay.booked ? 'the same number as planned' : `not ${relay.booked}`}.</p>
    ${isCovered && html`<h3>Nobody is hit</h3><p>${name}: ${next.label} needs ${needed} and the desk still has ${left}.</p>`}
    ${hits}
    <p class="late-rules">This tests one late ${name}${handoff.count > 1 && `, while the plan counts on ${handoff.count} coming back`}. What went out before ${next.label} stays as it was. The times still to come are solved again by the same four rules. Nothing here changes or saves the board.</p>`;
}

/** A printable alternative when maximizing the count would displace earlier bookings. */
export function keepCard(a) {
  const { board, first, relay, protectedPlan: keep } = a;
  const { loses } = diffPlans(first, relay);
  const gap = relay.booked - keep.booked;
  const moves = diffPlans(first, keep).moves.length;
  const due = handoffCount(board, keep);
  const label = (plan, i) => board.slots[plan.slotOf[i]]?.label ?? 'Waits';
  return html`<p class="queue-scope">Alternative for this board</p>
    <p class="queue-lead">The relay would put ${chips(board, loses)} back in line. Keep every first-come ticket and
      ${gap === 0 ? 'serve just as many events.' : `serve ${gap} fewer.`}</p>
    <div class="queue-stats">
      <div>First come<b>${first.booked}</b></div><div>Relay<b>${relay.booked}</b></div><div>Protected<b>${keep.booked}</b></div>
    </div>
    <table class="keep-list"><thead><tr>
      <th scope="col">Event</th><th scope="col">First come</th><th scope="col">Relay</th><th scope="col">Protected</th>
    </tr></thead><tbody>${board.requests.map((r, i) => html`<tr>
      <th scope="row">${chip(r)} ${r.event}</th>
      <td>${label(first, i)}</td><td>${label(relay, i)}</td>
      <td>${keep.slotOf[i] !== relay.slotOf[i] ? html`<b>${label(keep, i)}</b>` : label(keep, i)}</td>
    </tr>`)}</tbody></table>
    <h3>Before you hand out the slips</h3>
    <p>${moves === 0 ? 'All first-come times stay the same.' : `Confirm a different time with ${moves} ${one(moves, 'event', 'events')}.`}
      ${due === 0 ? 'No immediate handoffs.' : `${due} ${one(due, 'piece needs', 'pieces need')} to be back for the very next pickup.`}</p>
    <p class="late-rules">A different queue may protect different clubs. Issue this plan to reserve the protected column, including times. Future requests can use only what remains.</p>`;
}

/** The confirmation is deliberately specific about the people and times affected. */
export function bookingCard(a, mode, release) {
  const plan = planFor(a, mode);
  const list = a.board.requests.flatMap((r, i) => {
    if (release ? r.id !== release : r.issued || plan.slotOf[i] < 0) return [];
    const slot = a.board.slots[plan.slotOf[i]];
    return html`<li>${chip(r)} <b>${r.event}</b> · ${slot.label}${slot.out && ' (' + slot.out + ')'}</li>`;
  });
  return html`<ul class="late-list">${list}</ul>
    ${release ? html`<p>This ticket will go back into the line and may lose its kit or move. Collect the old slip first.</p>`
    : html`<p>Confirm times with these clubs. Issuing reserves their whole kits at these times until you release or undo.</p>
    <p class="late-rules">Use Print after issuing. Replace older slips. Keep a file copy before switching boards.</p>`}`;
}

/** Replay first come on this same board, changing only the queue. */
export function queueCard(a) {
  const { board, first, relay } = a;
  const { count, bins, misses, exact } = queueTest(board);
  const n = board.requests.length;
  const pretty = (value) => value.toLocaleString('en-US');
  const lost = count - bins[relay.booked];
  const sum = bins.reduce((total, ways, served) => total + ways * served, 0);
  const avg = (sum / count).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const scope = exact ? 'All arrival orders' : 'Sampled queues';
  const text = lost > 0
    ? html`First come serves fewer than <b>${relay.booked}</b> in <b>${pretty(lost)} of ${pretty(count)}</b> ${exact ? 'orders' : 'trials'}.`
    : html`First come matches the relay count in all <b>${pretty(count)}</b> ${exact ? 'orders' : 'trials'}.`;

  return html`<p class="queue-scope">${scope} · ${n} events</p>
    <p class="queue-lead">${text}</p>
    <div class="queue-stats">
      <div>Your line<b>${first.booked}</b></div><div>Average<b>${avg}</b></div><div>Relay<b>${relay.booked}</b></div>
    </div>
    <h3>Whole kits under first come</h3>
    <div class="queue-bars">${bins.map((ways, score) => ways > 0 && html`<div>
      <span>${score} ${one(score, 'kit', 'kits')}</span>
      <svg aria-hidden="true" focusable="false"><rect height="100%" width="${100 * ways / count}%" ${score === relay.booked ? html`class="queue-match"` : ''}/></svg>
      <b>${pretty(ways)} ${exact ? one(ways, 'order', 'orders') : one(ways, 'trial', 'trials')}</b>
    </div>`)}</div>
    <h3>Who goes home without a kit?</h3>
    <table class="queue-list"><thead><tr><th scope="col">Event</th>
      <th scope="col">First come</th><th scope="col">This relay</th></tr></thead>
      <tbody>${board.requests.map((r, i) => html`<tr><th scope="row">${chip(r)} ${r.event}</th>
        <td>${misses[i] === 0 ? 'Never' : pretty(misses[i]) + ' of ' + pretty(count)}</td>
        <td>${relay.slotOf[i] < 0 ? 'Waits' : 'Has kit'}</td></tr>`)}</tbody>
    </table>
    <p class="late-rules">Same gear, same requests, different arrivals. ${exact
      ? 'Each possible order counts once.'
      : 'We rotate 1,024 repeatable shuffles so every ticket gets equal turns in every position. Orders can repeat.'}
      The average is over these queues. Real arrivals may differ. The relay always reaches the same maximum count.
      Its last tie-break uses the line, so who gets a kit can change. The protected count can also change with the line.
      ${board.requests.some((r) => r.issued) && 'Issued kits stay reserved in every trial.'} This test leaves your board alone.</p>`;
}

/* ---------- the counter ---------- */

/** First come is not a solved plan, so only the relay can be solved again around a late piece. */
function straightOn(board, mode, s, due) {
  const next = board.slots[s + 1].label;
  const pieces = due.map((entry) => ({ ...entry, name: itemOf(board, entry.item).name }));
  if (mode === 'first') return html`<p class="due"><b>Straight on to ${next}:</b> ${pieces.map(({ count, name }) => times(count, name)).join(', ')}</p>`;
  return html`<div class="due"><p><b>Straight on to ${next}:</b></p>
    <ul class="due-list">${pieces.map(({ item, count, name }) => html`<li><span>${times(count, name)}</span> <button type="button" class="late-check" data-act="not-back" data-item="${item}" data-from="${s}" data-focus="not-back-${s}-${item}" aria-haspopup="dialog">It’s not back<span class="sr">: what if one ${name} misses ${next}?</span></button></li>`)}</ul></div>`;
}

function shelf(a, mode, s) {
  const { board } = a;
  const plan = planFor(a, mode);
  const slot = board.slots[s];
  const due = handoffs(board, plan).filter((entry) => entry.from === s);
  return html`<div class="shelf">
    <p class="shelf-title" id="shelf-${slot.id}">Left on the shelf</p>
    <ul class="pegs" aria-labelledby="shelf-${slot.id} bay-${slot.id}">${board.items.map((item) => {
    const have = stockAt(board, slot.id, item.id);
    const left = have - usedAt(board, plan, s, item.id);
    const borrowed = extraAt(board, slot.id, item.id);
    return html`<li class="peg${left === 0 && ' is-out'}">${gear(item.art)}<span class="peg-name">${item.name}</span><span class="peg-left"><span aria-hidden="true">${left}/${have}</span><span class="sr">: ${left} of ${have} left</span></span>${borrowed > 0 && html`<span class="peg-extra">+${borrowed} borrowed</span>`}</li>`;
  })}</ul>
    ${due.length > 0 && straightOn(board, mode, s, due)}
  </div>`;
}

export function slotTimes(slot) {
  return [slot.out && `Out ${slot.out}`, slot.back && `Back ${slot.back}`].filter(Boolean).join(' · ');
}

function bay(a, mode, s) {
  const slot = a.board.slots[s];
  const plan = planFor(a, mode);
  const here = a.board.requests.map((_, i) => i).filter((i) => plan.slotOf[i] === s);
  return html`<section class="bay" aria-labelledby="bay-${slot.id}">
    <header class="bay-head"><h3 class="tape" id="bay-${slot.id}">${slot.label}</h3><p class="bay-times">${slotTimes(slot)}</p></header>
    ${here.length > 0 ? html`<ul class="tags">${here.map((i) => bookedTag(a, mode, i))}</ul>` : html`<p class="bay-empty">No events</p>`}
    ${shelf(a, mode, s)}
  </section>`;
}

function promises(board) {
  if (!board.requests.some((r) => r.issued)) return '';
  const { affected, fresh } = restartCost(board);
  if (!affected.length) return '';
  return html`<div class="promise">
    <b>If we started over</b>
    <p>Protecting a fresh queue would serve ${fresh}.</p>
    ${affected.map(({ request, from, to }) => html`<p>${chip(request)} ${request.event}
    ${to ? 'would move from ' + labelOf(board, from) + ' to ' + labelOf(board, to) : 'would lose its kit'}.</p>`)}
    <b>Issued tickets stay put.</b>
  </div>`;
}

function line(a, mode) {
  const { board } = a;
  const plan = planFor(a, mode);
  const waiting = board.requests.map((_, i) => i).filter((i) => plan.slotOf[i] < 0);
  const full = board.requests.length >= LIMITS.requests;
  let title = 'Nobody waiting';
  if (waiting.length > 0) title = mode === 'first' ? 'Empty-handed' : 'Still waiting';
  else if (board.requests.length === 0) title = 'No events yet';
  return html`<section class="line${waiting.length > 0 && ' has-waiting'}" aria-labelledby="line-title">
    <h3 class="line-title" id="line-title">${title}</h3>
    ${isIssuedTradeOff(board) ? html`<div class="line-actions"><button type="button" class="late-button" data-act="walk-in" data-focus="walk-in">A sixth club asks for Thursday</button></div>` : promises(board)}
    ${waiting.length > 0 ? html`<ul class="tags">${waiting.map((i) => waitingTag(a, mode, i))}</ul>` : emptyRail}
    <div class="line-actions">
      ${mode === 'relay' && isExample(board) && html`<button type="button" class="late-button" data-act="late" data-focus="late">A late request walks in</button>`}
      ${full
    ? html`<p class="line-full">This board is full at ${LIMITS.requests} events.</p>`
    : html`<button type="button" class="add-button" data-act="add" data-focus="add">Add an event</button>`}
    </div>
  </section>`;
}

export function counter(a, mode) {
  return html`${line(a, mode)}${a.board.slots.map((_, s) => bay(a, mode, s))}`;
}
