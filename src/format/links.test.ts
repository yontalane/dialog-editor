import { expect, test } from "vitest";
import { findReachable, findStart, indexNodes } from "./links";
import { parse } from "./parse";

/** The line number of the node a link finds. */
function find(source: string, link: string) {
  return indexNodes(parse(source).nodes)(link)?.heading.number;
}

/** The names of the nodes a conversation can reach, in the order of the file. */
function reach(source: string) {
  const script = parse(source);
  const reached = findReachable(script, indexNodes(script.nodes));
  return script.nodes.filter((node) => reached.has(node)).map(({ heading }) => heading.name.value);
}

test("a link with no #s finds the node with the fewest", () => {
  expect(find("### A\n## A\n# B\n# A", "A")).toBe(4);
  expect(find("### A\n## A\n# B", "A")).toBe(2);
});

test("a link with #s finds only that level", () => {
  expect(find("# A\n## A", "##A")).toBe(2);
  expect(find("# A\n## A", "##  A")).toBe(2);
  expect(find("# A\n## A", "#A")).toBe(1);
  expect(find("# A\n## A", "###A")).toBeUndefined();
});

test("the first of two nodes at a level is found, and case counts", () => {
  expect(find("## A\n## A", "A")).toBe(1);
  expect(find("## A\n## A", "##A")).toBe(1);
  expect(find("# Shop", "shop")).toBeUndefined();
});

test("a node with no name is found by its #s", () => {
  expect(find("# A\n##", "##")).toBe(2);
});

test("starts at the start line's node, or the first one", () => {
  const start = (source: string) => {
    const script = parse(source);
    return findStart(script, indexNodes(script.nodes))?.heading.name.value;
  };
  expect(start("==> B\n# A\n# B")).toBe("B");
  expect(start("==> C\n# A\n# B")).toBe("A");
  expect(start("# A\n# B")).toBe("A");
  expect(start("// Nothing")).toBeUndefined();
});

test("with no start line, Dialog starts at a node with no name", () => {
  const script = parse("# A\nMa: Hi\n#\nMa: Hello");
  expect(findStart(script, indexNodes(script.nodes))).toBe(script.nodes[1]);
});

test("a node with lines doesn't lead to the next one, and an empty node does", () => {
  expect(reach("# A\nMa: Hi\n# B\nMa: Hi")).toEqual(["A"]);
  expect(reach("# A\n// Note\n# B\n# C\nMa: Hi\n# D")).toEqual(["A", "B", "C"]);
});

test.each([
  ["a link", "=> B"],
  ["a response", "Ma: Hi\n- Yes => B"],
  ["a query's answer", "?: Go? && No => A && Yes => B"],
  ["a count", "COUNT > 1 => B"],
  ["a variable", "IF: x = 1 => B"],
  ["a function", "IFF: F = 1 => B"],
  ["a built line's response", "LINE: F\n- Yes => B"],
])("%s leads to its node", (_, line) => {
  expect(reach(`# A\n${line}\n# B\nMa: Hi`)).toEqual(["A", "B"]);
});

test("links in a circle end", () => {
  expect(reach("# A\n=> B\n# B\n=> A")).toEqual(["A", "B"]);
});

test.each([
  ["a link", "=> A"],
  ["an exit", "EXIT"],
  ["responses that all lead somewhere", "Ma: Hi\n- Yes => A\n- No => A"],
  ["a query whose answers all lead somewhere", "?: Go? && No => A && Yes => A"],
])("nothing gets past %s", (_, line) => {
  expect(reach(`# A\n${line}\n=> B\n# B\nMa: Hi`)).toEqual(["A"]);
});

test.each([
  ["a line with no responses", "Ma: Hi"],
  ["a link that finds nothing", "=> C"],
  ["a test", "IF: x = 1 => A"],
  ["a response that finds nothing", "Ma: Hi\n- Yes => A\n- No => C"],
  ["a blank response", "Ma: Hi\n- Yes => A\n- No =>"],
  ["a query with no prompt", "?: && No => A"],
  ["responses nobody sees", "SET: x = 1\n- Yes => A"],
  ["an exit that a built line can replace", "LINE: F\nEXIT"],
  ["responses that a built line can replace", "LINE: F\nMa: Hi\n- Yes => A"],
])("the conversation can get past %s", (_, line) => {
  expect(reach(`# A\n${line}\n=> B\n# B\nMa: Hi`)).toEqual(["A", "B"]);
});

test("a built line keeps the link of the line it replaces", () => {
  expect(reach("# A\nLINE: F\n=> A\n=> B\n# B\nMa: Hi")).toEqual(["A"]);
});

test("a blank response doesn't find a node with no name", () => {
  expect(reach("==> A\n# A\nMa: Hi\n- Yes =>\n#\nMa: Hi")).toEqual(["A"]);
});

test("responses nobody sees lead nowhere", () => {
  expect(reach("# A\nSET: x = 1\n- Yes => B\n# B\nMa: Hi")).toEqual(["A"]);
});
