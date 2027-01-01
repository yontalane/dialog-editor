/** What makes CodeMirror know Dialog scripts: the parsed tree, its colors and its checks. */
import { type Diagnostic, linter } from "@codemirror/lint";
import { type EditorState, type Extension, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, GutterMarker, gutterLineClass } from "@codemirror/view";
import { check, type ProblemKind } from "../format/checks";
import { nestingDepths, outline } from "../format/outline";
import { parse } from "../format/parse";
import type { Script } from "../format/tree";
import { tokenize } from "./tokens";

/** The editor's text, parsed. Read it with `state.field(scriptField)`. */
export const scriptField = StateField.define<Script>({
  create: (state) => parse(state.doc.toString()),
  update: (script, transaction) => (transaction.docChanged ? parse(transaction.newDoc.toString()) : script),
});

const SEVERITY: Record<ProblemKind, Diagnostic["severity"]> = {
  droppedLine: "error",
  missingNode: "error",
  lineEndings: "error",
  duplicateNode: "warning",
  emptyEndNode: "warning",
  misplacedResponses: "warning",
  // Game code can still start in the node or jump to it.
  unreachableNode: "info",
};

/** The checks' results, as CodeMirror underlines them. `lineEnding` is the file's own. */
export function diagnose(state: EditorState, lineEnding: string | null): Diagnostic[] {
  return check(state.field(scriptField), lineEnding).map(({ kind, from, to, message }) => {
    return { from, to, message, severity: SEVERITY[kind] };
  });
}

/** Where a heading comes straight after another node's text, it gets some room above. */
function needsGap(state: EditorState, number: number): boolean {
  if (number === 1) return false;
  const before = state.doc.line(number - 1).text.trim();
  return before !== "" && !before.startsWith("#");
}

function decorate(state: EditorState): DecorationSet {
  const script = state.field(scriptField);
  const text = state.doc.toString();
  const depths = nestingDepths(outline(script), text.split("\n"));
  const levels = new Map(script.nodes.map(({ heading }) => [heading.number, Math.min(heading.level, 3)]));

  // A line's decoration, for its heading style and the bars of the nodes it's in.
  const lines = depths.flatMap((depth, i) => {
    const number = i + 1;
    const level = levels.get(number);
    if (!depth && !level) return [];
    const classes = [
      depth && "cm-nested",
      level && `cm-heading cm-heading-${level}`,
      level && needsGap(state, number) && "cm-gap",
    ];
    const decoration = Decoration.line({
      class: classes.filter(Boolean).join(" "),
      attributes: depth ? { style: `--depth: ${depth}` } : undefined,
    });
    return [decoration.range(state.doc.line(number).from)];
  });
  const marks = tokenize(script, text).map(({ kind, from, to }) => Decoration.mark({ class: `tok-${kind}` }).range(from, to));
  // A line's decoration sorts before a mark that starts at the same place.
  return Decoration.set([...lines, ...marks], true);
}

/** The line numbers of headings with room above move down with their text. */
const gapMarker = new (class extends GutterMarker {
  elementClass = "cm-gap";
})();

function gutterGaps(state: EditorState) {
  const builder = new RangeSetBuilder<GutterMarker>();
  for (const { heading } of state.field(scriptField).nodes) {
    if (!needsGap(state, heading.number)) continue;
    const { from } = state.doc.line(heading.number);
    builder.add(from, from, gapMarker);
  }
  return builder.finish();
}

export function dialogLanguage(lineEnding: string | null): Extension {
  return [
    scriptField,
    EditorView.decorations.compute([scriptField], decorate),
    gutterLineClass.compute([scriptField], gutterGaps),
    linter((view) => diagnose(view.state, lineEnding), { delay: 300 }),
  ];
}
