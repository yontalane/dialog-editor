import { expect, test } from "vitest";
import { corpus, expected } from "./corpus";
import { convert } from "./dialogData";
import { parse } from "./parse";

test("every corpus script has a result from Dialog, and every result a script", () => {
  expect([...expected.keys()].sort()).toEqual([...corpus.keys()].sort());
});

test.each([...corpus])("%s: reads as it does in Dialog, warnings included", (name, source) => {
  expect(convert(parse(source))).toStrictEqual(expected.get(name));
});
