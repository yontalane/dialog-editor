import { expect, test } from "vitest";
import { createEditorState } from "./setup";

test("a file with mixed line endings keeps every one of them", () => {
  const text = "# A\r\nMa: Hi\nMa: Bye\r";
  const state = createEditorState(text, true);
  const edited = state.update({ changes: { from: 0, insert: "# Zero\n" } }).state;
  expect(edited.doc.toString()).toBe("# Zero\n" + text);
});
