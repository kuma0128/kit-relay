// Connects the page to the board: events in, markup out, undo and storage around it.

import { stamped } from './art.js';
import { blankBoard, exampleBoard, isDisposable, isExample, tradeOffBoard, withLateRequest, withWalkIn } from './example.js';
import { analyse, handoffs } from './explain.js';
import {
  UNREADABLE, kitFromCounts, problems, readCount, requestDraft, requestForm, setupDraft, setupForm, spokenCount, unreadableCounts,
} from './forms.js';
import {
  LIMITS, applyChange, applySetup, boardFileName, dropRequest, freshId, issueConflicts, issuePlan, parseBoardFile, putRequest, releaseTicket, serializeBoard, validateBoard,
} from './model.js';
import { lendingSheet, slips } from './print.js';
import { replanNote, slipTexts, staleNotice, staleSlips, whatChanged } from './replan.js';
import { createStore } from './store.js';
import { bookingCard, counter, keepCard, notBackCard, planFor, queueCard, summary, ticketNo } from './view.js';

const STORAGE = 'kit-relay:board:v1';
const STORAGE_UNREADABLE = 'kit-relay:unreadable';
const $ = (id) => document.getElementById(id);
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- state ---------- */

const saved = readSaved();
const store = createStore(saved.board);
let mode = isExample(store.board) ? 'first' : 'relay';
let analysed = [];
const slipsByBoard = new WeakMap();
let form = null;
let answerReplace = null;
let toastTimer = 0;

function readSaved() {
  let source = null;
  try {
    source = localStorage.getItem(STORAGE);
  } catch {
    return { board: exampleBoard(), notice: '' };
  }
  if (source === null) return { board: exampleBoard(), notice: '' };
  const result = parseBoardFile(source);
  if (result.ok) return { board: result.board, notice: '' };
  if (result.readable) return { board: result.readable, notice: `${result.errors[0].text}. Other edits are refused until it is changed.` };
  try {
    localStorage.setItem(STORAGE_UNREADABLE, source);
  } catch { /* nothing more can be kept */ }
  return { board: exampleBoard(), notice: 'The board saved in this browser could not be read, so this is the example.' };
}

function keep() {
  try {
    localStorage.setItem(STORAGE, serializeBoard(store.board));
    return true;
  } catch {
    return false;
  }
}

/** Removes everything this app has stored about a board. Other open tabs hear of it and follow. */
function eraseSaved() {
  try {
    localStorage.removeItem(STORAGE);
    localStorage.removeItem(STORAGE_UNREADABLE);
    return true;
  } catch {
    return false;
  }
}

/** Back to the example with no undo history. Nothing is saved until the next change. */
function startOver(message) {
  if ($('sheet').open) $('sheet').close();
  if ($('not-back').open) $('not-back').close();
  if ($('queue').open) $('queue').close();
  if ($('keep').open) $('keep').close();
  if ($('confirm').open) $('confirm').close();
  if ($('replace').open) settleReplace('no');
  store.reset(exampleBoard());
  setMode('first', { animate: false });
  say(message);
}

/** Solved boards are large, so only the one on show and the one before it are kept. */
function analysisOf(board) {
  const known = analysed.find((a) => a.board === board) ?? analyse(board);
  const inUse = [store.board, store.earlier.at(-1)];
  analysed = [known, ...analysed.filter((a) => a !== known && inUse.includes(a.board))];
  return known;
}

const current = () => analysisOf(store.board);

function slipsOf(board) {
  if (!slipsByBoard.has(board)) slipsByBoard.set(board, slipTexts(analysisOf(board)));
  return slipsByBoard.get(board);
}

/** The relay plan next to the one before the last edit, and every slip that earlier edits put in doubt. */
function replan() {
  const now = slipsOf(store.board);
  const previous = store.earlier.at(-1);
  if (mode !== 'relay' || !previous) return { changes: [], stale: { replace: [], takeBack: [] } };
  return {
    changes: whatChanged(analysisOf(previous), current()),
    stale: staleSlips(store.earlier.map(slipsOf), now),
  };
}

/** Takes a validated board. */
function commit(board, message, { isNewBoard = false, issued = false } = {}) {
  if (!store.commit(board, { isNewBoard })) return;
  if (issued) store.settle();
  const isKept = keep();
  render({ animate: true });
  const news = `${message}${staleNotice(replan().stale)}`;
  say(`${news}${isKept ? '' : ' This browser is not saving boards, so save a file before you leave.'}`, true);
  $('status').textContent = `${news} ${summary(current(), mode).spoken}`;
}

