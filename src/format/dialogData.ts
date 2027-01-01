/**
 * Turns a syntax tree into the `DialogData` that Dialog's `TextDataConverter`
 * makes of the same script, in the form `corpus/expected` holds. The tests use
 * it to check the parser against Dialog's.
 */
import { findFunctionOperator } from "./condition";
import type { Line, Piece, Played, Script } from "./tree";

interface Response {
  text: string;
  link: string;
}

const emptyLine = () => ({
  speaker: "",
  text: "",
  portrait: "",
  typing: "",
  typingLoop: "",
  sound: "",
  voice: "",
  link: "",
  responses: [] as Response[],
  data: "",
  ifDialogCount: "",
  setDialogCount: "",
  addDialogCount: "",
  ifFunction: "",
  ifVar: "",
  elseIf: false,
  endIf: false,
  exit: false,
  setVar: { key: "", value: "" },
  query: { text: "", description: "", responses: [] as Response[], initialSelection: 0 },
  callFunction: "",
  lineBuilderFunction: "",
});
type LineData = ReturnType<typeof emptyLine>;

export type Converted = ReturnType<typeof convert>;

export function convert(script: Script) {
  const randomSelections: { node: number; line: number }[] = [];
  const nodes = script.nodes.map(({ heading, lines }, node) => {
    const data: LineData[] = [];
    for (const line of lines) {
      if (!("responses" in line)) continue;
      if (line.kind === "query" && line.initialSelection === "random") randomSelections.push({ node, line: data.length });
      data.push(...convertLine(line).map((fields) => ({ ...emptyLine(), ...fields })));
      // A line that becomes several keeps its responses on the last.
      data.at(-1)!.responses = line.responses.map(toResponse);
    }
    return { name: heading.name.value, level: heading.level, lines: data, data: "" };
  });
  const warnings = script.lines
    .filter((line): line is Extract<Line, { kind: "dropped" }> => line.kind === "dropped")
    .map(({ number, reason }) => ({ line: number, reason }));
  return {
    data: { start: valueOf(script.start?.link), nodes, windowType: "", data: "" },
    randomSelections,
    warnings,
  };
}

function convertLine(line: Played): Partial<LineData>[] {
  switch (line.kind) {
    case "spoken":
      return [
        {
          speaker: line.speaker.value,
          text: line.text.value,
          portrait: valueOf(line.display?.portrait),
          sound: valueOf(line.display?.sound),
          voice: valueOf(line.display?.voice),
          typing: valueOf(line.display?.typing),
          typingLoop: valueOf(line.display?.typingLoop),
        },
      ];
    case "link":
      return [{ link: line.link.value }];
    case "count":
      return convertIf({ ifDialogCount: line.test.value }, line.link);
    case "if":
      return convertIf({ ifVar: joinTest(line.variable.value, line.operator, line.value) }, line.link);
    case "ifFunction":
      return convertIf({ ifFunction: joinTest(joinCall(line), line.operator, line.value) }, line.link);
    case "setCount":
      return [{ setDialogCount: line.value.value }];
    case "addCount":
      return [{ addDialogCount: line.value.value }];
    case "set":
      return [{ setVar: { key: line.variable.value, value: line.value.value } }];
    case "do":
      return [{ callFunction: joinCall(line) }];
    case "line":
      return [{ lineBuilderFunction: line.function.value }];
    case "exit":
      return [{ exit: true }];
    case "query":
      return [
        {
          query: {
            text: line.prompt.value,
            description: valueOf(line.description),
            responses: line.answers.map(toResponse),
            initialSelection: line.initialSelection === "random" ? 0 : line.initialSelection,
          },
        },
      ];
  }
}

function convertIf(test: Partial<LineData>, link: Piece): Partial<LineData>[] {
  return [test, { link: link.value }, { endIf: true }];
}

function joinCall(call: { function: Piece; parameter: Piece | null }): string {
  return `${call.function.value}::${valueOf(call.parameter)}`;
}

/** Dialog stores a test with no spaces around its operator, except one before it where the test would otherwise split elsewhere. */
function joinTest(left: string, { value: operator }: Piece, { value: right }: Piece): string {
  const joined = left + operator + right;
  if (!/[=!<>]$/.test(left)) return joined;

  // Dialog reads both kinds of test back by the function rule here, and drops the space it adds.
  const found = findFunctionOperator(joined);
  const readBack = found && joined.slice(0, found.from).replace(/([=!<>]) $/, "$1");
  return readBack === left ? joined : `${left} ${operator}${right}`;
}

function toResponse({ text, link }: { text: Piece; link: Piece }): Response {
  return { text: text.value, link: link.value };
}

function valueOf(piece: Piece | null | undefined): string {
  return piece?.value ?? "";
}
