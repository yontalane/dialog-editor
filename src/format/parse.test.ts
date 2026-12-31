import { expect, test } from "vitest";
import { parse } from "./parse";
import type { DroppedLine, Line, Piece, Range, Script } from "./tree";

const scripts = import.meta.glob<string>("../../corpus/scripts/*.txt", { query: "?raw", import: "default", eager: true });
const corpus = Object.entries(scripts).map(([path, text]): [string, string] => [
  path.split("/").at(-1)!,
  text.replace(/^\uFEFF/, ""),
]);

function isRange(value: unknown): value is Range {
  return typeof value === "object" && value !== null && "from" in value;
}

/** Every range inside a line, with the name of the field that holds it. A line's responses are left out: they're lines too. */
function rangesIn(value: object, name = ""): [string, Range | Piece][] {
  return Object.entries(value).flatMap(([key, child]) => {
    if (key === "responses" || typeof child !== "object" || child === null) return [];
    const field = Array.isArray(value) ? name : key;
    return [...(isRange(child) ? [[field, child] as [string, Range]] : []), ...rangesIn(child, field)];
  });
}

/** The text in a range, without what joins lines together. */
function textAt(source: string, { from, to }: Range, joins: Range[]): string {
  let text = "";
  for (const join of joins) {
    if (join.to <= from || join.from >= to) continue;
    text += source.slice(from, join.from);
    from = join.to;
  }
  return text + source.slice(from, to);
}

/** A line in the first node, and a function that gives the text a piece came from. */
function parseOne(text: string) {
  const source = `# A\n${text}`;
  return { line: parse(source).nodes[0].lines[0], at: ({ from, to }: Range) => source.slice(from, to) };
}

/** A line's fields with each piece as its value alone. */
function values(line: Line): unknown {
  const simplify = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(simplify);
    if (typeof value !== "object" || value === null) return value;
    if ("value" in value && typeof value.value === "string") return value.value;
    const fields = Object.entries(value).filter(([key]) => !["from", "to", "number", "keyword", "responses"].includes(key));
    return Object.fromEntries(fields.map(([key, field]) => [key, simplify(field)]));
  };
  return simplify(line);
}

test("there are corpus scripts to check", () => {
  expect(corpus.length).toBeGreaterThan(20);
});

test.each(corpus)("%s: each value is the text at its position", (_, source) => {
  const { lines, joins } = parse(source);
  for (const line of lines) {
    for (const [field, range] of rangesIn(line)) {
      expect(range.from).toBeGreaterThanOrEqual(line.from);
      expect(range.to).toBeGreaterThanOrEqual(range.from);
      expect(range.to).toBeLessThanOrEqual(line.to);
      if (!("value" in range)) continue;

      const text = textAt(source, range, joins);
      if (line.kind === "spoken" && field === "text") expect(text.replaceAll("|:", "\n") || " ").toBe(range.value);
      else if (line.kind === "spoken" && field === "portrait" && !text && range.value) {
        expect(range.value).toBe(line.speaker.value);
      } else if (line.kind === "count" && field === "test") expect(text.replaceAll(" ", "")).toBe(range.value);
      else if (line.kind === "setCount" || line.kind === "addCount") expect(text.replace(/[=:]/g, "")).toBe(range.value);
      else if (line.kind === "query" && field === "prompt" && line.settings && line.settings.from < range.to) {
        const { from, to } = line.settings;
        const parts = from < range.from ? [range] : [{ from: range.from, to: from }, { from: to, to: range.to }];
        expect(parts.map((part) => textAt(source, part, joins)).join("")).toBe(range.value);
      } else expect(text).toBe(range.value);
    }
  }
});

test.each(corpus)("%s: lines and nodes cover the script in order", (_, source) => {
  const { lines, nodes, joins }: Script = parse(source);
  let end = 0;
  for (const line of lines) {
    expect(textAt(source, { from: end, to: line.from }, joins)).toMatch(/^[\s\x85]*$/);
    expect(source.slice(0, line.from).split("\n").length).toBe(line.number);
    end = line.to;
  }
  expect(textAt(source, { from: end, to: source.length }, joins)).toMatch(/^[\s\x85]*$/);

  nodes.forEach((node, i) => {
    expect(node.from).toBe(node.heading.from);
    expect(node.to).toBe(nodes[i + 1]?.from ?? source.length);
  });
  const firstHeading = lines.findIndex(({ kind }) => kind === "heading");
  const inNodes = nodes.flatMap(({ heading, lines }) => [heading, ...lines]);
  expect(inNodes).toEqual(firstHeading === -1 ? [] : lines.slice(firstHeading));
});