/* ---------- drawing the page ---------- */

function focusOn(root, key) {
  const target = root.querySelector(`[data-focus="${CSS.escape(key)}"]`);
  target?.focus({ preventScroll: true });
  return Boolean(target);
}

function render({ animate = false } = {}) {
  const a = current();
  const desk = $('counter');
  const before = animate ? tagPlaces(desk) : null;
  const active = document.activeElement;
  const home = [desk, $('replan')].find((pane) => pane.contains(active));
  const focusKey = home && active.dataset.focus;

  const now = summary(a, mode);
  const total = a.board.requests.length;
  document.title = `${a.board.title} · Kit Relay`;
  $('board-title').textContent = a.board.title;
  $('score').innerHTML = stamped(now.score);
  $('queue-check').hidden = a.board.requests.filter((r) => !r.issued).length < 2;
  $('issue-check').hidden = !a.board.requests.some((r, i) => !r.issued && planFor(a, mode).slotOf[i] >= 0);
  $('keep-check').hidden = a.protectedPlan === a.relay;
  $('score-spoken').textContent = total > 0 ? `${now.score.replace('/', ' of ')} ` : '';
  $('headline-line').textContent = now.line;
  $('headline-notes').textContent = now.notes.join(' ');
  for (const [id, plan] of [['score-first', a.first], ['score-relay', a.relay]]) $(id).textContent = `${plan.booked}/${total}`;
  // Not `disabled`: that would drop keyboard focus when the last step is undone or redone.
  $('undo').setAttribute('aria-disabled', String(!store.canUndo));
  $('redo').setAttribute('aria-disabled', String(!store.canRedo));
  document.body.dataset.mode = mode;

  const { changes, stale } = replan();
  $('replan').innerHTML = replanNote(changes, stale);

  desk.classList.toggle('is-fresh', animate);
  desk.style.setProperty('--times', a.board.slots.length);
  desk.dataset.times = a.board.slots.length;
  desk.innerHTML = counter(a, mode);

  if (home && !(focusKey && focusOn(home, focusKey))) desk.focus({ preventScroll: true });
  if (before) carry(desk, before);
}

function tagPlaces(desk) {
  const places = new Map();
  for (const tag of desk.querySelectorAll('[data-tag]')) {
    places.set(tag.dataset.tag, { box: tag.getBoundingClientRect(), waited: tag.classList.contains('is-waiting') });
  }
  return places;
}

/** Tickets travel from where they were. Moved events go first, then the ones they made room for. */
function carry(desk, before) {
  if (calm.matches) return;
  for (const tag of desk.querySelectorAll('[data-tag]')) {
    const from = before.get(tag.dataset.tag);
    if (!from) {
      tag.animate([{ opacity: 0, transform: 'translateY(-18px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 260, easing: 'ease-out' });
      continue;
    }
    const to = tag.getBoundingClientRect();
    const dx = from.box.left - to.left;
    const dy = from.box.top - to.top;
    if (Math.abs(dx) + Math.abs(dy) < 3) continue;
    const changedColumn = Math.abs(dx) > 3;
    const tilt = changedColumn ? Math.sign(dx) * 2.5 : 0;
    tag.classList.add('is-carried');
    const flight = tag.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(0deg)` },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - (changedColumn ? 26 : 0)}px) rotate(${tilt}deg)`, offset: 0.5 },
      { transform: 'translate(0px, 0px) rotate(0deg)' },
    ], {
      duration: changedColumn ? 620 : 380,
      delay: from.waited ? 420 : 0,
      easing: 'cubic-bezier(.35, .6, .25, 1)',
      fill: 'backwards',
    });
    const land = () => tag.classList.remove('is-carried');
    flight.finished.then(land, land);
  }
}

function say(message, undo = false) {
  clearTimeout(toastTimer);
  $('toast').hidden = false;
  $('toast-text').textContent = message;
  $('status').textContent = message;
  $('toast-undo').hidden = !(undo && store.canUndo);
  toastTimer = setTimeout(hideToast, 7000);
}

function hideToast() {
  const toast = $('toast');
  if (toast.matches(':hover') || toast.contains(document.activeElement)) {
    toastTimer = setTimeout(hideToast, 2500);
    return;
  }
  toast.hidden = true;
}

