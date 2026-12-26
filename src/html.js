// Tagged template that escapes every value unless it is already markup made here.

class Markup {
  constructor(source) { this.source = source; }

  toString() { return this.source; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ENTITIES[char]);

/** Only for markup written in this repository, never for board content. */
export const trusted = (source) => new Markup(source);

function print(value) {
  if (value instanceof Markup) return value.source;
  if (Array.isArray(value)) return value.map(print).join('');
  if (value === null || value === undefined || value === false) return '';
  return escape(value);
}

export function html(strings, ...values) {
  return trusted(strings.reduce((out, part, i) => out + part + (i < values.length ? print(values[i]) : ''), ''));
}

/** Puts a separator between pieces of markup. */
export const joined = (pieces, separator = ', ') => pieces.flatMap((piece, i) => (i === 0 ? [piece] : [separator, piece]));
