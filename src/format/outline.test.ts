import { expect, test } from "vitest";
import { nestingDepths, outline, type OutlineItem } from "./outline";
import { parse } from "./parse";

const names = (items: OutlineItem[]): unknown[] => {
  return items.map(({ node, children }) => {
    return children.length ? [node.heading.name.value, names(children)] : node.heading.name.value;
  });
};

test("more #s hold fewer", () => {
  const script = parse("# Before\n### Day\n## Morning\n# Open\n# Buy\n## Noon\n# Eat\n### Night\n# Sleep");
  expect(names(outline(script))).toEqual([
    "Before",
    ["Day", [["Morning", ["Open", "Buy"]], ["Noon", ["Eat"]]]],
    ["Night", ["Sleep"]],
  ]);
});

test("a bar stops at its node's last line with text", () => {
  const text = "// Top\n## Day\n\n# Open\nMa: Hi\n\nMa: Bye\n\n# Buy\nMa: Yes\n\n## Night\nMa: Zzz\n";
  const lines = text.split("\n");
  expect(nestingDepths(outline(parse(text)), lines)).toEqual([0, 0, 1, 1, 2, 2, 2, 1, 1, 2, 0, 0, 1, 0]);
});
