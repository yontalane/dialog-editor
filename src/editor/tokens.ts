/** What to color in a script, from its syntax tree. */
import type { Line, Piece, Range, Script, Settings } from "../format/tree";

export type TokenKind =
  | "comment"
  | "metadata"
  | "dropped"
  | "heading"
  | "keyword"
  | "punctuation"
  | "speaker"
  | "key"
  | "value"
  | "link"
  | "variable"
  | "function"
  | "operator"
  | "inline"
  | "tag"
  | "join";

export interface Token extends Range {
  kind: TokenKind;
}

/** `<<name>>`, which Dialog replaces as the game runs. */
const INLINE_KEYWORD = /<<[^<>\n]+>>/g;
/** A rich-text tag, such as `<b>`, `</color>`, `<size=20>` or `<#ff0000>`. */
const TAG = /(?<!<)<(\/?[a-z][a-z-]*([= ][^<>\n]*)?|#[0-9a-f]+)\/?>(?!>)/gi;

/**
 * The colored runs of a script, in order, none overlapping. Ordinary text has
 * no token. `source` is the text the script was parsed from.
 */
export function tokenize(script: Script, source: string): Token[] {
  const kinds = new Array<TokenKind | undefined>(source.length);
  const paint = (kind: TokenKind, { from, to }: Range) => void kinds.fill(kind, from, to);
  /** Paints every match within a range. */
  const find = (kind: TokenKind, pattern: RegExp, { from, to }: Range) => {
    for (const match of source.slice(from, to).matchAll(pattern)) {
      paint(kind, { from: from + match.index, to: from + match.index + match[0].length });
    }
  };

  for (const line of script.lines) paintLine(line, paint, find);
  // Over everything else: a join can fall in the middle of any piece.
  for (const join of script.joins) paint("join", join);

  const tokens: Token[] = [];
  for (let from = 0, to = 1; from < source.length; from = to++) {
    const kind = kinds[from];
    while (to < source.length && kinds[to] === kind) to++;
    if (kind) tokens.push({ kind, from, to });
  }
  return tokens;
}

type Paint = (kind: TokenKind, range: Range) => void;
type Find = (kind: TokenKind, pattern: RegExp, range: Range) => void;

function paintLine(line: Line, paint: Paint, find: Find) {
  /** Punctuation between two pieces. */
  const between = (before: Range, after: Range, pattern: RegExp) => {
    find("punctuation", pattern, { from: before.to, to: after.from });
  };
  /** A piece that can hold `<<keywords>>`. */
  const value = (kind: TokenKind | null, piece: Piece) => {
    if (kind) paint(kind, piece);
    find("inline", INLINE_KEYWORD, piece);
  };
  /** A piece the player reads, which can hold rich text too. */
  const prose = (piece: Piece) => {
    find("tag", TAG, piece);
    find("inline", INLINE_KEYWORD, piece);
  };
  const settings = (block: Settings) => {
    paint("punctuation", block);
    for (const entry of block.entries) {
      paint("key", entry.key);
      value("value", entry.value);
    }
  };

  switch (line.kind) {
    case "comment":
    case "metadata":
      paint(line.kind, line);
      return;
    case "dropped":
      paint("dropped", line.text);
      return;
  }

  if ("keyword" in line) paint("keyword", line.keyword);

  switch (line.kind) {
    case "heading":
      paint("heading", line.name);
      break;
    case "start":
      paint("link", line.link);
      break;
    case "spoken": {
      // The backslash that lets a speaker's name look like a keyword.
      find("punctuation", /(?<=^\s*)\\/g, line);
      value("speaker", line.speaker);
      if (line.display) {
        settings(line.display);
        if (line.display.portrait) value("value", line.display.portrait);
      }
      between(line.display ?? line.speaker, line.text, /:/g);
      prose(line.text);
      find("punctuation", /\|:/g, line.text);
      break;
    }
    case "response":
      prose(line.text);
      between(line.text, line.link, /=>/g);
      paint("link", line.link);
      break;
    case "link":
      paint("link", line.link);
      break;
    case "count":
      paint("operator", line.test);
      between(line.test, line.link, /=>/g);
      paint("link", line.link);
      break;
    case "setCount":
    case "addCount":
      between(line.keyword, line.value, /[:=]/g);
      value("value", line.value);
      break;
    case "set":
      value("variable", line.variable);
      between(line.variable, line.value, /=/g);
      value("value", line.value);
      break;
    case "if":
      value("variable", line.variable);
      paint("operator", line.operator);
      value("value", line.value);
      between(line.value, line.link, /=>/g);
      paint("link", line.link);
      break;
    case "ifFunction":
      value("function", line.function);
      if (line.parameter) {
        between(line.function, line.parameter, /,/g);
        value("value", line.parameter);
      }
      paint("operator", line.operator);
      value("value", line.value);
      between(line.value, line.link, /=>/g);
      paint("link", line.link);
      break;
    case "do":
      value("function", line.function);
      if (line.parameter) {
        between(line.function, line.parameter, /,/g);
        value("value", line.parameter);
      }
      break;
    case "line":
      value("function", line.function);
      break;
    case "query":
      // First, so that the pieces paint over any of these inside them.
      find("punctuation", /\|\||&&|=>/g, line);
      prose(line.prompt);
      // After the prompt, whose range takes in settings written in its middle.
      if (line.settings) settings(line.settings);
      if (line.description) prose(line.description);
      for (const { text, link } of line.answers) {
        prose(text);
        paint("link", link);
      }
      break;
  }
}
