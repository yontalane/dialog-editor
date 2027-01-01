import { deleteCharBackward, deleteCharForward, insertNewlineAndIndent, selectAll } from "@codemirror/commands";
import { findNext, replaceAll, SearchQuery, setSearchQuery } from "@codemirror/search";
import type { Transaction, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { hiddenBlocks, setShowMetadata, withoutMetadata } from "./metadata";
import { createEditorState } from "./setup";

/**
 * As much of an editor view as commands need, without a page. It's an
 * `EditorView` to `instanceof`, which is what makes deleting skip hidden lines.
 */
function editor(text: string, cursor?: number): EditorView {
  let state = createEditorState(text, "\n");
  if (cursor !== undefined) state = state.update({ selection: { anchor: cursor } }).state;
  return Object.create(EditorView.prototype, {
    state: { get: () => state },
    dispatch: {
      value: (spec: Transaction | TransactionSpec) => {
        state = "startState" in spec ? spec.state : state.update(spec).state;
      },
    },
    // There's no search panel to look for.
    plugin: { value: () => null },
  });
}

const head = (view: EditorView) => view.state.selection.main.head;
const text = (view: EditorView) => view.state.doc.toString();

const NODE = "# A\n//@ pos: 1, 2\n//@ color: blue\nMa: Hi";
const HEADING_END = 3;
const LINE_START = NODE.indexOf("Ma");

test("runs of //@ lines are hidden, and shown by the setting", () => {
  const view = editor(NODE);
  expect(hiddenBlocks(view.state)).toEqual([{ from: 4, to: LINE_START - 1 }]);
  view.dispatch({ effects: setShowMetadata.of(true) });
  expect(hiddenBlocks(view.state)).toEqual([]);
});

test("a script starts with the cursor after a hidden description", () => {
  expect(head(editor("//@ description: d\n# A"))).toBe(19);
});

test("a file of nothing but //@ lines shows them", () => {
  expect(hiddenBlocks(editor("//@ a\n//@ b").state)).toEqual([]);
});

test("the cursor doesn't stop on a hidden line", () => {
  const view = editor(NODE, HEADING_END);
  view.dispatch({ selection: { anchor: 8 } });
  expect(head(view)).toBe(LINE_START);
  view.dispatch({ selection: { anchor: 8 } });
  expect(head(view)).toBe(HEADING_END);
});

test("hiding the lines moves the cursor off them", () => {
  const view = editor(NODE);
  view.dispatch({ effects: setShowMetadata.of(true) });
  view.dispatch({ selection: { anchor: 8 } });
  view.dispatch({ effects: setShowMetadata.of(false) });
  expect(hiddenBlocks(view.state)).toHaveLength(1);
  expect([HEADING_END, LINE_START]).toContain(head(view));
});

test("a //@ line being typed stays in sight until the cursor leaves it", () => {
  const view = editor("# A\n", 4);
  view.dispatch({ changes: { from: 4, insert: "//@ x" }, selection: { anchor: 9 }, userEvent: "input.type" });
  expect(hiddenBlocks(view.state)).toEqual([]);
  view.dispatch({ selection: { anchor: 0 } });
  expect(hiddenBlocks(view.state)).toHaveLength(1);
});

test("Select All takes in hidden lines at the ends of the file", () => {
  const view = editor("//@ d\n# A\n//@ e");
  selectAll(view);
  expect(view.state.selection.main).toMatchObject({ from: 0, to: view.state.doc.length });
});

test("Backspace after hidden lines joins the lines and keeps them", () => {
  const view = editor(NODE, LINE_START);
  deleteCharBackward(view);
  expect(text(view)).toBe("# AMa: Hi\n//@ pos: 1, 2\n//@ color: blue");
  expect(head(view)).toBe(HEADING_END);
});

test("Delete before hidden lines does the same", () => {
  const view = editor(NODE, HEADING_END);
  deleteCharForward(view);
  expect(text(view)).toBe("# AMa: Hi\n//@ pos: 1, 2\n//@ color: blue");
  expect(head(view)).toBe(HEADING_END);
});

test("Backspace on an empty line after hidden lines removes only that line", () => {
  const view = editor("# A\n//@ p\n\nMa: Hi", 10);
  deleteCharBackward(view);
  expect(text(view)).toBe("# A\n//@ p\nMa: Hi");
  expect(head(view)).toBe(HEADING_END);
});

test("Backspace and Delete leave hidden lines at an end of the file alone", () => {
  const top = editor("//@ d\n# A");
  deleteCharBackward(top);
  expect(text(top)).toBe("//@ d\n# A");

  const bottom = editor("# A\n//@ e", 3);
  deleteCharForward(bottom);
  expect(text(bottom)).toBe("# A\n//@ e");
});

test("Enter at the end of a heading starts the line after its hidden lines", () => {
  const view = editor(NODE, HEADING_END);
  insertNewlineAndIndent(view);
  expect(text(view)).toBe("# A\n//@ pos: 1, 2\n//@ color: blue\n\nMa: Hi");
  expect(head(view)).toBe(LINE_START);
});

test("search and Replace All skip hidden lines", () => {
  const view = editor("# Blue\n//@ color: blue\nMa: blue");
  view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "blue", replace: "red" })) });
  findNext(view);
  findNext(view);
  expect(view.state.selection.main.from).toBe(27);
  replaceAll(view);
  expect(text(view)).toBe("# red\n//@ color: blue\nMa: red");
});

test("copied text leaves the hidden lines out", () => {
  const view = editor(NODE);
  expect(withoutMetadata(NODE, view.state)).toBe("# A\nMa: Hi");
  view.dispatch({ effects: setShowMetadata.of(true) });
  expect(withoutMetadata(NODE, view.state)).toBe(NODE);
});
