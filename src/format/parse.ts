import { findFunctionOperator, findVariableOperator } from "./condition";
import { type JoinedLine, leadingSpace, type Segment, Slice, SPACE } from "./slice";
import type { DisplayData, Line, Piece, Played, Range, Script, ScriptNode, Settings, SpokenLine } from "./tree";

/**
 * Reads a script exactly as Dialog's `TextDataConverter` does, down to its
 * oddities: `corpus/` holds scripts that show them. The text shouldn't have a
 * byte order mark, which Unity drops before Dialog sees it.
 */
export function parse(source: string): Script {
  const joinedLines = joinLines(source);
  const script: Script = { start: null, nodes: [], lines: [], joins: joinedLines.flatMap(findJoins) };
  let node: ScriptNode | undefined;
  let played: Played | undefined;

  for (const joinedLine of joinedLines) {
    const text = new Slice(joinedLine).trim();
    if (!text.text) continue;

    const { from, to, number } = joinedLine;
    const line: Line = { from, to, number, ...parseLine(text, node !== undefined, played !== undefined) };
    script.lines.push(line);

    if (line.kind === "heading") {
      if (node) node.to = from;
      node = { from, to: source.length, heading: line, lines: [] };
      script.nodes.push(node);
      played = undefined;
      continue;
    }

    node?.lines.push(line);
    if (line.kind === "start") script.start = line;
    else if (line.kind === "response") played!.responses.push(line);
    else if ("responses" in line) played = line;
  }
  return script;
}

/** Splits the source into lines, with each line that starts with `--` added to the one before it. */
function joinLines(source: string): JoinedLine[] {
  const lines: JoinedLine[] = [];
  let from = 0;
  for (const [i, line] of source.split("\n").entries()) {
    const text = line.replace(/\r+$/, "");
    lines.push({ from, to: from + text.length, number: i + 1, text, segments: [{ at: 0, from }] });
    from += line.length + 1;
  }

  // From the bottom, as Dialog does: a line can start with "--" only once the next one is joined to it.
  const joined: JoinedLine[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const marker = leadingSpace(line.text);
    if (i === 0 || !line.text.startsWith("--", marker)) {
      joined.push(line);
      continue;
    }
    const previous = lines[i - 1];
    const rest = dropStart(line.segments, marker + 2);
    previous.segments.push(...rest.map(({ at, from }) => ({ at: at + previous.text.length, from })));
    previous.text += line.text.slice(marker + 2);
    previous.to = line.to;
  }
  return joined.reverse();
}

function dropStart(segments: Segment[], length: number): Segment[] {
  const first = segments.findLastIndex(({ at }) => at <= length);
  return segments.slice(first).map(({ at, from }, i) => {
    return i === 0 ? { at: 0, from: from + length - at } : { at: at - length, from };
  });
}

function findJoins({ segments }: JoinedLine): Range[] {
  return segments.slice(1).map(({ at, from }, i) => {
    const previous = segments[i];
    return { from: previous.from + at - previous.at, to: from };
  });
}

// Each kind of line, without what every line has.
type Parsed<T = Line> = T extends Line ? Omit<T, "from" | "to" | "number"> : never;

function parseLine(line: Slice, inNode: boolean, canRespond: boolean): Parsed {
  const { text } = line;
  const dropped = (reason: string): Parsed => ({ kind: "dropped", text: line.piece(), reason });

  if (text.startsWith("//@")) return { kind: "metadata", text: line.sub(3).trim().piece() };
  if (text.startsWith("/")) return { kind: "comment", text: line.piece() };
  if (text.startsWith("==>")) {
    if (inNode) return dropped("a start line (==>) must come before the first node");
    return { kind: "start", keyword: line.sub(0, 3).range(), link: line.sub(3).trim().piece() };
  }
  if (text.startsWith("#")) {
    const level = /^#+/.exec(text)![0].length;
    return { kind: "heading", keyword: line.sub(0, level).range(), level, name: line.sub(level).trim().piece() };
  }
  if (!inNode) return dropped("it comes before the first node (#)");

  // A leading backslash is for a speaker whose name looks like a keyword.
  const isEscaped = text.startsWith("\\");
  if (!isEscaped) {
    const parsed = parseKeywordLine(line);
    if (parsed) return parsed;
    if (parsed === null) return dropped("it starts with a keyword but isn't in that keyword's form");

    const arrow = text.indexOf("=>");
    if (text.startsWith("-") && arrow !== -1) {
      if (!canRespond) return dropped("a response must follow a line in the same node");
      return {
        kind: "response",
        keyword: line.sub(0, 1).range(),
        text: line.sub(1, arrow).trim().piece(),
        link: line.sub(arrow + 2).trim().piece(),
      };
    }
  }

  return (
    parseSpokenLine(isEscaped ? line.sub(1).trim() : line) ??
    dropped("it isn't a recognized line: a spoken line needs a colon after the speaker")
  );
}

