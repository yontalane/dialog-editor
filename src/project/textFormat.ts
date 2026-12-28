/**
 * What the editor sets aside when it opens a file, so that saving changes
 * nothing the user didn't: the byte order mark and the line endings.
 */
export interface TextFormat {
  bom: boolean;
  /**
   * The file's one kind of line ending, or `null` if it mixes them. A mixed
   * file is edited with its `\r`s left in the text, where they show as symbols.
   */
  lineEnding: "\n" | "\r\n" | "\r" | null;
}

const BOM = "\uFEFF";

/** Splits a file's contents into its format and its text, with `\n` between lines. */
export function decode(contents: string): { text: string; format: TextFormat } {
  const bom = contents.startsWith(BOM);
  const text = bom ? contents.slice(1) : contents;
  const kinds = new Set(text.match(/\r\n|\n|\r/g)) as Set<"\n" | "\r\n" | "\r">;
  if (kinds.size > 1) return { text, format: { bom, lineEnding: null } };
  const [lineEnding = "\n"] = kinds;
  return { text: text.replaceAll(lineEnding, "\n"), format: { bom, lineEnding } };
}

/** The reverse of {@link decode}. */
export function encode(text: string, { bom, lineEnding }: TextFormat): string {
  return (bom ? BOM : "") + (lineEnding ? text.replaceAll("\n", lineEnding) : text);
}
