/**
 * Where each speaker, variable, function, keyword and node is used across the
 * project's scripts, with what the `dialog_data.json` files say about each. A
 * script is read again only when its text changes.
 */
import { isNumber } from "../format/condition";
import { indexNodes, linksIn, type FindNode } from "../format/links";
import { parse } from "../format/parse";
import type { Line, Piece, Script, ScriptNode } from "../format/tree";
import { type Clash, type Declared, layer, type PackageData, type ProjectData } from "./projectData";

/**
 * - `speaker`: a spoken line's speaker
 * - `set` and `test`: a variable changed, or read
 * - `call`: a function in `DO:`, `IF FUNCTION:` or `LINE:`
 * - `keyword`: a `<<name>>`
 */
export type Role = "speaker" | "set" | "test" | "call" | "keyword";

export interface Use {
  /** The script's path. */
  script: string;
  /** The line's number, from 1. */
  line: number;
  /** In the script's text with no byte order mark and `\n` line breaks, as in the editor. */
  from: number;
  to: number;
  role: Role;
}

export interface Named {
  uses: Use[];
  /** What the project's `dialog_data.json`, or else a package's, says about it. */
  declared: Declared | null;
}

export interface FunctionNamed extends Named {
  /** One of Dialog's own, such as `Math`. */
  builtIn: boolean;
}

export interface KeywordNamed extends Named {
  builtIn: boolean;
}

export interface ScriptNodes {
  script: Script;
  findNode: FindNode;
  /** Every link in the script, and the node it leads to, if there is one. */
  links: { link: Piece; line: number; target: ScriptNode | undefined }[];
}

export interface Indexes {
  /** By the name as written. Names differing only in capitals or by an alias are separate here. */
  speakers: Map<string, Named>;
  variables: Map<string, Named>;
  functions: Map<string, FunctionNamed>;
  keywords: Map<string, KeywordNamed>;
  /** By script path. */
  nodes: Map<string, ScriptNodes>;
  /** Names that two packages both declare. */
  clashes: Clash[];
}

const MATH = ["Math", "MathFloat", "MathF", "Mathf", "MathInt", "MathI", "Mathi"];
const COMPARE = ["Compare", "CompareFloat", "CompareF", "Comparef", "CompareInt", "CompareI", "Comparei"];
const BUILT_IN_FUNCTIONS = new Set(["DisableDialog", ...MATH, ...COMPARE]);
/** Keywords Dialog fills in itself. */
const BUILT_IN_KEYWORDS = new Set(["player", "self"]);

type Kind = "speakers" | "variables" | "functions" | "keywords";

interface Found {
  kind: Kind;
  name: string;
  use: Omit<Use, "script">;
}

interface ScriptIndex {
  text: string;
  found: Found[];
  nodes: ScriptNodes;
}

export function indexScript(text: string): ScriptIndex {
  const script = parse(text);
  const findNode = indexNodes(script.nodes);
  const found: Found[] = [];
  const links: ScriptNodes["links"] = [];
  const addLink = (link: Piece, line: number) =>
    links.push({ link, line, target: link.value ? findNode(link.value) : undefined });

  for (const line of script.lines) {
    const add = (kind: Kind, name: string, { from, to }: { from: number; to: number }, role: Role) => {
      if (name) found.push({ kind, name, use: { line: line.number, from, to, role } });
    };

    for (const link of linksIn(line)) addLink(link, line.number);
    switch (line.kind) {
      case "spoken":
        add("speakers", line.speaker.value, line.speaker, "speaker");
        break;
      case "set":
        add("variables", line.variable.value, line.variable, "set");
        break;
      case "if":
        add("variables", line.variable.value, line.variable, "test");
        break;
      case "do":
      case "ifFunction":
        add("functions", line.function.value, line.function, "call");
        if (line.parameter) {
          for (const { name, from, to, role } of variablesIn(line.function.value, line.parameter)) {
            add("variables", name, { from, to }, role);
          }
        }
        break;
      case "line":
        add("functions", line.function.value, line.function, "call");
        break;
    }

    for (const piece of textPieces(line)) {
      for (const { name, from, to } of keywordsIn(piece, text)) add("keywords", name, { from, to }, "keyword");
    }
  }
  return { text, found, nodes: { script, findNode, links } };
}

/** The pieces Dialog fills `<<keywords>>` into. Links and function names aren't among them. */
function textPieces(line: Line): Piece[] {
  switch (line.kind) {
    case "spoken":
      return [line.speaker, line.text];
    case "response":
      return [line.text];
    case "query":
      return [line.prompt, line.description, ...line.answers.map(({ text }) => text)].filter((piece) => piece !== null);
    case "do":
      return line.parameter ? [line.parameter] : [];
    case "ifFunction":
      return line.parameter ? [line.parameter, line.value] : [line.value];
    default:
      return [];
  }
}

