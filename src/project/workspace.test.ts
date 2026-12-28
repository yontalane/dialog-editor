import { Text } from "@codemirror/state";
import { beforeEach, expect, test } from "vitest";
import type { Backend, UnsavedChoice } from "./backend";
import { Workspace } from "./workspace.svelte";

let files: Record<string, string>;
let answer: UnsavedChoice;
let asked: number;
let writeFails: boolean;
let duringWrite: () => void;
let workspace: Workspace;

const backend: Backend = {
  openFolder: async () => ({ name: "town", scripts: Object.keys(files) }),
  readScript: async (script) => {
    if (!(script in files)) throw `Couldn't open ${script}`;
    return files[script];
  },
  writeScript: async (script, text) => {
    if (writeFails) throw `Couldn't save ${script}`;
    files[script] = text;
    duringWrite();
  },
  askUnsaved: async () => {
    asked++;
    return answer;
  },
};

const type = (text: string) => workspace.edited(Text.of(text.split("\n")));

beforeEach(async () => {
  files = { "Ch10.txt": "# Ten\n", "Ch2.txt": "# Two\r\nMa: Hi\r\n" };
  answer = "cancel";
  asked = 0;
  writeFails = false;
  duringWrite = () => {};
  workspace = new Workspace(backend);
  await workspace.openFolder();
  await workspace.openScript("Ch2.txt");
});

test("scripts are listed in reading order", () => {
  expect(workspace.folder?.scripts).toEqual(["Ch2.txt", "Ch10.txt"]);
});

test("typing marks the script unsaved, and undoing it clears the mark", () => {
  expect(workspace.dirty).toBe(false);
  type("# Two\nMa: Hello\n");
  expect(workspace.dirty).toBe(true);
  type("# Two\nMa: Hi\n");
  expect(workspace.dirty).toBe(false);
});

test("saving writes the text with the file's own line endings", async () => {
  type("# Two\nMa: Hello\n");
  await workspace.save();
  expect(files["Ch2.txt"]).toBe("# Two\r\nMa: Hello\r\n");
  expect(workspace.dirty).toBe(false);
});

test("text typed while a save is running stays unsaved", async () => {
  duringWrite = () => type("# Two\nMa: Hello there\n");
  type("# Two\nMa: Hello\n");
  await workspace.save();
  expect(workspace.dirty).toBe(true);
});

test("a failed save says so and keeps the changes", async () => {
  type("# Two\n");
  writeFails = true;
  await workspace.save();
  expect(workspace.error).toBe("Couldn't save Ch2.txt");
  expect(workspace.dirty).toBe(true);
  answer = "save";
  expect(await workspace.canClose()).toBe(false);
});

test("a script that can't be opened leaves the current one open", async () => {
  await workspace.openScript("gone.txt");
  expect(workspace.error).toBe("Couldn't open gone.txt");
  expect(workspace.script?.path).toBe("Ch2.txt");
});

test("nothing is asked when there are no changes", async () => {
  await workspace.openScript("Ch10.txt");
  await workspace.openFolder();
  expect(await workspace.canClose()).toBe(true);
  expect(asked).toBe(0);
});

test.each([
  ["save", "Ch10.txt", "# Edited\r\n"],
  ["discard", "Ch10.txt", "# Two\r\nMa: Hi\r\n"],
  ["cancel", "Ch2.txt", "# Two\r\nMa: Hi\r\n"],
] as const)("switching scripts with changes, answering %s", async (choice, open, onDisk) => {
  type("# Edited\n");
  answer = choice;
  await workspace.openScript("Ch10.txt");
  expect(asked).toBe(1);
  expect(workspace.script?.path).toBe(open);
  expect(files["Ch2.txt"]).toBe(onDisk);
  expect(workspace.dirty).toBe(choice === "cancel");
});

test.each([
  ["save", true],
  ["discard", true],
  ["cancel", false],
] as const)("closing with changes, answering %s", async (choice, closes) => {
  type("# Edited\n");
  answer = choice;
  expect(await workspace.canClose()).toBe(closes);
});
