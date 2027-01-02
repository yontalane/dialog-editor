import { history, undo } from "@codemirror/commands";
import { EditorState, Text } from "@codemirror/state";
import { expect, test } from "vitest";
import { replaceText } from "./replace";
import { createEditorState } from "./setup";

const text = (string: string) => Text.of(string.split("\n"));

test.each([
  ["# A\nMa: Hi\n", "# A\nMa: Hello\n"],
  ["aaa", "aa"],
  ["aa", "aaaa"],
  ["", "# A"],
  ["# A", ""],
  ["same", "same"],
  ["# A", "# A\n//@ pos: 1, 2"],
  ["# A\n//@ pos: 1, 2\nMa: Hi", "# A\n\n//@ pos: 1, 2\nMa: Hi"],
])("%j becomes %j", (before, after) => {
  const state = createEditorState(before, "\n");
  expect(state.update(replaceText(state, text(after))).state.doc.toString()).toBe(after);
});

test("a mixed file's carriage returns stay", () => {
  const state = createEditorState("a\r\nb\n", null);
  expect(state.update(replaceText(state, text("a\r\nc\r\n"))).state.doc.toString()).toBe("a\r\nc\r\n");
});

test("the cursor stays with its text", () => {
  const state = EditorState.create({ doc: "one\ntwo\nthree", selection: { anchor: 9 } });
  const { selection } = state.update(replaceText(state, text("one\nand\ntwo\nthree"))).state;
  expect(selection.main.head).toBe(13);
});

test("undo brings the old text back in one step, apart from earlier typing", () => {
  let state = EditorState.create({ doc: "a", extensions: history() });
  state = state.update({ changes: { from: 1, insert: "b" }, userEvent: "input.type" }).state;
  state = state.update(replaceText(state, text("xyz"))).state;
  undo({ state, dispatch: (transaction) => (state = transaction.state) });
  expect(state.doc.toString()).toBe("ab");
});
