/** What's wrong with a script, as far as the script alone can show. */
import { findReachable, indexNodes, isPlayed, linksIn, splitLink, showsResponses } from "./links";
import type { HeadingLine, Line, Range, Script, ScriptNode } from "./tree";

export type ProblemKind =
  | "droppedLine"
  | "missingNode"
  | "duplicateNode"
  | "unreachableNode"
  | "emptyEndNode"
  | "misplacedResponses"
  | "lineEndings";

/** The range is what to underline. */
export interface Problem extends Range {
  kind: ProblemKind;
  /** The number of the line it's on, from 1. */
  number: number;
  message: string;
}

/**
 * Every problem in a script, in the order of its text. `lineEnding` is the
 * file's own, from its `TextFormat`: the editor's text doesn't show it.
 */
export function check(script: Script, lineEnding: string | null = "\n"): Problem[] {
  return [
    ...checkLineEnding(script, lineEnding),
    ...checkDroppedLines(script),
    ...checkLinks(script),
    ...checkNodes(script),
    ...script.nodes.flatMap(checkResponses),
  ].sort((a, b) => a.from - b.from);
}

function problem(kind: ProblemKind, { number }: Line, { from, to }: Range, message: string): Problem {
  return { kind, number, from, to, message };
}

function checkLineEnding({ lines }: Script, lineEnding: string | null): Problem[] {
  if (lineEnding !== "\r" || lines.length === 0) return [];
  const message = "Dialog reads this whole file as one line, because its lines end in CR alone. They need to end in LF or CRLF.";
  return [problem("lineEndings", lines[0], lines[0], message)];
}

function checkDroppedLines({ lines }: Script): Problem[] {
  return lines.flatMap((line) =>
    line.kind === "dropped" ? [problem("droppedLine", line, line.text, `Dialog skips this line because ${line.reason}.`)] : [],
  );
}

function checkLinks({ lines, nodes }: Script): Problem[] {
  const findNode = indexNodes(nodes);
  return lines.flatMap((line) =>
    linksIn(line)
      // A blank link is a way to say "go on to the next line".
      .filter(({ value }) => value && !findNode(value))
      .map((link) => {
        const { level, name } = splitLink(link.value);
        const elsewhere = findNode(name);
        const missing = `There's no ${describeNode(name, level)}`;
        const hint = elsewhere ? `, only one at level ${elsewhere.heading.level}` : "";
        const result = line.kind === "start" ? "starts at the first node" : "goes on to the next line";
        return problem("missingNode", line, link, `${missing}${hint}. Dialog ${result} instead.`);
      }),
  );
}

function checkNodes(script: Script): Problem[] {
  const { nodes } = script;
  const findNode = indexNodes(nodes);
  const reachable = findReachable(script, findNode);
  const lastWithLines = nodes.findLastIndex(hasLines);

  return nodes.flatMap((node, i) => {
    const { heading } = node;
    const problems: Problem[] = [];
    const add = (kind: ProblemKind, message: string) => {
      problems.push(problem(kind, heading, rangeOf(heading), message));
    };

    const first = nodes.find((other) => isSameAddress(other.heading, heading))!;
    if (first !== node) {
      const same = describeNode(heading.name.value, heading.level);
      add("duplicateNode", `There's already a ${same}, on line ${first.heading.number}. Links go to that one.`);
    } else if (!reachable.has(node) && hasLines(node)) {
      // An empty node that nothing leads to is a title for the ones after it.
      add("unreachableNode", "Nothing in this script leads to this node.");
    }
    if (i > lastWithLines) {
      add("emptyEndNode", "This node is empty and no node after it has any lines, so the conversation ends here.");
    }
    return problems;
  });
}

/** Each list of responses is reported once, at its first response. */
function checkResponses({ lines }: ScriptNode): Problem[] {
  const written = lines.filter(({ kind }) => kind !== "comment" && kind !== "metadata");
  return written.flatMap((line, i) => {
    if (!isPlayed(line)) {
      const next = written[i + 1];
      if (line.kind !== "dropped" || next?.kind !== "response") return [];
      const owner = written.slice(0, i).findLast(isPlayed)!;
      if (!showsResponses(owner)) return [];
      const message = `Dialog skips line ${line.number}, so this response belongs to line ${owner.number}.`;
      return [problem("misplacedResponses", next, next, message)];
    }
    if (line.responses.length === 0 || showsResponses(line)) return [];
    const [response] = line.responses;
    const message = `The player never sees these responses: they belong to line ${line.number}, which shows no text. Put them right after a spoken line.`;
    return [problem("misplacedResponses", response, response, message)];
  });
}

function hasLines({ lines }: ScriptNode): boolean {
  return lines.some(isPlayed);
}

function isSameAddress(a: HeadingLine, b: HeadingLine): boolean {
  return a.level === b.level && a.name.value === b.name.value;
}

/** The heading without the space after its name. */
function rangeOf({ keyword, name }: HeadingLine): Range {
  return { from: keyword.from, to: name.value ? name.to : keyword.to };
}

/** "node named “Shop”", or "level 2 node with no name". */
function describeNode(name: string, level: number): string {
  return `${level > 0 ? `level ${level} ` : ""}node ${name ? `named “${name}”` : "with no name"}`;
}
