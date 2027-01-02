import { isolateHistory } from "@codemirror/commands";
import type { EditorState, Text, TransactionSpec } from "@codemirror/state";

/**
 * Turns the document into `text` by changing only the part that differs, so
 * that the cursor and the scroll position stay with the lines they're on. It's
 * one step to undo.
 */
export function replaceText(state: EditorState, text: Text): TransactionSpec {
  const before = state.doc.toString();
  const after = text.toString();
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return {
    changes: { from: start, to: before.length - end, insert: text.slice(start, after.length - end) },
    annotations: isolateHistory.of("full"),
    // The rules for hidden lines are about typing. This text is to go in as it is.
    filter: false,
  };
}
