/**
 * The project's `dialog_data.json`. The JSON is kept as it was read and edited
 * in place, so fields and sections this version doesn't know are saved as they
 * were. Everything in it is optional.
 */
import { decode, encode, type TextFormat } from "./textFormat";

export type Json = Record<string, unknown>;

export interface ProjectData {
  /** The whole file's JSON. Edit this to change what's saved. */
  json: Json;
  format: TextFormat;
  indent: string;
  finalNewline: boolean;
}

/** What `dialog_data.json` says about one name. The object is the file's own. */
export interface Entry {
  name: string;
  data: Json;
}

const VERSION = 1;

/** A new project's file, before anything is in it. */
export function emptyData(): ProjectData {
  return { json: { version: VERSION }, format: { bom: false, lineEnding: "\n" }, indent: "  ", finalNewline: true };
}

/** Reads the file's contents. Throws if it isn't a JSON object. */
export function parseData(contents: string): ProjectData {
  const { text, format } = decode(contents);
  const json: unknown = JSON.parse(text);
  if (!isObject(json)) throw new Error("It doesn't hold a JSON object.");
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? "  ";
  return { json, format, indent, finalNewline: text.endsWith("\n") };
}

export function serializeData({ json, format, indent, finalNewline }: ProjectData): string {
  return encode(JSON.stringify(json, null, indent) + (finalNewline ? "\n" : ""), format);
}

/** The characters, which are a list with a `name` on each. One without a name is left out. */
export function characters(data: ProjectData): Entry[] {
  const list = data.json.characters;
  if (!Array.isArray(list)) return [];
  return list.filter(isObject).flatMap((entry) => (typeof entry.name === "string" ? [{ name: entry.name, data: entry }] : []));
}

/** The variables, functions or keywords, which are objects keyed by name. */
export function entries(data: ProjectData, section: "variables" | "functions" | "keywords"): Entry[] {
  const object = data.json[section];
  if (!isObject(object)) return [];
  return Object.entries(object).map(([name, value]) => ({ name, data: isObject(value) ? value : {} }));
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