function setMode(next, { animate = true } = {}) {
  mode = next;
  document.querySelector(`input[name="mode"][value="${next}"]`).checked = true;
  render({ animate });
}

/* ---------- the working sheets ---------- */

const formState = () => JSON.stringify(form.draft);

function openForm(kind, draft, focusKey) {
  form = { kind, draft, errors: [], notice: '', warnedAbout: '', clean: '' };
  form.clean = formState();
  paintForm();
  $('sheet').showModal();
  $('sheet').scrollTop = 0;
  focusOn($('sheet-form'), focusKey);
}

function paintForm(focusKey) {
  const root = $('sheet-form');
  const key = focusKey ?? (root.contains(document.activeElement) ? document.activeElement.dataset.focus : undefined);
  root.innerHTML = form.kind === 'request' ? requestForm(store.board, form.draft, form) : setupForm(form.draft, form);
  if (key) focusOn(root, key);
}

/** Repaints after an edit. Old problems go first, or the alert would be read out again on every tap. */
function repaintEdited(focusKey) {
  form.errors = [];
  form.notice = '';
  paintForm(focusKey);
}

/** Changes the message box only. A full repaint would wipe text like "1e" out of a number field. */
function refuse(errors, notice = '') {
  form.errors = errors;
  form.notice = notice;
  const root = $('sheet-form');
  root.querySelector('.problems').outerHTML = problems(errors, notice);
  focusOn(root, 'problems');
  $('sheet').scrollTop = 0;
}

function leaveForm() {
  // Warn once per set of changes: typing again after the warning brings it back.
  if (form && formState() !== form.clean && formState() !== form.warnedAbout) {
    form.warnedAbout = formState();
    refuse([], 'Not saved yet. Close again to throw these changes away.');
    return;
  }
  $('sheet').close();
}

function submitForm() {
  const { kind, draft } = form;
  const { board } = store;
  // Asked again here in case a browser sent no input event for text it could not read.
  for (const input of $('sheet-form').querySelectorAll('input[type="number"]')) if (input.validity.badInput) writeField(input);
  const unreadable = unreadableCounts(kind, board, draft);
  if (unreadable.length > 0) {
    refuse(unreadable);
    return;
  }
  const next = kind === 'request'
    ? putRequest(board, { id: draft.id, event: draft.event, group: draft.group, slots: draft.slots, kit: kitFromCounts(board, draft.counts) })
    : applySetup(board, draft);
  const result = validateBoard(next);
  if (!result.ok) {
    refuse(result.errors);
    return;
  }
  const conflicts = issueConflicts(board, result.board);
  if (conflicts.length) { refuse(conflicts); return; }
  $('sheet').close();
  if (kind === 'setup') commit(result.board, 'Desk saved.');
  else commit(result.board, draft.id ? 'Ticket saved.' : 'Event added to the line.');
}

function writeField(input) {
  const path = input.dataset.field.split('.');
  const last = path.pop();
  const target = path.reduce((value, key) => value[key], form.draft);
  target[last] = input.type === 'number' ? readCount(input) : input.value;
}

/* ---------- replacing the whole board ---------- */

function askToReplace(text) {
  $('replace-text').textContent = text;
  $('replace').showModal();
  return new Promise((resolve) => { answerReplace = resolve; });
}

function settleReplace(answer) {
  const resolve = answerReplace;
  answerReplace = null;
  if ($('replace').open) $('replace').close();
  resolve?.(answer);
}

async function replaceBoard(board, nextMode, message) {
  if (!isDisposable(store.board)) {
    const count = store.board.requests.length;
    const answer = await askToReplace(`“${store.board.title}” has ${count} ${count === 1 ? 'event' : 'events'}. You can also undo this until you close the page.`);
    if (answer === 'no') return false;
    if (answer === 'save') downloadBoard();
  }
  setMode(nextMode, { animate: false });
  commit(board, message, { isNewBoard: true });
  return true;
}

