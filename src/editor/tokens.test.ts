import { describe, expect, test } from "vitest";
import { corpus } from "../format/corpus";
import { parse } from "../format/parse";
import { tokenize } from "./tokens";

/** Each colored run as `kind:text`. */
function colors(source: string): string[] {
  return tokenize(parse(source), source).map(({ kind, from, to }) => `${kind}:${source.slice(from, to)}`);
}

/** The runs of one line, inside a node. */
function line(text: string): string[] {
  return colors(`# A\n${text}`).slice(2);
}

test.each<[string, string[]]>([
  ["// Note", ["comment:// Note"]],
  ["//@ pos: 1, 2", ["metadata://@ pos: 1, 2"]],
  ["Ma: Hi", ["speaker:Ma", "punctuation::"]],
  ["\\Do: Re", ["punctuation:\\", "speaker:Do", "punctuation::"]],
  ["Ma [Ma Happy]: Hi", ["speaker:Ma", "punctuation:[", "value:Ma Happy", "punctuation:]:"]],
  ["Ma [Sound = Coins]: a|:b", ["speaker:Ma", "punctuation:[", "key:Sound", "punctuation: = ", "value:Coins", "punctuation:]:", "punctuation:|:"]],
  ["Ma: <b><<name>></b> 1<2", ["speaker:Ma", "punctuation::", "tag:<b>", "inline:<<name>>", "tag:</b>"]],
  ["=> A", ["keyword:=>", "link:A"]],
  ["COUNT > 2 => A", ["keyword:COUNT", "operator:> 2", "punctuation:=>", "link:A"]],
  ["ADD COUNT: 1", ["keyword:ADD COUNT", "punctuation::", "value:1"]],
  ["SET: gold = 2", ["keyword:SET:", "variable:gold", "punctuation:=", "value:2"]],
  ["IF: gold >= 2 => A", ["keyword:IF:", "variable:gold", "operator:>=", "value:2", "punctuation:=>", "link:A"]],
  ["IFF: Has, 2 = true => A", ["keyword:IFF:", "function:Has", "punctuation:,", "value:2", "operator:=", "value:true", "punctuation:=>", "link:A"]],
  ["DO: Spend, 2", ["keyword:DO:", "function:Spend", "punctuation:,", "value:2"]],
  ["LINE: News", ["keyword:LINE:", "function:News"]],
  ["?: Buy? [select = 1] || Rolls && Yes => A", ["keyword:?:", "punctuation:[", "key:select", "punctuation: = ", "value:1", "punctuation:]", "punctuation:||", "punctuation:&&", "punctuation:=>", "link:A"]],
  ["EXIT", ["keyword:EXIT"]],
  ["nothing", ["dropped:nothing"]],
])("%s", (source, expected) => {
  expect(line(source)).toEqual(expected);
});

test("a response", () => {
  expect(line("Ma: Hi\n- Yes => A").slice(2)).toEqual(["keyword:-", "punctuation:=>", "link:A"]);
});

test("a heading and a start line", () => {
  expect(colors("==> A\n## A")).toEqual(["keyword:==>", "link:A", "keyword:##", "heading:A"]);
});

test("a join keeps the colors on both sides of it", () => {
  expect(line("=> Long\n  -- Name")).toEqual(["keyword:=>", "link:Long", "join:\n  --", "link: Name"]);
});

describe.each([...corpus])("%s", (_, text) => {
  test("runs are in order, inside the text and never overlap", () => {
    let end = 0;
    for (const { from, to } of tokenize(parse(text), text)) {
      expect(from).toBeGreaterThanOrEqual(end);
      expect(to).toBeGreaterThan(from);
      end = to;
    }
    expect(end).toBeLessThanOrEqual(text.length);
  });
});
