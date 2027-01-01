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
let recents: string[];
let slowOpen: Promise<void> | undefined;

const folder = () => ({ name: "town", isProject: false, scripts: Object.keys(files) });

const backend: Backend = {
  openFolder: async () => {
    recents = ["/town", ...recents.filter((path) => path !== "/town")];
    return folder();
  },
  openRecent: async (path) => {
    await slowOpen;
    if (path === "/gone") throw "Couldn't open gone";
    return folder();
  },
  forgetRecent: async (path) => {
    recents = recents.filter((recent) => recent !== path);
  },
  preferences: async () => ({ recents: recents.map((path) => ({ name: path.slice(1), path })), showMetadata: true }),
  readScript: async (script) => {
    if (!(script in files)) throw `Couldn't open ${script}`;
    return files[script];
  },
  writeScript: async (script, text) => {
    if (writeFails) throw `Couldn't save ${script}`;
    files[script] = text;
    duringWrite();
  },
  stayOpen: async () => {},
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
  recents = ["/gone"];
  slowOpen = undefined;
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

const recentPaths = () => workspace.recents.map(({ path }) => path);

test("what's remembered for the user is read at the start", async () => {
  workspace = new Workspace(backend);
  await workspace.loadPreferences();
  expect(recentPaths()).toEqual(["/town", "/gone"]);
  expect(workspace.showMetadata).toBe(true);
});

test("opening a folder puts it at the top of the recent ones", () => {
  expect(recentPaths()).toEqual(["/town", "/gone"]);
});

test("a recent folder that can't be opened leaves things as they were", async () => {
  await workspace.openRecent("/gone");
  expect(workspace.error).toBe("Couldn't open gone");
  expect(workspace.script?.path).toBe("Ch2.txt");
  expect(workspace.opening).toBe(false);
  await workspace.forgetRecent("/gone");
  expect(recentPaths()).toEqual(["/town"]);
});

test.each([
  ["save", false],
  ["discard", false],
  ["cancel", true],
] as const)("closing the project with changes, answering %s", async (choice, stays) => {
  type("# Edited\n");
  answer = choice;
  await workspace.closeFolder();
  expect(workspace.folder !== null).toBe(stays);
  expect(workspace.dirty).toBe(stays);
});

test("the window can close while a folder is still opening", async () => {
  let finish!: () => void;
  slowOpen = new Promise((resolve) => (finish = resolve));
  const opened = workspace.openRecent("/town");
  expect(await workspace.canClose()).toBe(true);
  finish();
  await opened;
});
