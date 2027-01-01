/** The test corpus, for the tests only. `corpus/README.md` says what it holds. */
import type { Converted } from "./dialogData";

const scripts = import.meta.glob<string>("../../corpus/scripts/*.txt", { query: "?raw", import: "default", eager: true });
const results = import.meta.glob<Converted>("../../corpus/expected/*.json", { import: "default", eager: true });

const byName = <T>(files: Record<string, T>, edit: (file: T) => T = (file) => file) =>
  new Map(Object.entries(files).map(([path, file]) => [path.split("/").at(-1)!.replace(/\.\w+$/, ""), edit(file)]));

/** Each script's text by its name, without the byte order mark that Unity drops. */
export const corpus = byName(scripts, (text) => text.replace(/^\uFEFF/, ""));

/** What Dialog's own parser gives for each script, by the same names. */
export const expected = byName(results);
