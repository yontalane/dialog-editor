import { expect, test } from "vitest";
import { decode, encode } from "./textFormat";

test.each([
  ["Unix", "# A\nMa: Hi\n"],
  ["Windows", "# A\r\nMa: Hi\r\n"],
  ["old Mac", "# A\rMa: Hi\r"],
  ["mixed", "# A\r\nMa: Hi\nMa: Bye\r"],
  ["no final line ending", "# A\r\nMa: Hi"],
  ["one line", "# A"],
  ["empty", ""],
  ["byte order mark", "\uFEFF# A\r\nMa: Hi"],
])("%s text comes back unchanged", (_, contents) => {
  const { text, format } = decode(contents);
  expect(encode(text, format)).toBe(contents);
});

test("new lines get the file's own line ending", () => {
  const { text, format } = decode("# A\r\nMa: Hi\r\n");
  expect(text).toBe("# A\nMa: Hi\n");
  expect(encode(text + "Ma: Bye\n", format)).toBe("# A\r\nMa: Hi\r\nMa: Bye\r\n");
});