/** Each `<<name>>` in a piece, found in its source so the position is exact. */
function keywordsIn({ from, to }: Piece, source: string) {
  return [...source.slice(from, to).matchAll(/<<(.*?)>>/g)].map((match) => ({
    name: match[1],
    from: from + match.index,
    to: from + match.index + match[0].length,
  }));
}

/** The variables a `Math` or `Compare` parameter names, split as Dialog's `DialogMath` splits it. */
function variablesIn(call: string, parameter: Piece): { name: string; from: number; to: number; role: Role }[] {
  const math = MATH.includes(call);
  if (!math && !COMPARE.includes(call)) return [];
  const { value } = parameter;
  // The positions are exact unless the source was joined or escaped, and then the whole parameter stands in.
  const exact = parameter.to - parameter.from === value.length;
  const operand = (text: string, at: number, role: Role) => {
    const name = text.trim();
    // A number, or something filled in when the game runs, names no variable.
    if (!name || isNumber(text) || name.includes("<<")) return [];
    const from = exact ? parameter.from + at + text.indexOf(name) : parameter.from;
    return [{ name, from, to: exact ? from + name.length : parameter.to, role }];
  };
  const split = (text: string, at: number, operators: string[]) => {
    for (const operator of operators) {
      const index = text.indexOf(operator);
      if (index <= 0 || index >= text.length - 1) continue;
      const [left, right] = text.split(operator);
      return { left, right, leftAt: at, rightAt: at + left.length + operator.length };
    }
    return null;
  };

  if (!math) {
    const sides = split(value, 0, ["==", "<=", ">=", "!=", "<>", "=", "<", ">"]);
    return sides ? [...operand(sides.left, sides.leftAt, "test"), ...operand(sides.right, sides.rightAt, "test")] : [];
  }
  const compound = split(value, 0, ["+=", "-=", "/=", "*=", "%=", "^="]);
  if (compound) return [...operand(compound.left, compound.leftAt, "set"), ...operand(compound.right, compound.rightAt, "test")];
  const parts = value.split("=");
  if (parts.length !== 2) return [];
  const sides = split(parts[1], parts[0].length + 1, ["+", "-", "/", "*", "%", "^"]);
  if (!sides) return [];
  return [
    ...operand(parts[0], 0, "set"),
    ...operand(sides.left, sides.leftAt, "test"),
    ...operand(sides.right, sides.rightAt, "test"),
  ];
}

export class ProjectIndex {
  #scripts = new Map<string, ScriptIndex>();
  /** The open script as the editor has it, which stands in for the file's text. */
  #open: { path: string; index: ScriptIndex } | null = null;

  /** Takes a script's text as it is on disk. */
  set(path: string, text: string) {
    if (this.#scripts.get(path)?.text !== text) this.#scripts.set(path, indexScript(text));
  }

  /** Forgets every script but these. */
  keep(paths: string[]) {
    const kept = new Set(paths);
    for (const path of this.#scripts.keys()) {
      if (!kept.has(path)) this.#scripts.delete(path);
    }
  }

  clear() {
    this.#scripts.clear();
    this.#open = null;
  }

  /** Everything, with the open script's text as given. */
  build(data: ProjectData | null, packages: PackageData[], open: { path: string; text: string } | null): Indexes {
    if (!open) this.#open = null;
    else if (this.#open?.path !== open.path || this.#open.index.text !== open.text) {
      this.#open = { path: open.path, index: indexScript(open.text) };
    }

    const scripts = new Map(this.#scripts);
    if (this.#open) scripts.set(this.#open.path, this.#open.index);

    const indexes: Indexes = {
      speakers: new Map(),
      variables: new Map(),
      functions: new Map(),
      keywords: new Map(),
      nodes: new Map(),
      clashes: [],
    };
    const named = (kind: Kind, name: string): Named => {
      let entry: Named | undefined = indexes[kind].get(name);
      if (!entry) {
        const builtIn =
          kind === "functions" ? BUILT_IN_FUNCTIONS.has(name) : kind === "keywords" && BUILT_IN_KEYWORDS.has(name);
        const created = { uses: [], declared: null, builtIn };
        indexes[kind].set(name, created);
        entry = created;
      }
      return entry;
    };

    for (const section of ["characters", "variables", "functions", "keywords"] as const) {
      const { declared, clashes } = layer(data, packages, section);
      for (const entry of declared) named(section === "characters" ? "speakers" : section, entry.name).declared = entry;
      indexes.clashes.push(...clashes);
    }
    for (const path of [...scripts.keys()].sort()) {
      const { found, nodes } = scripts.get(path)!;
      indexes.nodes.set(path, nodes);
      for (const { kind, name, use } of found) named(kind, name).uses.push({ script: path, ...use });
    }
    return indexes;
  }
}