function downloadBoard() {
  const address = URL.createObjectURL(new Blob([serializeBoard(store.board)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = boardFileName(store.board);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 4000);
}

function showRefusal(errors) {
  const shown = errors.slice(0, 6).map((error) => `${error.at}: ${error.text}.`);
  if (errors.length > shown.length) shown.push(`And ${errors.length - shown.length} more.`);
  $('refused-list').replaceChildren(...shown.map((line) => {
    const entry = document.createElement('li');
    entry.textContent = line;
    return entry;
  }));
  $('refused').showModal();
}

async function readFile(file) {
  if (file.size > LIMITS.fileBytes) {
    showRefusal([{ at: 'file', text: 'The file is larger than any Kit Relay board' }]);
    return;
  }
  let source;
  try {
    source = await file.text();
  } catch {
    showRefusal([{ at: 'file', text: 'The browser could not read it' }]);
    return;
  }
  const result = parseBoardFile(source);
  if (result.ok) await replaceBoard(result.board, 'relay', 'Board opened.');
  else showRefusal(result.errors);
}

/* ---------- printing ---------- */

function printOut(content) {
  $('print').innerHTML = content;
  window.print();
}

window.addEventListener('beforeprint', () => {
  if (!$('print').hasChildNodes()) $('print').innerHTML = lendingSheet(current(), $('keep').open ? 'keep' : mode);
});
window.addEventListener('afterprint', () => $('print').replaceChildren());

/* ---------- actions ---------- */

function travel(didMove, message) {
  if (!didMove) return;
  keep();
  render({ animate: true });
  // The toast's own Undo button is about to disappear, so do not leave focus on it.
  if (document.activeElement === $('toast-undo')) $('counter').focus({ preventScroll: true });
  const news = `${message}${staleNotice(replan().stale)}`;
  say(news);
  $('status').textContent = `${news} ${summary(current(), mode).spoken}`;
}

let pending = null;
function confirmBooking(chosen, release = '') {
  pending = { board: store.board, chosen, release };
  $('confirm-title').textContent = release ? 'Release this ticket?' : chosen === 'keep' ? 'Issue protected plan?' : 'Issue this plan?';
  $('confirm-body').innerHTML = bookingCard(current(), chosen, release);
  $('confirm-yes').textContent = release ? 'Release ticket' : 'Issue tickets';
  $('confirm').showModal();
  $('confirm').scrollTop = 0;
  $('confirm-title').focus({ preventScroll: true });
}

const actions = {
  'issue'() { confirmBooking(mode); },
  'issue-protected'() { $('keep').close(); confirmBooking('keep'); },
  'confirm-no'() { $('confirm').close(); },
  'confirm-yes'() {
    $('confirm').close();
    const { board, chosen, release } = pending;
    if (board !== store.board) { say('The board changed. Review it first.'); return; }
    const result = validateBoard(release ? releaseTicket(board, release) : issuePlan(board, planFor(current(), chosen)));
    if (!result.ok) { showRefusal(result.errors); return; }
    mode = 'relay';
    document.querySelector('input[name="mode"][value="relay"]').checked = true;
    commit(result.board, release ? 'Ticket released. Check the new plan.' : 'Tickets issued. Print a fresh set of slips.', { issued: !release });
    $('counter').focus({ preventScroll: true });
  },
  'walk-in'() { commit(withWalkIn(store.board), 'Ticket 06 wants the Thursday camera. Issued kits stay reserved.'); },
  'undo'() { travel(store.undo(), 'Undone.'); },
  'redo'() { travel(store.redo(), 'Done again.'); },
  'setup'() { openForm('setup', setupDraft(store.board), 'title'); },
  'add'() { openForm('request', requestDraft(store.board, null), 'event'); },
  'edit'(el) {
    const request = store.board.requests.find((entry) => entry.id === el.dataset.id);
    if (request?.issued) { confirmBooking(mode, request.id); return; }
    if (request) openForm('request', requestDraft(store.board, request), 'event');
  },
  'late'() {
    const board = withLateRequest(store.board);
    commit(board, `Ticket ${ticketNo(board.requests.at(-1))} wants the camera on Friday too.`);
  },
  'rescue'(el) {
    const { tag } = el.closest('[data-tag]').dataset;
    const result = validateBoard(applyChange(store.board, JSON.parse(el.dataset.change)));
    if (!result.ok) {
      say(`${result.errors[0].text}.`);
      return;
    }
    commit(result.board, 'Board changed and solved again.');
    // The button is gone, so follow the ticket it helped.
    focusOn($('counter'), `tag-${tag}`);
  },
  // Preview is read-only. Issuing a plan takes a separate confirmation.
  'keep'() {
    $('keep-result').innerHTML = keepCard(current());
    $('keep').showModal();
    $('keep').scrollTop = 0;
    $('keep-title').focus({ preventScroll: true });
  },
  'keep-close'() { $('keep').close(); },
  'keep-sheet'() { printOut(lendingSheet(current(), 'keep')); },
  'queue'() {
    $('queue-result').innerHTML = queueCard(current());
    $('queue').showModal();
    $('queue').scrollTop = 0;
    $('queue-title').focus({ preventScroll: true });
  },
  'queue-close'() { $('queue').close(); },

  'not-back'(el) {
    const a = current();
    const handoff = handoffs(a.board, a.relay)
      .find((entry) => entry.from === Number(el.dataset.from) && entry.item === el.dataset.item);
    if (!handoff) return;
    $('not-back-body').innerHTML = notBackCard(a, handoff);
    $('not-back').showModal();
    $('not-back').scrollTop = 0;
    $('not-back-title').focus({ preventScroll: true });
  },
  'not-back-close'() { $('not-back').close(); },
  'replan-clear'() {
    store.settle();
    render();
    $('status').textContent = 'Note cleared. The next edit is compared with this plan.';
  },

  'pick-slot'(el) {
    const { slots } = form.draft;
    const { slot } = el.dataset;
    form.draft.slots = slots.includes(slot) ? slots.filter((id) => id !== slot) : [...slots, slot];
    repaintEdited();
  },
  'count'(el) {
    const { item, step } = el.dataset;
    const now = Math.trunc(form.draft.counts[item]) || 0;
    form.draft.counts[item] = Math.min(LIMITS.count, Math.max(0, now + Number(step)));
    repaintEdited();
  },
  'remove-request'(el) {
    const request = store.board.requests.find((entry) => entry.id === el.dataset.id);
    $('sheet').close();
    if (request) commit(dropRequest(store.board, request.id), `Ticket ${ticketNo(request)} removed.`);
  },
  'add-slot'() {
    const taken = [...store.board.slots, ...form.draft.slots].map((slot) => slot.id);
    const id = freshId('s', taken);
    form.draft.slots.push({ id, label: '', out: '', back: '' });
    repaintEdited(`slot-${id}`);
  },
  'raise-slot'(el) {
    const index = Number(el.dataset.index);
    if (index === 0) return;
    const { slots } = form.draft;
    [slots[index - 1], slots[index]] = [slots[index], slots[index - 1]];
    // The focus travels with the time, so it can be moved up again at once.
    repaintEdited(`raise-${slots[index - 1].id}`);
    document.activeElement.scrollIntoView({ block: 'nearest' });
  },
  'drop-slot'(el) {
    const index = Number(el.dataset.index);
    const { slots } = form.draft;
    const left = new Set(slots.filter((_, i) => i !== index).map((slot) => slot.id));
    const stuck = store.board.requests.filter((request) => !request.slots.some((id) => left.has(id)));
    if (stuck.length > 0) {
      refuse([], `${stuck.map((request) => `${ticketNo(request)} ${request.event}`).join(', ')} would have no time left. Change that ticket first.`);
      return;
    }
    slots.splice(index, 1);
    repaintEdited('add-slot');
  },
  'add-item'() {
    const taken = [...store.board.items, ...form.draft.items].map((item) => item.id);
    const id = freshId('i', taken);
    form.draft.items.push({ id, name: '', art: 'case', count: 1 });
    repaintEdited(`item-${id}`);
  },
  'drop-item'(el) {
    const index = Number(el.dataset.index);
    const item = form.draft.items[index];
    const users = store.board.requests.filter((request) => request.kit.some((line) => line.item === item.id));
    if (users.length > 0) {
      refuse([], `${item.name || 'This gear'} is in the kit of ${users.map(ticketNo).join(', ')}. Take it out of those tickets first.`);
      return;
    }
    form.draft.items.splice(index, 1);
    repaintEdited('add-item');
  },
  'drop-extra'(el) {
    form.draft.extras.splice(Number(el.dataset.index), 1);
    repaintEdited('save');
  },
  'leave-form'() { leaveForm(); },

  'print-sheet'() { printOut(lendingSheet(current(), mode)); },
  'print-slips'() { printOut(slips(current(), mode)); },
  'print-one'(el) { printOut(slips(current(), mode, el.dataset.id)); },
  'print-changed'() { printOut(slips(current(), 'relay', replan().stale.replace.map(({ id }) => id))); },

  async 'new-board'() {
    if (await replaceBoard(blankBoard(), 'relay', 'New board started.')) openForm('setup', setupDraft(store.board), 'title');
  },
  async 'load-example'() { await replaceBoard(exampleBoard(), 'first', 'This is the example.'); },
  async 'trade-off'() { await replaceBoard(tradeOffBoard(), 'relay', 'Try protecting the first-come tickets.'); },
  'save-file'() {
    downloadBoard();
    say('Board saved to a file.');
  },
  'open-file'() { $('file').click(); },
  'replace-save'() { settleReplace('save'); },
  'replace-yes'() { settleReplace('yes'); },
  'replace-no'() { settleReplace('no'); },
  'refused-ok'() { $('refused').close(); },
  'erase'() { $('erase').showModal(); },
  'erase-no'() { $('erase').close(); },
  'erase-yes'() {
    $('erase').close();
    startOver(eraseSaved()
      ? 'Erased from this browser. This is the example.'
      : 'This page is cleared, but the browser blocked its storage. Clear the site data in the browser settings.');
  },
};

/* ---------- events ---------- */

function closeMenus(except = null) {
  for (const menu of document.querySelectorAll('.menu[open]')) if (menu !== except) menu.open = false;
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-act]');
  const menu = event.target.closest('.menu');
  closeMenus(button ? null : menu);
  // A pressed menu button has just been hidden. Its menu keeps the focus, so a dialog can give it back.
  if (button && menu) menu.querySelector('summary').focus({ preventScroll: true });
  if (button) actions[button.dataset.act](button);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    const menu = document.querySelector('.menu[open]');
    if (menu) {
      closeMenus();
      menu.querySelector('summary').focus();
    }
    return;
  }
  const typing = event.target.closest?.('input:not([type="radio"]), select, textarea');
  if (typing || document.querySelector('dialog[open]') || !(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'z') {
    event.preventDefault();
    if (event.shiftKey) actions.redo();
    else actions.undo();
  } else if (key === 'y') {
    event.preventDefault();
    actions.redo();
  }
});

