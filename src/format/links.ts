/** Where links lead, by the rules of Dialog's `DialogProcessor`. */
import { leadingSpace } from "./slice";
import type { Line, Piece, Played, Script, ScriptNode } from "./tree";

/** Finds the node a link leads to. */
export type FindNode = (link: string) => ScriptNode | undefined;

/** Splits a link into its level, or 0 if it has no `#`s, and its node's name. */
export function splitLink(link: string): { level: number; name: string } {
  const level = /^#*/.exec(link)![0].length;
  const name = link.slice(level);
  return { level, name: name.slice(leadingSpace(name)) };
}

/**
 * A link with `#`s finds a node at exactly that level. One without finds the
 * node with the fewest `#`s. Of several at one level, the first counts. Names
 * are case-sensitive.
 */
export function indexNodes(nodes: ScriptNode[]): FindNode {
  const byName = Map.groupBy(nodes, ({ heading }) => heading.name.value);
  return (link) => {
    const { level, name } = splitLink(link);
    const matches = byName.get(name) ?? [];
    if (level > 0) return matches.find(({ heading }) => heading.level === level);
    return matches.reduce<ScriptNode | undefined>(
      (best, node) => (best && best.heading.level <= node.heading.level ? best : node),
      undefined,
    );
  };
}

/** The links written in a line. A line's responses are lines of their own, so theirs aren't included. */
export function linksIn(line: Line): Piece[] {
  if (line.kind === "query") return line.answers.map(({ link }) => link);
  return "link" in line ? [line.link] : [];
}

/** Whether a line is one a node can hold and Dialog plays. Without any, Dialog passes straight through the node. */
export function isPlayed(line: Line): line is Played {
  return "responses" in line;
}

/** Whether the player ever sees a line's responses. Dialog moves on from the other kinds at once. */
export function showsResponses(line: Played): boolean {
  return line.kind === "spoken" || line.kind === "line";
}

/** Where a conversation starts: the first node, unless the script's `==>` line finds another. */
export function findStart({ start, nodes }: Script, findNode: FindNode): ScriptNode | undefined {
  return findNode(start?.link.value ?? "") ?? nodes[0];
}

/**
 * Every node a conversation can get to from the script's start, whatever its
 * tests and functions give. Game code can also jump to a node, or start in
 * one, which a script doesn't show.
 */
export function findReachable(script: Script, findNode: FindNode): Set<ScriptNode> {
  const following = new Map(script.nodes.map((node, i) => [node, script.nodes[i + 1]]));
  const reached = new Set<ScriptNode>();
  const waiting = [findStart(script, findNode)];
  while (waiting.length > 0) {
    const node = waiting.pop();
    if (!node || reached.has(node)) continue;
    reached.add(node);
    const played = node.lines.filter(isPlayed);
    // Only a node with nothing to play leads to the one after it. Any other ends the conversation.
    if (played.length === 0) waiting.push(following.get(node));
    else waiting.push(...findExits(played, findNode));
  }
  return reached;
}

/** The nodes a node's lines lead to, up to a line that nothing gets past. */
function findExits(lines: Played[], findNode: FindNode): ScriptNode[] {
  const exits: ScriptNode[] = [];
  for (const [i, line] of lines.entries()) {
    const choices = showsResponses(line) ? line.responses.flatMap(linksIn) : linksIn(line);
    // Dialog ignores a blank link, though "#" alone can find a node with no name.
    const found = choices.map(({ value }) => (value ? findNode(value) : undefined));
    exits.push(...found.filter((node) => node !== undefined));

    // The line a LINE: function builds takes the next one's place, all but its link.
    const canBeReplaced = lines[i - 1]?.kind === "line";
    if (line.kind === "link" ? found[0] : !canBeReplaced && isLast(line, found)) break;
  }
  return exits;
}

/** Whether the conversation always leaves the node at this line. A link that finds nothing goes on to the next line. */
function isLast(line: Played, found: (ScriptNode | undefined)[]): boolean {
  if (line.kind === "exit") return true;
  // Dialog skips a query with no prompt.
  const asks = line.kind === "spoken" || (line.kind === "query" && line.prompt.value !== "");
  return asks && found.length > 0 && found.every(Boolean);
}
