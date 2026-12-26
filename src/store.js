// The current board plus undo and redo. Boards are treated as immutable values.

const DEPTH = 60;

const newLine = () => ({ earlier: [] });

export function createStore(initial) {
  // A line is one board through all its edits. Opening another board starts another line, so the
  // plans of two unrelated boards are never compared.
  let now = { board: initial, line: newLine() };
  let past = [];
  let future = [];

  const goTo = (next) => {
    const { board, line } = now;
    if (next.line === line) line.earlier = [...line.earlier.filter((entry) => entry !== board), board].slice(-DEPTH);
    now = next;
  };

  return {
    get board() { return now.board; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Earlier versions of this board since the last settle(), by edit, undo or redo. The last is the previous one. */
    get earlier() { return now.line.earlier; },
    /** Forgets the earlier versions for comparison. Undo is not affected. */
    settle() { now.line.earlier = []; },
    /** Returns false, and records nothing, when the board did not change. */
    commit(next, { isNewBoard = false } = {}) {
      if (JSON.stringify(next) === JSON.stringify(now.board)) return false;
      past = [...past, now].slice(-DEPTH);
      future = [];
      goTo({ board: next, line: isNewBoard ? newLine() : now.line });
      return true;
    },
    /** Starts again from a board and forgets every earlier one. */
    reset(next) {
      now = { board: next, line: newLine() };
      past = [];
      future = [];
    },
    undo() {
      if (past.length === 0) return false;
      future = [now, ...future];
      const next = past.at(-1);
      past = past.slice(0, -1);
      goTo(next);
      return true;
    },
    redo() {
      if (future.length === 0) return false;
      past = [...past, now];
      const [next, ...rest] = future;
      future = rest;
      goTo(next);
      return true;
    },
  };
}
