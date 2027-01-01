import { expect, test } from "vitest";
import { decode } from "../project/textFormat";
import { check } from "./checks";
import { corpus, expected } from "./corpus";
import { parse } from "./parse";

/** Each problem as its kind, its line's number and the text it underlines. */
function problems(source: string) {
  return check(parse(source)).map(({ kind, number, from, to }) => [kind, number, source.slice(from, to)]);
}

const messages = (source: string) => check(parse(source)).map(({ message }) => message);

test.each(["whole-script", "empty", "only-comments", "start-empty"])("%s has no problems", (name) => {
  expect(check(parse(corpus.get(name)!))).toEqual([]);
});

test.each([...corpus])("%s: reports the lines Dialog drops, in order with the rest", (name, source) => {
  const found = check(parse(source));
  const dropped = found.filter(({ kind }) => kind === "droppedLine").map(({ number, message }) => ({ number, message }));
  expect(dropped).toEqual(
    expected.get(name)!.warnings.map(({ line, reason }) => ({
      number: line,
      message: `Dialog skips this line because ${reason}.`,
    })),
  );
  expect(found.map(({ from }) => from)).toEqual(found.map(({ from }) => from).sort((a, b) => a - b));
});

test("links to missing nodes, in every kind of line", () => {
  const source = `==> Z1
# A
Ma: Hi
- Yes => Z2
?: Go? && No => A && Yes => Z3
COUNT > 1 => Z4
IF: x = 1 => Z5
IFF: F = 1 => Z6
=> Z7`;
  expect(problems(source)).toEqual(
    [1, 4, 5, 6, 7, 8, 9].map((number, i) => ["missingNode", number, `Z${i + 1}`]),
  );
});

test("a missing node's message gives its level, and where the name is instead", () => {
  expect(messages("# A\n=> B\n=> ##A\n=> ###B")).toEqual([
    "There's no node named “B”. Dialog goes on to the next line instead.",
    "There's no level 2 node named “A”, only one at level 1. Dialog goes on to the next line instead.",
    "There's no level 3 node named “B”. Dialog goes on to the next line instead.",
  ]);
  expect(messages("==> B\n# A\nMa: Hi")).toEqual([
    "There's no node named “B”. Dialog starts at the first node instead.",
  ]);
});

test("a blank link isn't a missing node", () => {
  expect(problems("==>\n# A\nMa: Hi\n- Yes =>\nIF: x = 1 =>")).toEqual([]);
});

test("a second node with the same name and level, which isn't called unreachable too", () => {
  const source = "# A\n=> ##A\n## A\nMa: Hi\n#  A \nMa: Hi";
  expect(problems(source)).toEqual([["duplicateNode", 5, "#  A"]]);
  expect(messages(source)).toEqual(["There's already a level 1 node named “A”, on line 1. Links go to that one."]);
});

test("nodes that nothing leads to, or only each other", () => {
  expect(problems("# A\nMa: Hi\n# B\n=> C\n# C\n=> B")).toEqual([
    ["unreachableNode", 3, "# B"],
    ["unreachableNode", 5, "# C"],
  ]);
});

test("an empty node that nothing leads to is only a title", () => {
  expect(problems("==> A\n## Morning\n# A\nMa: Hi")).toEqual([]);
});

test("every empty node at the end", () => {
  expect(problems("# A\n=> C\n# B\n// Note\n# C\nOops")).toEqual([
    ["emptyEndNode", 3, "# B"],
    ["emptyEndNode", 5, "# C"],
    ["droppedLine", 6, "Oops"],
  ]);
  expect(problems("#")).toEqual([["emptyEndNode", 1, "#"]]);
});

test.each(["=> A", "SET: x = 1", "SET COUNT: 1", "ADD COUNT: 1", "DO: F", "IF: x = 1 => A", "IFF: F = 1 => A", "COUNT > 1 => A", "?: Go? && Yes => A", "EXIT"])(
  "responses after %s, once for the list",
  (line) => {
    expect(problems(`# A\n${line}\n- Yes => A\n- No => A`)).toEqual([["misplacedResponses", 3, "- Yes => A"]]);
  },
);

test("responses after a dropped line go to an earlier one", () => {
  const source = "# A\nMa: Hi\n- Yes => A\n// Note\nOops\n\n- No => A\n- Maybe => A";
  expect(problems(source)).toEqual([
    ["droppedLine", 5, "Oops"],
    ["misplacedResponses", 7, "- No => A"],
  ]);
  expect(messages(source)[1]).toBe("Dialog skips line 5, so this response belongs to line 2.");
});

test("a comment after the dropped line makes no difference", () => {
  expect(problems("# A\nMa: Hi\nOops\n// Note\n- Yes => A")).toEqual([
    ["droppedLine", 3, "Oops"],
    ["misplacedResponses", 5, "- Yes => A"],
  ]);
});

test("responses after a dropped line that nobody would see anyway are reported once", () => {
  expect(problems("# A\nSET: x = 1\nOops\n- Yes => A")).toEqual([
    ["droppedLine", 3, "Oops"],
    ["misplacedResponses", 4, "- Yes => A"],
  ]);
});

test("responses can come after comments, and after a line builder", () => {
  expect(problems("# A\nMa: Hi\n// Note\n//@ Note\n\n- Yes => A\n// Note\n- No => A\nLINE: F\n- Yes => A")).toEqual([]);
});

test("a file whose only line endings are \\r", () => {
  const { text, format } = decode(corpus.get("line-endings-cr")!);
  expect(check(parse(text), format.lineEnding)[0]).toMatchObject({ kind: "lineEndings", number: 1, from: 0 });
  for (const ending of ["\n", "\r\n", null]) {
    expect(check(parse(text), ending).filter(({ kind }) => kind === "lineEndings")).toEqual([]);
  }
});
