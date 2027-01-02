import { Text } from "@codemirror/state";
import { beforeEach, expect, test } from "vitest";
import type { AssetFiles, Backend, ConflictChoice, PackageFile, UnsavedChoice } from "./backend";
import { Workspace } from "./workspace.svelte";

let files: Record<string, string>;
let answer: UnsavedChoice;
let asked: number;
let conflictAnswer: ConflictChoice;
let conflicts: number;
let duringReread: () => void;
let writeFails: boolean;
let duringWrite: () => void;
let workspace: Workspace;
let recents: string[];
let slowOpen: Promise<void> | undefined;
let data: string | null;
let beforeDataWrite: () => void;
let packageFiles: PackageFile[];
let assetFiles: AssetFiles;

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
  rereadScript: async (script) => {
    const contents = files[script] ?? null;
    await Promise.resolve();
    duringReread();
    return contents;
  },
  listScripts: async () => Object.keys(files).filter((script) => files[script].includes("#")),
  writeScript: async (script, text, expected) => {
    if (writeFails) throw `Couldn't save ${script}`;
    if (expected !== null && script in files && files[script] !== expected) return false;
    files[script] = text;
    duringWrite();
    return true;
  },
  readData: async () => (data === null ? null : { path: "dialog_data.json", text: data }),
  writeData: async (text, expected) => {
    beforeDataWrite();
    if (data !== expected) return false;
    data = text;
    return true;
  },
  readPackageData: async () => packageFiles,
  listAssets: async () => assetFiles,
  readImports: async (images) => images.map(() => null),
  readAsset: async () => new ArrayBuffer(),
  stayOpen: async () => {},
  askUnsaved: async () => {
    asked++;
    return answer;
  },
  askConflict: async () => {
    conflicts++;
    return conflictAnswer;
  },
};

const type = (text: string) => workspace.edited(Text.of(text.split("\n")));