/**
 * The keywords, in the order Dialog tries them. They match ASCII letters only,
 * as Dialog does, so none has the u flag.
 */
const KEYWORDS: [RegExp, (rest: Slice, keyword: Range) => Parsed<Played> | null][] = [
  [/^=>/, parseLink],
  [new RegExp(`^COUNT(?=${SPACE}*[<>=!])`, "i"), parseCount],
  [/^SET ?COUNT/i, (rest, keyword) => parseChangeCount("setCount", rest, keyword)],
  [/^ADD ?COUNT/i, (rest, keyword) => parseChangeCount("addCount", rest, keyword)],
  [/^SET:/i, parseSet],
  [/^(IF FUNCTION|IF FUNC|IFF):/i, parseIfFunction],
  [/^IF:/i, parseIf],
  [/^(DO|!):/i, parseDo],
  [/^LINE:/i, (rest, keyword) => ({ kind: "line", keyword, function: rest.trim().piece(), responses: [] })],
  [/^\?:/, parseQuery],
  [/^\?(?=.*&&)/s, parseQuery],
  [/^EXIT$/i, (_, keyword) => ({ kind: "exit", keyword, responses: [] })],
];

/** Returns `null` for a line that starts with a keyword but is malformed, and `undefined` for one with no keyword. */
function parseKeywordLine(line: Slice): Parsed<Played> | null | undefined {
  for (const [pattern, parseRest] of KEYWORDS) {
    const length = pattern.exec(line.text)?.[0].length;
    if (!length) continue;
    // "Setcounter" is a name.
    if (/COUNT$/i.test(line.text.slice(0, length)) && /\p{L}/u.test(line.text.charAt(length))) continue;
    return parseRest(line.sub(length), line.sub(0, length).range());
  }
  return undefined;
}

function parseLink(rest: Slice, keyword: Range): Parsed<Played> | null {
  const link = rest.trim();
  return link.text ? { kind: "link", keyword, link: link.piece(), responses: [] } : null;
}

function parseCount(rest: Slice, keyword: Range): Parsed<Played> | null {
  const parts = rest.split("=>");
  if (parts.length !== 2) return null;
  const test = parts[0].trim(/ /);
  return {
    kind: "count",
    keyword,
    test: test.piece(test.text.replaceAll(" ", "")),
    link: parts[1].trim().piece(),
    responses: [],
  };
}

function parseChangeCount(kind: "setCount" | "addCount", rest: Slice, keyword: Range): Parsed<Played> {
  // Dialog drops every = and :, wherever they are, and then trims.
  let value = rest.trim();
  while (/^[=:]|[=:]$/.test(value.text)) value = value.trim(/[=:]/).trim();
  return { kind, keyword, value: value.piece(value.text.replace(/[=:]/g, "")), responses: [] };
}

function parseSet(rest: Slice, keyword: Range): Parsed<Played> | null {
  const parts = rest.split("=");
  if (parts.length !== 2) return null;
  const [variable, value] = parts.map((part) => part.trim().piece());
  return { kind: "set", keyword, variable, value, responses: [] };
}

function parseIf(rest: Slice, keyword: Range): Parsed<Played> | null {
  const parts = rest.split("=>");
  if (parts.length !== 2) return null;
  const [test, link] = parts;
  const found = findVariableOperator(test.text);
  if (!found) return null;

  const variable = test.sub(0, found.from);
  const operator = test.sub(found.from, found.to);
  if (operator.text !== "=" && variable.isBlank) return null;
  return {
    kind: "if",
    keyword,
    variable: variable.trim().piece(),
    operator: operator.piece(),
    value: test.sub(found.to).trim().piece(),
    link: link.trim().piece(),
    responses: [],
  };
}

function parseIfFunction(rest: Slice, keyword: Range): Parsed<Played> | null {
  const parts = rest.split("=>");
  if (parts.length !== 2) return null;
  const [test, link] = parts;
  const found = findFunctionOperator(test.text);
  if (!found) return null;

  const call = test.sub(0, found.from);
  const operator = test.sub(found.from, found.to);
  const value = test.sub(found.to);
  // A lone = takes a side that's only a space, as a test that's never true.
  const isMissing = (side: Slice) => (operator.text === "=" ? !side.text : side.isBlank);
  if (isMissing(call) || isMissing(value)) return null;
  return {
    kind: "ifFunction",
    keyword,
    ...parseCall(call),
    operator: operator.piece(),
    value: value.trim().piece(),
    link: link.trim().piece(),
    responses: [],
  };
}

