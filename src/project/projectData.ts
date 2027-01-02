/**
 * The project's `dialog_data.json`, and those its packages ship. The JSON is kept as it was read and edited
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

/** One package's file, which is only ever read. */
export interface PackageData {
  /** The package's name. */
  package: string;
  data: ProjectData;
}

/** An entry, and where it's from. */
export interface Declared extends Entry {
  /** The package that ships it, or `null` for the project's own. */
  package: string | null;
}

export type Section = "characters" | "variables" | "functions" | "keywords";

/** A name that more than one package declares. */
export interface Clash {
  section: Section;
  name: string;
  /** In the manifest's order. The first one's entry is used. */
  packages: string[];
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

/** Where one kind of asset is, as the `assets` section has it. */
export interface AssetSource {
  /** Empty if it lists none. */
  folders: string[];
  /** What the files' names have to match, with `*` and `?`, or `null` for any name. */
  pattern: string | null;
}

export interface AssetSources {
  portraits: AssetSource;
  sounds: AssetSource;
  groups: Map<string, AssetSource>;
}

/** The `assets` section. */
export function assetSources(data: ProjectData | null): AssetSources {
  const source = (value: unknown): AssetSource => {
    const { folders, pattern } = isObject(value) ? value : ({} as Json);
    return {
      folders: Array.isArray(folders) ? folders.filter((folder) => typeof folder === "string") : [],
      pattern: typeof pattern === "string" ? pattern : null,
    };
  };
  const assets = isObject(data?.json.assets) ? data.json.assets : {};
  const groups = isObject(assets.groups) ? Object.entries(assets.groups) : [];
  return {
    portraits: source(assets.portraits),
    sounds: source(assets.sounds),
    groups: new Map(groups.map(([name, value]) => [name, source(value)])),
  };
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

/**
 * One section of every file together, an entry per name. The project's entry
 * replaces a package's, and among packages the first one counts. `packages` is
 * in the manifest's order.
 */
export function layer(
  project: ProjectData | null,
  packages: PackageData[],
  section: Section,
): { declared: Declared[]; clashes: Clash[] } {
  const read = (data: ProjectData) => (section === "characters" ? characters(data) : entries(data, section));
  const declared = new Map<string, Declared>();
  const named = new Map<string, Set<string>>();
  for (const { package: from, data } of packages) {
    for (const entry of read(data)) {
      if (!declared.has(entry.name)) declared.set(entry.name, { ...entry, package: from });
      named.set(entry.name, (named.get(entry.name) ?? new Set()).add(from));
    }
  }
  if (project) {
    for (const entry of read(project)) declared.set(entry.name, { ...entry, package: null });
  }
  const clashes = [...named]
    .filter(([, from]) => from.size > 1)
    .map(([name, from]) => ({ section, name, packages: [...from] }));
  return { declared: [...declared.values()], clashes };
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