test.each<[string, object]>([
  ["// Hi", { kind: "comment", text: "// Hi" }],
  ["//@ pos: 1, 2", { kind: "metadata", text: "pos: 1, 2" }],
  ["## B", { kind: "heading", level: 2, name: "B" }],
  ["Ma: Hi|:there", { kind: "spoken", speaker: "Ma", display: null, text: "Hi\nthere" }],
  ["\\Do: Re", { kind: "spoken", speaker: "Do", display: null, text: "Re" }],
  ["Ma:", { kind: "spoken", speaker: "Ma", display: null, text: " " }],
  ["=> ##B", { kind: "link", link: "##B" }],
  ["COUNT > 2 => B", { kind: "count", test: ">2", link: "B" }],
  ["SET COUNT = 2", { kind: "setCount", value: "2" }],
  ["AddCount: 2", { kind: "addCount", value: "2" }],
  ["SET: a = 2", { kind: "set", variable: "a", value: "2" }],
  ["IF: a >= 2 => B", { kind: "if", variable: "a", operator: ">=", value: "2", link: "B" }],
  ["IFF: F, x = 1 = 2 => B", { kind: "ifFunction", function: "F", parameter: "x = 1", operator: "=", value: "2", link: "B" }],
  ["IF FUNC: F = <b> => B", { kind: "ifFunction", function: "F", parameter: null, operator: "=", value: "<b>", link: "B" }],
  ["DO: F, 1, 2", { kind: "do", function: "F", parameter: "1, 2" }],
  ["!: F", { kind: "do", function: "F", parameter: null }],
  ["LINE: F", { kind: "line", function: "F" }],
  ["exit", { kind: "exit" }],
  ["Exit now", { kind: "dropped", text: "Exit now", reason: expect.stringContaining("needs a colon") }],
  ["SET: a", { kind: "dropped", text: "SET: a", reason: expect.stringContaining("isn't in that keyword's form") }],
  ["- Hi => B", { kind: "dropped", text: "- Hi => B", reason: expect.stringContaining("must follow a line") }],
  ["==> B", { kind: "dropped", text: "==> B", reason: expect.stringContaining("before the first node") }],
])("reads %s", (text, expected) => {
  expect(values(parse(`# A\n${text}`).lines[1])).toEqual(expected);
});

test("reads a spoken line's display data", () => {
  const { line, at } = parseOne("Ma [Portrait = Ma Happy, Mood = Glad, Typing Loop = Tick]: Hi");
  if (line.kind !== "spoken" || !line.display) throw new Error();
  expect(at(line.display)).toBe("[Portrait = Ma Happy, Mood = Glad, Typing Loop = Tick]");
  expect(line.display.entries.map(({ key }) => at(key))).toEqual(["Portrait", "Mood", "Typing Loop"]);
  expect(at(line.display.portrait!)).toBe("Ma Happy");
  expect(at(line.display.typingLoop!)).toBe("Tick");
  expect(line.display.sound).toBeNull();
});

test("an empty bracket's portrait is the speaker, placed between the brackets", () => {
  const { line } = parseOne("Ma []: Hi");
  expect(line).toMatchObject({ display: { from: 7, to: 9, portrait: { from: 8, to: 8, value: "Ma" } } });
});

test("reads a query", () => {
  const { line, at } = parseOne("?: Which [select = 1] roll? || Warm. && Rye => B && Poppy => ##C");
  if (line.kind !== "query") throw new Error();
  expect(at(line.keyword)).toBe("?:");
  expect(line.prompt.value).toBe("Which  roll?");
  expect(at(line.prompt)).toBe("Which [select = 1] roll?");
  expect(at(line.settings!)).toBe("[select = 1]");
  expect(line.description!.value).toBe("Warm.");
  expect(line.answers.map(({ text, link }) => [at(text), at(link)])).toEqual([["Rye", "B"], ["Poppy", "##C"]]);
  expect(line.initialSelection).toBe(1);
});

test("a random start needs two answers", () => {
  expect(parseOne("?: Which? [select = ?] && Rye => B && Poppy => C").line).toMatchObject({ initialSelection: "random" });
  expect(parseOne("?: Which? [select = ?] && Rye => B").line).toMatchObject({ initialSelection: 0 });
});

test("responses belong to the line before them, past comments and dropped lines", () => {
  const { nodes } = parse("# A\nMa: Hi\n- One => A\n// Note\nOops\n- Two => A\n=> A\n- Three => A\n");
  const [spoken, one, , , two, link, three] = nodes[0].lines;
  expect(spoken).toMatchObject({ kind: "spoken", responses: [one, two] });
  expect(link).toMatchObject({ kind: "link", responses: [three] });
});

test("the last start line before a node counts", () => {
  expect(parse("==> A\n==> B\n# A\n==> C").start?.link.value).toBe("B");
  expect(parse("# A").start).toBeNull();
});

test("a joined line keeps its positions on every line it's made of", () => {
  const source = "# A\nIF: rolls\r\n  -- = 2\n--\n-- => Joi\n--ned\nOops";
  const { lines, joins } = parse(source);
  const [, line, oops] = lines;
  expect(line).toMatchObject({ kind: "if", number: 2, to: source.indexOf("\nOops") });
  if (line.kind !== "if") throw new Error();
  expect(source.slice(line.value.from, line.value.to)).toBe("2");
  expect(line.link.value).toBe("Joined");
  expect(source.slice(line.link.from, line.link.to)).toBe("Joi\n--ned");
  expect(joins.map(({ from, to }) => source.slice(from, to))).toEqual(["\r\n  --", "\n--\n--", "\n--"]);
  expect(oops as DroppedLine).toMatchObject({ kind: "dropped", number: 7 });
});

test("a line can become a joined one through the line joined to it", () => {
  const source = "Top\n-\n---=> A";
  const { lines, joins } = parse(`# A\n${source}`);
  expect(lines[1]).toMatchObject({ kind: "dropped", text: { value: "Top=> A" } });
  expect(joins.map(({ from, to }) => `# A\n${source}`.slice(from, to))).toEqual(["\n-\n---"]);
});
