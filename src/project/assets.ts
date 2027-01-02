/**
 * The pictures and sounds that scripts can name. By default that's what's in
 * the project's `Resources` folders, where Dialog looks; `dialog_data.json` can
 * list other folders, for a game that finds its assets itself.
 */
import type { AssetFiles, ImageImport, Slice } from "./backend";
import { type AssetSource, assetSources, type ProjectData } from "./projectData";

export interface Asset {
  /** What a script calls it. */
  name: string;
  /** The file's path. */
  path: string;
  kind: "image" | "sound";
  /**
   * The part of the image to show, or `null` for all of it. A sliced image in
   * a `Resources` folder goes by the file's name and shows its first slice.
   */
  slice: Slice | null;
  /** True for an image with no sprite in it, which Unity can't show as a portrait. */
  notSprite: boolean;
}

export class AssetList {
  #byName = new Map<string, Asset>();

  /** `list` is in order of name. Two files can share a name, and then both are in it. */
  constructor(readonly list: readonly Asset[]) {
    for (const asset of list) {
      const key = asset.name.toLowerCase();
      if (!this.#byName.has(key)) this.#byName.set(key, asset);
    }
  }

  /** The asset a script means by a name. Capitals don't matter, as they don't to Unity. */
  find(name: string): Asset | undefined {
    return this.#byName.get(name.toLowerCase());
  }
}

export interface Assets {
  portraits: AssetList;
  /** For a line's sound, voice and typing alike. */
  sounds: AssetList;
  /** By the group's name. A group can hold both images and sounds. */
  groups: Map<string, AssetList>;
}

export const NO_ASSETS: Assets = { portraits: new AssetList([]), sounds: new AssetList([]), groups: new Map() };

interface Found {
  name: string;
  path: string;
  kind: Asset["kind"];
  inResources: boolean;
}

/** Sorts the files into what scripts can name. `readImports` is asked only about images that are used. */
export async function findAssets(
  files: AssetFiles,
  data: ProjectData | null,
  readImports: (images: string[]) => Promise<(ImageImport | null)[]>,
): Promise<Assets> {
  const sources = assetSources(data);
  const images = files.images.map((path) => ({ path, kind: "image" as const }));
  const sounds = files.sounds.map((path) => ({ path, kind: "sound" as const }));
  const portraits = search(images, sources.portraits);
  const heard = search(sounds, sources.sounds);
  const groups = [...sources.groups].map(([name, source]) => [name, search([...images, ...sounds], source)] as const);

  const used = [portraits, ...groups.map(([, found]) => found)].flat().filter(({ kind }) => kind === "image");
  const paths = [...new Set(used.map(({ path }) => path))];
  const read = paths.length ? await readImports(paths) : [];
  const imports = new Map(paths.map((path, i) => [path, read[i]]));

  const list = (found: Found[], { pattern }: AssetSource) => {
    const matches = matcher(pattern);
    const assets = found.flatMap((file) => named(file, imports.get(file.path) ?? null));
    return new AssetList(assets.filter(({ name }) => matches(baseName(name))).sort((a, b) => compare(a.name, b.name)));
  };
  return {
    portraits: list(portraits, sources.portraits),
    sounds: list(heard, sources.sounds),
    groups: new Map(groups.map(([name, found]) => [name, list(found, sources.groups.get(name)!)])),
  };
}

const { compare } = new Intl.Collator(undefined, { numeric: true });

/** What a script can call a file: its own name, or its slices' if it's outside `Resources`. */
function named({ name, path, kind, inResources }: Found, read: ImageImport | null): Asset[] {
  const slices = read?.slices ?? [];
  // Without a `.meta`, Unity hasn't imported it yet, so nothing says it isn't a sprite.
  const notSprite = read !== null && !read.isSprite;
  if (inResources || !slices.length) return [{ name, path, kind, slice: slices[0] ?? null, notSprite }];
  return slices.map((slice) => ({ name: slice.name, path, kind, slice, notSprite }));
}

/** The files in a source's folders. One in several of them is named from the first. */
function search(files: { path: string; kind: Asset["kind"] }[], { folders }: AssetSource): Found[] {
  const prefixes = (folders.length ? folders : ["Resources"])
    .map((folder) => folder.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase() + "/")
    .filter((prefix) => prefix !== "/");
  return files.flatMap(({ path, kind }) => {
    const resource = resourceName(path);
    const inResources = resource !== null;
    for (const prefix of prefixes) {
      // `Resources` stands for every folder of that name, which Unity treats as one,
      // and the names are the ones it loads by. A folder listed by its own path is
      // where the game looks, so the names start from there, even inside `Resources`.
      if (inResources && `resources/${resource}`.toLowerCase().startsWith(prefix)) {
        return [{ name: resource, path, kind, inResources }];
      }
      if (path.toLowerCase().startsWith(prefix)) {
        return [{ name: withoutExtension(path.slice(prefix.length)), path, kind, inResources }];
      }
    }
    return [];
  });
}

/**
 * The name `Resources.Load` takes: the path inside the `Resources` folder,
 * without the extension. `null` for a file that isn't in one, or that's in an
 * `Editor` folder, which Unity leaves out of the game.
 */
function resourceName(path: string): string | null {
  const folders = path.split("/").slice(0, -1);
  const at = folders.findLastIndex((folder) => folder.toLowerCase() === "resources");
  if (at < 0 || folders.includes("Editor")) return null;
  return withoutExtension(path.split("/").slice(at + 1).join("/"));
}

const withoutExtension = (path: string) => path.replace(/\.[^./]*$/, "");
const baseName = (name: string) => name.slice(name.lastIndexOf("/") + 1);

function matcher(pattern: string | null): (name: string) => boolean {
  if (pattern === null) return () => true;
  const source = pattern
    .replace(/[\\^$.|+()[\]{}]/g, "\\$&")
    .replaceAll("*", ".*")
    .replaceAll("?", ".");
  const expression = new RegExp(`^${source}$`, "isu");
  return (name) => expression.test(name);
}