for (const input of document.querySelectorAll('input[name="mode"]')) {
  input.addEventListener('change', () => {
    setMode(input.value);
    $('status').textContent = summary(current(), mode).spoken;
  });
}

$('sheet-form').addEventListener('input', (event) => {
  const { target } = event;
  if (!target.dataset.field) return;
  writeField(target);
  form.errors = [];
  form.notice = '';
  // Typing does not repaint the sheet, so bring the mark and the count named by the two step buttons up to date.
  if (target.type === 'number') {
    const count = readCount(target);
    target.setAttribute('aria-invalid', String(count === UNREADABLE));
    for (const now of target.closest('.stepper')?.querySelectorAll('[data-now]') ?? []) now.textContent = spokenCount(count);
  }
  if (target.tagName === 'SELECT') paintForm();
});
$('sheet-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submitForm();
});
$('sheet').addEventListener('cancel', (event) => {
  event.preventDefault();
  leaveForm();
});
$('sheet').addEventListener('close', () => {
  // A new sheet may already be open by the time this event arrives.
  if (!$('sheet').open) form = null;
});
$('replace').addEventListener('close', () => settleReplace('no'));

$('file').addEventListener('change', async () => {
  const [file] = $('file').files;
  if (file) await readFile(file);
  $('file').value = '';
});

// Another tab changed the board: follow it, and leave this tab's version one undo away.
// If the other tab erased it, keep nothing here either, or the next edit would save it again.
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE) return;
  if (event.newValue === null) {
    startOver('Erased from another tab. This is the example.');
    return;
  }
  const result = parseBoardFile(event.newValue);
  if (!result.ok || !store.commit(result.board)) return;
  const wasEditing = $('sheet').open;
  if (wasEditing) $('sheet').close();
  // Its answer was about the board that has just been replaced.
  if ($('not-back').open) $('not-back').close();
  if ($('queue').open) $('queue').close();
  if ($('keep').open) $('keep').close();
  if ($('confirm').open) $('confirm').close();
  render();
  say(`Updated from another tab.${wasEditing ? ' The sheet you had open was closed without saving.' : ''}${staleNotice(replan().stale)}`, true);
});

if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* the app works without it, just not offline */ });
}

$('wordmark').innerHTML = stamped('KIT RELAY');
setMode(mode, { animate: false });
if (saved.notice) say(saved.notice);
