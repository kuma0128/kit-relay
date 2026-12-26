// A reproducible exercise, never a record of real events or students.
// Counts only from the Indianapolis section of the inventory linked in README.md.
// The kits, times, demand and rules for handing out gear are our own assumptions.
import { FORMAT, VERSION } from '../src/model.js';

const stock = [
  ['sign', 'A-frame sign', 2],
  ['cooler', 'Rolling cooler', 2],
  ['speaker', 'Portable speaker', 2],
  ['cord', 'Extension cord', 1, 'reel'],
  ['net', 'Pop-up net', 2],
  ['wagon', 'Wagon', 1],
];
const events = [
  ['Welcome walk', 'New Student Guides', { sign: 1, speaker: 1 }],
  ['Five a side', 'Futsal Club', { net: 2, cooler: 1 }],
  ['Outdoor sound check', 'Stage Crew', { speaker: 2, cord: 1 }],
  ['Book drive', 'Paper Exchange', { sign: 1, wagon: 1 }],
  ['Maker pop-up', 'Build Club', { cord: 1, sign: 1 }],
  ['Water station', 'Campus Runners', { cooler: 2, wagon: 1 }],
  ['Silent film score', 'Student Orchestra', { speaker: 1, cord: 1 }],
  ['Soccer clinic', 'Coaching Club', { net: 1, speaker: 1 }],
  ['Food drive', 'Pantry Crew', { cooler: 1, wagon: 1 }],
  ['Club check-in', 'Student Council', { sign: 2, cooler: 1 }],
];

function generator(seed) {
  let value = seed;
  return () => {
    value = value + 0x6d2b79f5 >>> 0;
    let x = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rand) {
  const out = list.slice();
  for (let j = out.length - 1; j > 0; j -= 1) {
    const i = Math.floor(rand() * (j + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function outdoorWeek(seed, n, clustered, flex) {
  const rand = generator(seed);
  const slots = ['Tue', 'Wed', 'Thu'].map((d) => ({
    id: d.toLowerCase(), label: d + ' afternoon', out: d + ' 13:30', back: d + ' 16:00',
  }));
  const flexible = new Set(shuffle(Array.from({ length: n }, (_, i) => i), rand).slice(0, flex));
  const days = slots.map((s) => s.id);
  const requests = shuffle(events, rand).slice(0, n).map(([event, group, kit], i) => {
    const draw = rand();
    const first = clustered ? (draw < .2 ? 0 : draw < .8 ? 1 : 2) : Math.floor(3 * draw);
    const other = (first + 1 + Math.floor(2 * rand())) % 3;
    return {
      id: 'r-' + (i + 1), ticket: i + 1, event, group,
      slots: flexible.has(i) ? [days[first], days[other]] : [days[first]],
      kit: Object.entries(kit).map(([item, count]) => ({ item, count })),
    };
  });
  return {
    format: FORMAT, version: VERSION, title: 'Outdoor week · fictional requests',
    slots, items: stock.map(([id, name, count, art = id]) => ({ id, name, count, art })),
    extras: [], nextTicket: n + 1, requests,
  };
}
