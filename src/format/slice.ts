import type { Piece, Range } from "./tree";

/** A pattern for what C# trims. JavaScript's own trim leaves U+0085 and takes U+FEFF. */
export const SPACE = "[\\t-\\r \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]";
const LEADING_SPACE = new RegExp(`^${SPACE}+`);
const ONLY_SPACE = new RegExp(`^${SPACE}*$`);
const IS_SPACE = new RegExp(SPACE);

export function leadingSpace(text: string): number {
  return LEADING_SPACE.exec(text)?.[0].length ?? 0;
}

/** A run of a line's text that sits together in the source. */
export interface Segment {
  /** Where the run starts in the line's text. */
  at: number;
  /** Where the run starts in the source. */
  from: number;
}

/** A line as Dialog reads it, with any lines joined onto it. */
export interface JoinedLine extends Range {
  text: string;
  number: number;
  segments: Segment[];
}

/** Part of a line's text, which knows where it is in the source. */
export class Slice {
  readonly text: string;
  private readonly line: JoinedLine;
  private readonly start: number;

  constructor(line: JoinedLine, start = 0, end = line.text.length) {
    this.line = line;
    this.start = start;
    this.text = line.text.slice(start, end);
  }

  get isBlank(): boolean {
    return ONLY_SPACE.test(this.text);
  }

  /** The part between two offsets into this slice. */
  sub(from: number, to = this.text.length): Slice {
    return new Slice(this.line, this.start + from, this.start + to);
  }

  /** Drops the characters that match from both ends: white space, unless told otherwise. */
  trim(drop = IS_SPACE): Slice {
    let from = 0;
    let to = this.text.length;
    while (from < to && drop.test(this.text[from])) from++;
    while (to > from && drop.test(this.text[to - 1])) to--;
    return this.sub(from, to);
  }

  split(separator: string): Slice[] {
    let from = 0;
    return this.text.split(separator).map((part) => {
      const slice = this.sub(from, from + part.length);
      from += part.length + separator.length;
      return slice;
    });
  }

  range(): Range {
    const from = this.toSource(this.start, (at) => at <= this.start);
    const end = this.start + this.text.length;
    return { from, to: this.text ? this.toSource(end, (at) => at < end) : from };
  }

  piece(value = this.text): Piece {
    return { ...this.range(), value };
  }

  /** Where two lines meet, a start belongs to the second one and an end to the first. */
  private toSource(offset: number, isBefore: (at: number) => boolean): number {
    const { at, from } = this.line.segments.findLast((segment) => isBefore(segment.at))!;
    return from + offset - at;
  }
}
