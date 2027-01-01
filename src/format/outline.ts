/** A script's nodes, nested by level. */
import type { Script, ScriptNode } from "./tree";

export interface OutlineItem {
  node: ScriptNode;
  children: OutlineItem[];
}

/**
 * A node holds the ones after it whose level is lower than its own (fewer
 * `#`s), up to the next that's at its level or higher: `## Chapter` holds the
 * `#` nodes that follow it.
 */
export function outline({ nodes }: Script): OutlineItem[] {
  const top: OutlineItem[] = [];
  const open: OutlineItem[] = [];
  for (const node of nodes) {
    while (open.length > 0 && open.at(-1)!.node.heading.level <= node.heading.level) open.pop();
    const item: OutlineItem = { node, children: [] };
    (open.at(-1)?.children ?? top).push(item);
    open.push(item);
  }
  return top;
}

/**
 * How many nodes each line of the text is inside, which is how many bars the
 * editor draws beside it. A node's bar runs from the line under its heading to
 * its last line with text, the nodes it holds included.
 */
export function nestingDepths(items: OutlineItem[], lines: string[]): number[] {
  const depths = new Array<number>(lines.length).fill(0);
  /** `end` is the index of the first line after these nodes. */
  const walk = (items: OutlineItem[], depth: number, end: number) => {
    items.forEach(({ node, children }, i) => {
      const first = node.heading.number;
      const next = i + 1 < items.length ? items[i + 1].node.heading.number - 1 : end;
      let last = next;
      while (last > first && !lines[last - 1].trim()) last--;
      depths.fill(depth + 1, first, last);
      // The children's bars go over this one's.
      walk(children, depth + 1, next);
    });
  };
  walk(items, 0, lines.length);
  return depths;
}