beforeEach(async () => {
  files = { "Ch10.txt": "# Ten\n", "Ch2.txt": "# Two\r\nMa: Hi\r\n" };
  answer = "cancel";
  asked = 0;
  conflictAnswer = "cancel";
  conflicts = 0;
  duringReread = () => {};
  writeFails = false;
  duringWrite = () => {};
  recents = ["/gone"];
  slowOpen = undefined;
  data = null;
  packageFiles = [];
  assetFiles = { images: [], sounds: [] };
  beforeDataWrite = () => {};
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

const MINE = "# Two\nMa: Mine\n";
const THEIRS = "# Two\r\nMa: Theirs\r\n";

/** Something else changes the open script, and the watcher reports it. */
async function changeOnDisk(contents: string) {
  files["Ch2.txt"] = contents;
  await workspace.folderChanged();
}

test("the list follows scripts added and removed", async () => {
  files["Ch1.txt"] = "# One";
  delete files["Ch10.txt"];
  await workspace.folderChanged();
  expect(workspace.folder?.scripts).toEqual(["Ch1.txt", "Ch2.txt"]);
  expect(workspace.diskProblem).toBe(null);
});

test("the open script stays listed without a heading", async () => {
  await changeOnDisk("Ma: Hi\r\n");
  expect(workspace.folder?.scripts).toEqual(["Ch2.txt", "Ch10.txt"]);
});

test("a change on disk is taken in when there's nothing unsaved", async () => {
  const { script } = workspace;
  await changeOnDisk(THEIRS);
  expect(workspace.reloaded?.toString()).toBe("# Two\nMa: Theirs\n");
  expect(workspace.script).toBe(script);
  expect(workspace.dirty).toBe(false);
  expect(workspace.diskProblem).toBe(null);
  type(MINE);
  await workspace.save();
  expect(conflicts).toBe(0);
  expect(files["Ch2.txt"]).toBe("# Two\r\nMa: Mine\r\n");
});

test("a change of line endings opens the script afresh, and saving keeps the new ones", async () => {
  const { script } = workspace;
  await changeOnDisk("# Two\nMa: Hi\n");
  expect(workspace.script).not.toBe(script);
  type(MINE);
  await workspace.save();
  expect(files["Ch2.txt"]).toBe(MINE);
});

test("the app's own save isn't taken for someone else's change", async () => {
  type(MINE);
  await workspace.save();
  type("# Two\nMa: More\n");
  await workspace.folderChanged();
  expect(workspace.diskProblem).toBe(null);
  expect(workspace.reloaded).toBe(null);
  expect(workspace.dirty).toBe(true);
});

test("a change on disk leaves unsaved changes alone and says so", async () => {
  type(MINE);
  await changeOnDisk(THEIRS);
  expect(workspace.diskProblem).toBe("changed");
  expect(workspace.reloaded).toBe(null);
  expect(workspace.dirty).toBe(true);
  // Changed back again: there's no longer a problem.
  await changeOnDisk("# Two\r\nMa: Hi\r\n");
  expect(workspace.diskProblem).toBe(null);
});

test("reloading takes the file's text", async () => {
  type(MINE);
  await changeOnDisk(THEIRS);
  await workspace.reload();
  expect(workspace.reloaded?.toString()).toBe("# Two\nMa: Theirs\n");
  expect(workspace.dirty).toBe(false);
  expect(workspace.diskProblem).toBe(null);
});

test("keeping mine lets the next save replace the file without asking", async () => {
  type(MINE);
  await changeOnDisk(THEIRS);
  workspace.keepMine();
  expect(workspace.diskProblem).toBe(null);
  expect(workspace.dirty).toBe(true);
  await workspace.save();
  expect(conflicts).toBe(0);
  expect(files["Ch2.txt"]).toBe("# Two\r\nMa: Mine\r\n");
});

test("a change after keeping mine is a new one", async () => {
  type(MINE);
  await changeOnDisk(THEIRS);
  workspace.keepMine();
  await changeOnDisk("# Again\r\n");
  expect(workspace.diskProblem).toBe("changed");
});

test("the same change made in both places is no conflict", async () => {
  type("# Two\nMa: Theirs\n");
  await changeOnDisk(THEIRS);
  expect(workspace.diskProblem).toBe(null);
  expect(workspace.dirty).toBe(false);
});

test.each([
  ["overwrite", "# Two\r\nMa: Mine\r\n", false],
  ["reload", THEIRS, false],
  ["cancel", THEIRS, true],
] as const)("saving over a change nobody reported, answering %s", async (choice, onDisk, dirty) => {
  type(MINE);
  files["Ch2.txt"] = THEIRS;
  conflictAnswer = choice;
  await workspace.save();
  expect(conflicts).toBe(1);
  expect(files["Ch2.txt"]).toBe(onDisk);
  expect(workspace.dirty).toBe(dirty);
  expect(workspace.reloaded !== null).toBe(choice === "reload");
});

test("cancelling a conflict keeps the window open", async () => {
  type(MINE);
  files["Ch2.txt"] = THEIRS;
  answer = "save";
  expect(await workspace.canClose()).toBe(false);
  conflictAnswer = "overwrite";
  expect(await workspace.canClose()).toBe(true);
});

test("a deleted script stays open, and saving puts it back", async () => {
  delete files["Ch2.txt"];
  await workspace.folderChanged();
  expect(workspace.diskProblem).toBe("missing");
  expect(workspace.script?.path).toBe("Ch2.txt");
  await workspace.save();
  expect(files["Ch2.txt"]).toBe("# Two\r\nMa: Hi\r\n");
  expect(workspace.diskProblem).toBe(null);
});

test("a deleted script can be closed", async () => {
  delete files["Ch2.txt"];
  await workspace.folderChanged();
  await workspace.closeScript();
  expect(workspace.script).toBe(null);
  expect(workspace.diskProblem).toBe(null);
  expect(workspace.folder).not.toBe(null);
});

test("a change reported during an action is looked at after it", async () => {
  type(MINE);
  duringWrite = () => {
    duringWrite = () => {};
    files["Ch2.txt"] = THEIRS;
    workspace.folderChanged();
  };
  await workspace.save();
  await expect.poll(() => workspace.reloaded?.toString()).toBe("# Two\nMa: Theirs\n");
  expect(workspace.dirty).toBe(false);
});

test("text typed while the disk is being checked isn't lost", async () => {
  duringReread = () => type(MINE);
  await changeOnDisk(THEIRS);
  expect(workspace.diskProblem).toBe("changed");
  expect(workspace.reloaded).toBe(null);
});

test("a save while the disk is being checked makes it check again", async () => {
  type(MINE);
  duringReread = () => {
    duringReread = () => {};
    workspace.save();
  };
  await workspace.folderChanged();
  await expect.poll(() => workspace.dirty).toBe(false);
  expect(workspace.diskProblem).toBe(null);
  expect(files["Ch2.txt"]).toBe("# Two\r\nMa: Mine\r\n");
});

const usedIn = async (speaker: string) => {
  await workspace.indexed();
  return workspace.indexes().speakers.get(speaker)?.uses.map(({ script }) => script);
};

test("the indexes cover every script, and the open one as it is in the editor", async () => {
  expect(await usedIn("Ma")).toEqual(["Ch2.txt"]);
  type("# Two\nPa: Hi\n");
  expect(await usedIn("Ma")).toBeUndefined();
  expect(await usedIn("Pa")).toEqual(["Ch2.txt"]);
});

test("the indexes follow the disk, and drop unsaved text with its script", async () => {
  files["Ch10.txt"] = "# Ten\nJo: Hey\n";
  await workspace.folderChanged();
  expect(await usedIn("Jo")).toEqual(["Ch10.txt"]);
  delete files["Ch10.txt"];
  await workspace.folderChanged();
  expect(await usedIn("Jo")).toBeUndefined();

  type("# Two\nPa: Hi\n");
  answer = "discard";
  await workspace.closeScript();
  expect(await usedIn("Pa")).toBeUndefined();
  expect(await usedIn("Ma")).toEqual(["Ch2.txt"]);
});

test("dialog_data.json is read, and made when first changed", async () => {
  await workspace.indexed();
  expect(workspace.data).toBeNull();
  await workspace.updateData((json) => (json.variables = { met: {} }));
  expect(data).toBe('{\n  "version": 1,\n  "variables": {\n    "met": {}\n  }\n}\n');
  expect(workspace.indexes().variables.get("met")?.declared).not.toBeNull();
});

test("a change made elsewhere while saving dialog_data.json is kept", async () => {
  data = '{"mine": 1}';
  beforeDataWrite = () => {
    beforeDataWrite = () => {};
    data = '{"theirs": 2}';
  };
  await workspace.updateData((json) => (json.added = true));
  expect(JSON.parse(data!)).toEqual({ theirs: 2, added: true });
});

test("a broken dialog_data.json is reported and never written over", async () => {
  data = "{";
  await workspace.folderChanged();
  await workspace.indexed();
  expect(workspace.error).toContain("mistake");
  await workspace.updateData((json) => (json.added = true));
  expect(data).toBe("{");
  expect(await usedIn("Ma")).toEqual(["Ch2.txt"]);
});

const packaged = (name: string, json: object) => ({ package: name, path: "dialog_data.json", text: JSON.stringify(json) });

test("packages' entries are read under the project's, and a broken file is reported", async () => {
  packageFiles = [
    packaged("com.a", { functions: { Join: { description: "theirs" } } }),
    { package: "com.b", path: "dialog_data.json", text: "{" },
  ];
  await workspace.folderChanged();
  await workspace.indexed();
  expect(workspace.indexes().functions.get("Join")?.declared?.package).toBe("com.a");
  expect(workspace.error).toContain("dialog_data.json in com.b has a mistake");

  await workspace.updateData((json) => (json.functions = { Join: { description: "mine" } }));
  expect(workspace.indexes().functions.get("Join")?.declared).toMatchObject({ package: null, data: { description: "mine" } });

  await workspace.closeFolder();
  expect(workspace.packages).toEqual([]);
});

test("the assets follow the disk and dialog_data.json, and go with the folder", async () => {
  assetFiles = { images: ["Resources/mira.png", "Art/park.png"], sounds: [] };
  await workspace.folderChanged();
  await workspace.indexed();
  expect(workspace.assets.portraits.list.map(({ name }) => name)).toEqual(["mira"]);

  data = '{"assets": {"portraits": {"folders": ["Art"]}}}';
  await workspace.folderChanged();
  await workspace.indexed();
  expect(workspace.assets.portraits.list.map(({ name }) => name)).toEqual(["park"]);

  await workspace.closeFolder();
  expect(workspace.assets.portraits.list).toEqual([]);
});
