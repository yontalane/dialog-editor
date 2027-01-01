/**
 * Hides the `//@` lines, Dialog Writer's own data, and keeps editing from
 * disturbing what can't be seen:
 *
 * - The cursor steps over hidden lines, and search skips them.
 * - Backspace and Delete next to them join the visible lines and keep them.
 * - Enter at the end of a heading starts the new line after them, so that
 *   they stay right under the heading.
 * - Copying leaves them out. Cutting and dragging move text, so they keep them.
 *
 * A `//@` line the cursor is on is shown, so that typing one doesn't make it
 * vanish from under the cursor.
 */
import { SearchQuery, setSearchQuery } from "@codemirror/search";
import {
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Extension,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import type { Range } from "../format/tree";
import { scriptField } from "./script";

export const setShowMetadata = StateEffect.define<boolean>();

/** Whether the `//@` lines are shown. */
export const showMetadata = StateField.define<boolean>({
  create: () => false,
  update: (show, transaction) => transaction.effects.findLast((effect) => effect.is(setShowMetadata))?.value ?? show,
});

/** Each run of `//@` lines, from the start of its first line to the end of its last. */
function findBlocks(state: EditorState): Range[] {
  const blocks: Range[] = [];
  let visible = state.doc.lines;
  let previous = -1;
  for (const line of state.field(scriptField).lines) {
    if (line.kind !== "metadata") continue;
    const first = state.doc.lineAt(line.from);
    const last = state.doc.lineAt(line.to);
    visible -= last.number - first.number + 1;
    if (first.number === previous + 1) blocks[blocks.length - 1].to = last.to;
    else blocks.push({ from: first.from, to: last.to });
    previous = last.number;
  }
  // With nothing else in the file there'd be nowhere to put the cursor.
  return visible ? blocks : [];
}

const blocksField = StateField.define<Range[]>({
  create: findBlocks,
  update: (blocks, transaction) => (transaction.docChanged ? findBlocks(transaction.state) : blocks),
});

/** The runs that are out of sight: all of them, but for one the cursor is on or a selection is inside. */
export function hiddenBlocks(state: EditorState): Range[] {
  if (state.field(showMetadata)) return [];
  return state.field(blocksField).filter(
    ({ from, to }) =>
      !state.selection.ranges.some((range) =>
        range.empty ? range.head >= from && range.head <= to : range.from >= from && range.to <= to,
      ),
  );
}

/** Where a cursor headed for `position` goes instead, if that's on a hidden line. */
function outside(blocks: Range[], position: number, forward: boolean, length: number): number {
  const block = blocks.find(({ from, to }) => position >= from && position <= to);
  if (!block) return position;
  const before = block.from - 1;
  const after = block.to + 1;
  return (forward && after <= length) || before < 0 ? after : before;
}

/** The selection moved off the hidden lines, or `null` if none of it is on one. */
function moveOff(selection: EditorSelection, from: EditorSelection, blocks: Range[], length: number) {
  const ranges = selection.ranges.map((range) => {
    // A selection may start or end at an end of the file, hidden or not: Select All takes everything.
    const move = (position: number) =>
      !range.empty && (position === 0 || position === length)
        ? position
        : outside(blocks, position, position > from.main.head, length);
    const anchor = move(range.anchor);
    const head = move(range.head);
    return anchor === range.anchor && head === range.head ? range : EditorSelection.range(anchor, head);
  });
  if (ranges.every((range, i) => range === selection.ranges[i])) return null;
  return EditorSelection.create(ranges, selection.mainIndex);
}

/** Puts the cursor of a newly opened script after any `//@` lines it starts with. */
export function startOutsideMetadata(state: EditorState): EditorState {
  const first = state.field(blocksField)[0];
  return first?.from === 0 ? state.update({ selection: { anchor: first.to + 1 } }).state : state;
}

/** Backspace or Delete with nothing selected, reaching over hidden lines: they stay. */
function keepOnDelete(transaction: Transaction): TransactionSpec | null {
  const { startState } = transaction;
  if (!transaction.isUserEvent("delete") || startState.selection.ranges.some((range) => !range.empty)) return null;
  const blocks = hiddenBlocks(startState);
  const changes: ChangeSpec[] = [];
  let kept = false;
  transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const covered = blocks.find((block) => from <= block.from && to >= block.to);
    if (!covered) return void changes.push({ from, to, insert: inserted });
    kept = true;
    // With no line on one side of them, there's nothing to join.
    if (from === covered.from || to === covered.to) return;
    // The lines on both sides join, and the hidden ones go after the result.
    const moved = "\n" + startState.sliceDoc(covered.from, covered.to);
    changes.push({ from, to, insert: inserted }, { from: startState.doc.lineAt(to).to, insert: moved });
  });
  if (!kept) return null;
  const set = startState.changes(changes);
  return {
    changes: set,
    // The cursor stays where the text went, ahead of anything moved to that spot.
    selection: EditorSelection.create(
      startState.selection.ranges.map((range) => {
        let cursor = range.head;
        transaction.changes.iterChangedRanges((from, to) => {
          if (range.head === from || range.head === to) cursor = from;
        });
        return EditorSelection.cursor(set.mapPos(cursor, -1));
      }),
    ),
    userEvent: transaction.annotation(Transaction.userEvent),
    scrollIntoView: true,
  };
}

