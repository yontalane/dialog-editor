import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import type { TextFormat } from "../project/textFormat";
import { dialogLanguage } from "./language";
import { startOutsideMetadata } from "./metadata";

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--text)", backgroundColor: "var(--background)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--editor-font)", fontSize: "var(--editor-size)", lineHeight: "1.6" },
  ".cm-content": { padding: "12px 0", caretColor: "var(--accent)" },
  ".cm-line": { padding: "0 16px" },
  // One thin bar for each node a line is in, and the text indented past them.
  ".cm-line.cm-nested": {
    paddingLeft: "calc(16px + var(--depth) * var(--indent))",
    backgroundImage: "repeating-linear-gradient(to right, var(--bar) 0 1px, transparent 1px var(--indent))",
    backgroundSize: "calc(var(--depth) * var(--indent)) 100%",
    backgroundPosition: "18px 0",
    backgroundRepeat: "no-repeat",
  },
  ".cm-line.cm-gap, .cm-gutterElement.cm-gap": { paddingTop: "10px" },
  ".cm-cursor": { borderLeft: "2px solid var(--accent)" },
  ".cm-gutters": { color: "var(--faint)", backgroundColor: "var(--background)", border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { paddingLeft: "16px" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--active-line)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--selection)",
  },
  ".cm-selectionMatch, .cm-searchMatch": { backgroundColor: "var(--match)" },
  ".cm-searchMatch-selected": { outline: "1px solid var(--accent)" },
  ".cm-panels": { color: "var(--text)", backgroundColor: "var(--sidebar)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": { fontFamily: "var(--ui-font)" },
  ".cm-textfield": { color: "var(--text)", backgroundColor: "var(--background)", border: "1px solid var(--border)" },
  ".cm-button": {
    color: "var(--text)",
    backgroundColor: "var(--background)",
    backgroundImage: "none",
    border: "1px solid var(--border)",
    borderRadius: "4px",
  },
  ".cm-heading": { fontWeight: "bold" },
  ".cm-heading-1": { fontSize: "1.05em" },
  ".cm-heading-2": { fontSize: "1.18em" },
  ".cm-heading-3": { fontSize: "1.32em" },
  ".tok-comment, .tok-metadata": { color: "var(--syntax-comment)", fontStyle: "italic" },
  ".tok-dropped, .tok-join, .tok-punctuation": { color: "var(--faint)" },
  ".tok-heading": { color: "var(--syntax-heading)" },
  ".tok-keyword": { color: "var(--syntax-keyword)", fontWeight: "bold" },
  ".tok-speaker": { color: "var(--syntax-speaker)", fontWeight: "bold" },
  ".tok-key, .tok-tag": { color: "var(--syntax-key)" },
  ".tok-value": { color: "var(--syntax-value)" },
  ".tok-link": { color: "var(--syntax-link)" },
  ".tok-variable": { color: "var(--syntax-variable)" },
  ".tok-function": { color: "var(--syntax-function)" },
  ".tok-operator": { color: "var(--syntax-keyword)" },
  ".tok-inline": { color: "var(--syntax-inline)", backgroundColor: "var(--syntax-inline-background)" },
  ".cm-tooltip": {
    color: "var(--text)",
    backgroundColor: "var(--sidebar)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    overflow: "hidden",
  },
  // CodeMirror draws its underlines with a data: image, which the app's CSP blocks.
  ".cm-lintRange": {
    backgroundImage: "none",
    paddingBottom: "0",
    textDecorationLine: "underline",
    textDecorationStyle: "wavy",
    textDecorationThickness: "1px",
    textUnderlineOffset: "3px",
    textDecorationSkipInk: "none",
  },
  ".cm-lintRange-error": { textDecorationColor: "#e5341f" },
  ".cm-lintRange-warning": { textDecorationColor: "#d99000" },
  ".cm-lintRange-info": { textDecorationColor: "#8a949c" },
  ".cm-diagnostic": { maxWidth: "420px", padding: "6px 10px", fontFamily: "var(--ui-font)" },
});

const extensions: Extension = [
  lineNumbers(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  highlightActiveLine(),
  highlightActiveLineGutter(),
  highlightSelectionMatches(),
  search(),
  EditorView.lineWrapping,
  keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap, indentWithTab]),
  theme,
];

/** For a file that mixes line endings: its `\r`s are text, and none are added. */
const keepCarriageReturns: Extension = [
  EditorState.lineSeparator.of("\n"),
  EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, "\n")),
];

/** `lineEnding` is the file's own, or `null` if it mixes them. */
export function createEditorState(text: string, lineEnding: TextFormat["lineEnding"]): EditorState {
  const shared = [extensions, dialogLanguage(lineEnding)];
  const state = EditorState.create({
    doc: text,
    extensions: lineEnding === null ? [shared, keepCarriageReturns] : shared,
  });
  return startOutsideMetadata(state);
}
