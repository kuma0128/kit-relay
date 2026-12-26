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
  isExample(board) || same(board, withLateRequest(exampleBoard())) || same(board, blankBoard())
);
