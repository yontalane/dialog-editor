/**
 * The syntax tree of a script: what Dialog reads in it, and where each piece
 * is in the text. Offsets are UTF-16 units into the text given to `parse`, the
 * same as CodeMirror's.
 */

export interface Range {
  from: number;
  to: number;
}

/**
 * One value in a line. `value` is what Dialog reads, which can differ from the
 * text in the range: a `|:` becomes a line break, for example. A range that
 * runs over a line joined on with `--` also takes in the line break and the
 * marker, which are listed in {@link Script.joins}.
 */
export interface Piece extends Range {
  value: string;
}

export interface Script {
  /** The `==>` line Dialog starts from: the last one before the first node. */
  start: StartLine | null;
  nodes: ScriptNode[];
  /** Every line that isn't blank, in order, headings included. */
  lines: Line[];
  /** Each `--` that joins a line onto the one before it, from the end of that line's text to the end of the marker. Markers with no text between them share a range. */
  joins: Range[];
}

/** A heading and everything up to the next one, blank lines included. */
export interface ScriptNode extends Range {
  heading: HeadingLine;
  /** The lines under the heading, in order. */
  lines: Line[];
}

/** The range is the whole line, without its line ending. With lines joined on, it runs to the end of the last. */
interface BaseLine extends Range {
  /** The line's number in the file, from 1. With lines joined on, it's the first one's. */
  number: number;
}

interface KeywordLine extends BaseLine {
  /** What marks the line as its kind: `IF FUNCTION:`, `=>`, a heading's `#`s, a response's `-`. */
  keyword: Range;
}

/** A line Dialog plays or acts on. It can have a list of responses after it. */
interface PlayedLine {
  /** The `- Text => Node` lines that belong to this line. They're also in the node's lines. */
  responses: ResponseLine[];
}

export interface StartLine extends KeywordLine {
  kind: "start";
  link: Piece;
}

/** `// Text`. Any line that starts with a slash is one. */
export interface CommentLine extends BaseLine {
  kind: "comment";
  text: Piece;
}

/** `//@ Text`: Dialog Writer's own data, which Dialog reads as a comment. */
export interface MetadataLine extends BaseLine {
  kind: "metadata";
  /** What follows the `//@`. */
  text: Piece;
}

export interface HeadingLine extends KeywordLine {
  kind: "heading";
  /** The number of `#`s. */
  level: number;
  name: Piece;
}

export interface SpokenLine extends BaseLine, PlayedLine {
  kind: "spoken";
  speaker: Piece;
  /** The brackets before the colon. */
  display: DisplayData | null;
  text: Piece;
}

/** `[...]`, brackets included in the range. */
export interface Settings extends Range {
  /** Every `key = value`, whether or not Dialog knows the key. */
  entries: { key: Piece; value: Piece }[];
}

/** For a key that's there twice, Dialog takes the first. */
export interface DisplayData extends Settings {
  /** For `[]`, this is the speaker's name with an empty range between the brackets. */
  portrait: Piece | null;
  sound: Piece | null;
  voice: Piece | null;
  typing: Piece | null;
  typingLoop: Piece | null;
}

/** `- Text => Node`, after the line it answers. */
export interface ResponseLine extends KeywordLine {
  kind: "response";
  text: Piece;
  link: Piece;
}

/** `=> Node` */
export interface LinkLine extends KeywordLine, PlayedLine {
  kind: "link";
  link: Piece;
}

/** `COUNT > 2 => Node` */
export interface CountLine extends KeywordLine, PlayedLine {
  kind: "count";
  /** The operator and the number, without spaces. */
  test: Piece;
  link: Piece;
}

/** `SET COUNT: 2` and `ADD COUNT: 2` */
export interface ChangeCountLine extends KeywordLine, PlayedLine {
  kind: "setCount" | "addCount";
  value: Piece;
}

/** `SET: name = value` */
export interface SetLine extends KeywordLine, PlayedLine {
  kind: "set";
  variable: Piece;
  value: Piece;
}

/** `IF: name = value => Node` */
export interface IfLine extends KeywordLine, PlayedLine {
  kind: "if";
  variable: Piece;
  /** `=`, `==`, `!=`, `<`, `<=`, `>` or `>=`. */
  operator: Piece;
  value: Piece;
  link: Piece;
}

/** `IF FUNCTION: Name, parameter = value => Node` */
export interface IfFunctionLine extends KeywordLine, PlayedLine {
  kind: "ifFunction";
  function: Piece;
  parameter: Piece | null;
  /** `=`, `==`, `!=`, `<`, `<=`, `>` or `>=`. */
  operator: Piece;
  value: Piece;
  link: Piece;
}

/** `DO: Name, parameter` */
export interface DoLine extends KeywordLine, PlayedLine {
  kind: "do";
  function: Piece;
  parameter: Piece | null;
}

/** `LINE: Name` */
export interface BuildLine extends KeywordLine, PlayedLine {
  kind: "line";
  function: Piece;
}

/** `?: Prompt [settings] || Description && Answer => Node && ...` */
export interface QueryLine extends KeywordLine, PlayedLine {
  kind: "query";
  /** The prompt without its settings, though its range takes them in when they're in the middle of it. */
  prompt: Piece;
  settings: Settings | null;
  description: Piece | null;
  answers: { text: Piece; link: Piece }[];
  /** The answer the query starts on, from 0. It may be one that doesn't exist. */
  initialSelection: number | "random";
}

export interface ExitLine extends KeywordLine, PlayedLine {
  kind: "exit";
}

/** A line Dialog ignores, with a warning in Unity's Console. */
export interface DroppedLine extends BaseLine {
  kind: "dropped";
  text: Piece;
  /** Dialog's own words for why. */
  reason: string;
}

export type Played =
  | SpokenLine
  | LinkLine
  | CountLine
  | ChangeCountLine
  | SetLine
  | IfLine
  | IfFunctionLine
  | DoLine
  | BuildLine
  | QueryLine
  | ExitLine;

export type Line = StartLine | CommentLine | MetadataLine | HeadingLine | ResponseLine | DroppedLine | Played;
