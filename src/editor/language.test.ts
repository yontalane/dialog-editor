import { expect, test } from "vitest";
import { diagnose } from "./language";
import { scriptField } from "./script";
import { createEditorState } from "./setup";

test("the checks' results follow the text", () => {
  const state = createEditorState("# A\n=> B", "\n");
  expect(diagnose(state, "\n")).toMatchObject([{ from: 7, to: 8, severity: "error" }]);

  const fixed = state.update({ changes: { from: 8, insert: "\n# B\nMa: Hi" } }).state;
  expect(fixed.field(scriptField).nodes).toHaveLength(2);
  expect(diagnose(fixed, "\n")).toEqual([]);
});