/** A line break typed at the end of a heading goes after the hidden lines under it. */
function breakAfterMetadata(transaction: Transaction): TransactionSpec | null {
  const { startState } = transaction;
  const changes: { from: number; to: number; insert: string }[] = [];
  transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) =>
    changes.push({ from, to, insert: inserted.sliceString(0) }),
  );
  if (changes.length !== 1 || !changes[0].insert.startsWith("\n")) return null;
  const [{ from, to, insert }] = changes;
  const line = startState.doc.lineAt(to);
  if (to !== line.to || !startState.field(scriptField).nodes.some(({ heading }) => heading.number === line.number)) return null;
  const block = hiddenBlocks(startState).find((block) => block.from === to + 1);
  if (!block) return null;
  const moved = startState.changes([
    { from, to },
    { from: block.to, insert },
  ]);
  return {
    changes: moved,
    selection: { anchor: moved.mapPos(block.to, 1) },
    userEvent: transaction.annotation(Transaction.userEvent),
    scrollIntoView: true,
  };
}

const guard = EditorState.transactionFilter.of((transaction) => {
  if (transaction.docChanged) return keepOnDelete(transaction) ?? breakAfterMetadata(transaction) ?? transaction;
  const hiding = transaction.effects.some((effect) => effect.is(setShowMetadata) && !effect.value);
  if (!transaction.selection && !hiding) return transaction;
  // A run the cursor was already on is still in sight, unless they're all being hidden now.
  const blocks = hiding ? transaction.startState.field(blocksField) : hiddenBlocks(transaction.startState);
  const selection = moveOff(transaction.newSelection, transaction.startState.selection, blocks, transaction.newDoc.length);
  return selection ? [transaction, { selection, sequential: true }] : transaction;
});

const outsideHidden = (_match: string, state: EditorState, from: number, to: number) =>
  !hiddenBlocks(state).some((block) => from < block.to && to > block.from);

/** Gives every search the test that skips hidden lines, so Replace All leaves them alone too. */
const searchOutside = EditorState.transactionFilter.of((transaction) => {
  const effect = transaction.effects.findLast((effect) => effect.is(setSearchQuery));
  if (!effect || effect.value.test === outsideHidden) return transaction;
  const { search, caseSensitive, literal, regexp, replace, wholeWord } = effect.value;
  const query = new SearchQuery({ search, caseSensitive, literal, regexp, replace, wholeWord, test: outsideHidden });
  return [transaction, { effects: setSearchQuery.of(query) }];
});

/** `text` without its `//@` lines, if it's more than one line and they're hidden. */
export function withoutMetadata(text: string, state: EditorState): string {
  if (state.field(showMetadata) || !text.includes("\n")) return text;
  return text
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//@"))
    .join("\n");
}

// Copy and cut share one filter, so note which of them is going on.
let copying = false;
const clipboard: Extension = [
  EditorView.domEventHandlers({
    copy: () => void (copying = true),
    cut: () => void (copying = false),
    dragstart: () => void (copying = false),
  }),
  EditorView.clipboardOutputFilter.of((text, state) => (copying ? withoutMetadata(text, state) : text)),
];

const replaced = Decoration.replace({ block: true });
const decorations = EditorView.decorations.compute([blocksField, showMetadata, "selection"], (state) =>
  Decoration.set(hiddenBlocks(state).map(({ from, to }) => replaced.range(from, to))),
);

const atom = new (class extends RangeValue {})();
/** Takes in the line breaks on both sides, so one keypress goes from the line above to the line below. */
const atomic = EditorView.atomicRanges.of(({ state }) =>
  RangeSet.of(
    hiddenBlocks(state).map(({ from, to }) => atom.range(Math.max(0, from - 1), Math.min(state.doc.length, to + 1))),
  ),
);

/** Needs `scriptField`. */
export const metadata: Extension = [showMetadata, blocksField, decorations, atomic, guard, searchOutside, clipboard];
