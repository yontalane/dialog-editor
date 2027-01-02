import { expect, test } from "vitest";
import { characters, entries, parseData, serializeData } from "./projectData";

test("saving keeps unknown fields, order, indentation, line endings and the byte order mark", () => {
  const contents = '\uFEFF{\r\n\t"later": [1, { "a": null }],\r\n\t"version": 2\r\n}';
  const data = parseData(contents);
  expect(serializeData(data)).toBe(
    '\uFEFF{\r\n\t"later": [\r\n\t\t1,\r\n\t\t{\r\n\t\t\t"a": null\r\n\t\t}\r\n\t],\r\n\t"version": 2\r\n}',
  );
});

test("entries of the wrong shape are left out, not failed on", () => {
  const data = parseData('{"characters": [{"name": "Ma", "x": 1}, {}, 3], "variables": {"a": "b"}, "functions": []}');
  expect(characters(data).map(({ name }) => name)).toEqual(["Ma"]);
  expect(entries(data, "variables")).toEqual([{ name: "a", data: {} }]);
  expect(entries(data, "functions")).toEqual([]);
  expect(entries(data, "keywords")).toEqual([]);
});

test("anything but an object is refused", () => {
  expect(() => parseData("[]")).toThrow();
  expect(() => parseData("{")).toThrow();
});
