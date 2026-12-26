// A made-up week. No real clubs, events or people.

import { FORMAT, VERSION, putRequest } from './model.js';

const kit = (counts) => Object.entries(counts).map(([item, count]) => ({ item, count }));

export function exampleBoard() {
  return {
    format: FORMAT,
    version: VERSION,
    title: 'Example: one camera, one Friday',
    slots: [
      { id: 'thu', label: 'Thu evening', out: 'Thu 16:30', back: 'Fri 10:00' },
      { id: 'fri', label: 'Fri evening', out: 'Fri 16:30', back: 'Sat 09:00' },
      { id: 'sat', label: 'Sat morning', out: 'Sat 09:30', back: 'Sat 14:00' },
    ],
    items: [
      { id: 'camera', name: 'Camera', art: 'camera', count: 1 },
      { id: 'tripod', name: 'Tripod', art: 'tripod', count: 1 },
      { id: 'mic', name: 'Mic', art: 'mic', count: 2 },
      { id: 'speaker', name: 'Speaker', art: 'speaker', count: 1 },
      { id: 'projector', name: 'Projector', art: 'projector', count: 1 },
      { id: 'table', name: 'Table', art: 'table', count: 4 },
      { id: 'canopy', name: 'Canopy', art: 'tent', count: 1 },
    ],
    extras: [],
    nextTicket: 6,
    requests: [
      {
        id: 'photo', ticket: 1, event: 'Golden Hour Walk', group: 'Shutter Club', slots: ['fri', 'thu', 'sat'], kit: kit({ camera: 1, tripod: 1 }),
      },
      {
        id: 'openmic', ticket: 2, event: 'Open Mic Warm-up', group: 'Loud Cabinet', slots: ['fri', 'sat'], kit: kit({ speaker: 1, mic: 2 }),
      },
      {
        id: 'zine', ticket: 3, event: 'Zine Swap', group: 'Paper Cuts Press', slots: ['sat', 'thu'], kit: kit({ table: 3, canopy: 1 }),
      },
      {
        id: 'debate', ticket: 4, event: 'Council Debate, Live', group: 'The Student Paper', slots: ['fri'], kit: kit({ camera: 1, mic: 1 }),
      },
      {
        id: 'cinema', ticket: 5, event: 'Courtyard Cinema', group: 'Film Society', slots: ['fri'], kit: kit({ projector: 1, speaker: 1 }),
      },
    ],
  };
}

/** A sixth event that wants the same camera at the same time, so not everyone can be served. */
export function withLateRequest(board) {
  return putRequest(board, {
    id: null,
    event: 'Robot Demo Stream',
    group: 'Circuit Society',
    slots: ['fri'],
    kit: kit({ camera: 1, tripod: 1 }),
  });
}

/** A second stress test. A walk-in would displace the fifth ticket on a fresh protected plan. */
export function withWalkIn(board) {
  return putRequest(board, {
    id: null, event: 'Exhibition photos', group: 'Art Club', slots: ['thu'], kit: kit({ camera: 1 }),
  });
}

export const isIssuedTradeOff = (board) => (
  board.requests.some((r) => r.issued) && same({ ...board, requests: board.requests.map(({ issued, ...r }) => r) }, tradeOffBoard())
);

// Two Friday microphones. One event needs both. Two other events each need one.
// Independently, a flexible camera booking could move off Friday to free a slot.
export function tradeOffBoard() {
  const b = exampleBoard();
  const tickets = [
    ['Panel recording', 'Student Radio', ['fri'], { mic: 2 }],
    ['Campus portraits', 'Shutter Club', ['fri', 'thu'], { camera: 1 }],
    ['Zine interview', 'Paper Cuts Press', ['fri'], { mic: 1 }],
    ['Poetry circle', 'Writers Club', ['fri'], { mic: 1 }],
    ['Match photos', 'The Student Paper', ['fri'], { camera: 1 }],
  ];
  return {
    ...b, title: 'Example · who keeps a kit?',
    items: b.items.filter((x) => x.id === 'mic' || x.id === 'camera'),
    slots: b.slots.slice(0, 2),
    requests: tickets.map(([event, group, slots, counts], i) => ({
      id: 't-' + (i + 1), ticket: i + 1, event, group, slots, kit: kit(counts),
    })),
  };
}

export function blankBoard() {
  return {
    format: FORMAT,
    version: VERSION,
    title: 'Our lending desk',
    slots: [
      { id: 's-1', label: 'Fri evening', out: '', back: '' },
      { id: 's-2', label: 'Sat morning', out: '', back: '' },
    ],
    items: [
      { id: 'i-1', name: 'Camera', art: 'camera', count: 1 },
      { id: 'i-2', name: 'Mic', art: 'mic', count: 2 },
      { id: 'i-3', name: 'Speaker', art: 'speaker', count: 1 },
    ],
    extras: [],
    nextTicket: 1,
    requests: [],
  };
}

// The ticket counter is left out: adding an event and removing it again leaves nothing to lose.
const content = (board) => JSON.stringify({ ...board, nextTicket: 0 });
const same = (one, other) => content(one) === content(other);

export const isExample = (board) => same(board, exampleBoard());

/** True when replacing the board would lose nothing a person typed. */
export const isDisposable = (board) => (
  isExample(board) || same(board, withLateRequest(exampleBoard())) || same(board, tradeOffBoard()) || same(board, blankBoard())
);