function parseDo(rest: Slice, keyword: Range): Parsed<Played> {
  return { kind: "do", keyword, ...parseCall(rest), responses: [] };
}

/** `Name, parameter`, split at the first comma. */
function parseCall(call: Slice): { function: Piece; parameter: Piece | null } {
  const comma = call.text.indexOf(",");
  if (comma === -1) return { function: call.trim().piece(), parameter: null };
  return { function: call.sub(0, comma).trim().piece(), parameter: call.sub(comma + 1).trim().piece() };
}

function parseQuery(rest: Slice, keyword: Range): Parsed<Played> | null {
  const [question, ...choices] = rest.split("&&");
  if (choices.length === 0) return null;
  const answers = choices.map((choice) => choice.split("=>"));
  if (answers.some((parts) => parts.length !== 2)) return null;

  // Anything after a second || is lost.
  const [wholePrompt, description] = question.split("||").map((part) => part.trim());
  const brackets = findBrackets(wholePrompt);
  const settings = brackets && parseSettings(brackets);
  return {
    kind: "query",
    keyword,
    prompt: brackets ? withoutBrackets(wholePrompt, brackets) : wholePrompt.piece(),
    settings,
    description: description?.piece() ?? null,
    answers: answers.map(([text, link]) => ({ text: text.trim().piece(), link: link.trim().piece() })),
    initialSelection: findInitialSelection(settings, answers.length),
    responses: [],
  };
}

function withoutBrackets(prompt: Slice, { before, after }: Brackets): Piece {
  if (before.isBlank) return after.trim().piece();
  if (after.isBlank) return before.trim().piece();
  return prompt.piece(before.text + after.text);
}

function findInitialSelection(settings: Settings | null, answerCount: number): number | "random" {
  let selection: number | "random" = 0;
  for (const { key, value } of settings?.entries ?? []) {
    if (!/select/i.test(key.value)) continue;
    if (value.value === "?") selection = answerCount > 1 ? "random" : 0;
    else if (/^[+-]?\d+$/.test(value.value)) {
      const number = Number(value.value);
      // The | also turns -0 into 0.
      if (number === (number | 0)) selection = number | 0;
    }
  }
  return selection;
}

function parseSpokenLine(line: Slice): Parsed<SpokenLine> | null {
  const colon = line.text.indexOf(":");
  if (colon === -1) return null;

  const name = line.sub(0, colon).trim();
  const brackets = findBrackets(name);
  const speaker = (brackets ? brackets.before.trim() : name).piece();
  const text = line.sub(colon + 1).trim();
  return {
    kind: "spoken",
    speaker,
    display: brackets && parseDisplayData(brackets, speaker.value),
    // Dialog gives a line with no text a space, so that it still shows.
    text: text.piece(text.text.replaceAll("|:", "\n") || " "),
    responses: [],
  };
}

function parseDisplayData(brackets: Brackets, speaker: string): DisplayData {
  const settings = parseSettings(brackets);
  const inside = brackets.inside.trim();
  const find = (...keys: string[]) => {
    return settings.entries.find(({ key }) => keys.includes(key.value.toLowerCase()))?.value ?? null;
  };

  let portrait = find("portrait");
  if (!inside.text) portrait = inside.piece(speaker);
  else if (!/[,=]/.test(inside.text)) portrait = inside.piece();
  return {
    ...settings,
    portrait,
    sound: find("sound"),
    voice: find("voice"),
    typing: find("typing"),
    typingLoop: find("typing loop", "typingloop"),
  };
}

interface Brackets {
  before: Slice;
  inside: Slice;
  after: Slice;
  range: Range;
}

/** The last `[` and the last `]`, if they're in that order. */
function findBrackets(slice: Slice): Brackets | null {
  const open = slice.text.lastIndexOf("[");
  const close = slice.text.lastIndexOf("]");
  if (open === -1 || close < open) return null;
  return {
    before: slice.sub(0, open),
    inside: slice.sub(open + 1, close),
    after: slice.sub(close + 1),
    range: slice.sub(open, close + 1).range(),
  };
}

function parseSettings({ inside, range }: Brackets): Settings {
  const pairs = inside.split(",").map((setting) => setting.split("="));
  return {
    ...range,
    entries: pairs
      .filter((parts) => parts.length === 2)
      .map(([key, value]) => ({ key: key.trim().piece(), value: value.trim().piece() })),
  };
}
