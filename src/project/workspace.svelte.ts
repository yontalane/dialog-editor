import { type EditorState, Text } from "@codemirror/state";
import { createEditorState } from "../editor/setup";
import { type Assets, findAssets, NO_ASSETS } from "./assets";
import type { Backend, Folder, Recent } from "./backend";
import { type Indexes, ProjectIndex } from "./indexes";
import { emptyData, type Json, type PackageData, parseData, type ProjectData, serializeData } from "./projectData";
import { decode, encode, type TextFormat } from "./textFormat";

/** A script as it was when opened. A new object each time one is opened. */
export interface OpenScript {
  path: string;
  initialState: EditorState;
}

/** How the open script's file is at odds with the editor, if it is. */
export type DiskProblem = "changed" | "missing";

/** The recent folders, the open one and its open script, and whether that has unsaved changes. */
export class Workspace {
  folder = $state.raw<Folder | null>(null);
  script = $state.raw<OpenScript | null>(null);
  dirty = $state(false);
  error = $state<string | null>(null);
  /**
   * `changed` if the file changed while the script had unsaved changes, and
   * `missing` if it was moved or deleted.
   */
  diskProblem = $state<DiskProblem | null>(null);
  /** New text for the open script, for the editor to put in place of its own. */
  reloaded = $state.raw<Text | null>(null);
  recents = $state.raw<Recent[]>([]);
  /** Whether the `//@` lines are shown, as the View menu has it. */
  showMetadata = $state(false);
  /** The project's `dialog_data.json`, or `null` if it has none or it can't be read. */
  data = $state.raw<ProjectData | null>(null);
  /** The files the project's packages ship, in the manifest's order. */
  packages = $state.raw<PackageData[]>([]);
  /** The portraits, sounds and asset groups that scripts can name. */
  assets = $state.raw<Assets>(NO_ASSETS);
  /** Goes up whenever {@link indexes} may give something new. */
  indexRevision = $state(0);
  /** True while a recent folder is being read, which can wait on a system prompt. */
  opening = $state(false);

  #backend: Backend;
  #text: Text | null = null;
  #savedText: Text | null = null;
  #format: TextFormat | null = null;
  /** What the file held when it was last read or saved. Anything else there is someone else's change. */
  #onDisk: string | null = null;
  /** What the user was told the file changed to. */
  #conflicting: string | null = null;
  #busy = false;
  #stale = false;
  #checking = false;
  #index = new ProjectIndex();
  #indexing = Promise.resolve();

  constructor(backend: Backend) {
    this.#backend = backend;
  }

  /** The editor reports its text here after every change. */
  edited(text: Text) {
    this.#text = text;
    this.dirty = !text.eq(this.#savedText!);
    this.indexRevision++;
  }

  /**
   * Where everything is used across the project, with the open script as the
   * editor has it. What reads this should also read {@link indexRevision}.
   */
  indexes(): Indexes {
    const open = this.script && { path: this.script.path, text: this.#text!.toString() };
    return this.#index.build(this.data, this.packages, open);
  }

  /** Resolves once the indexes have taken in everything asked of them so far. */
  indexed(): Promise<void> {
    return this.#indexing;
  }

  /**
   * Changes `dialog_data.json`, making it if there's none. `change` edits the
   * JSON as it is on disk at that moment, so it may run more than once.
   */
  updateData(change: (json: Json) => void): Promise<void> {
    return this.#queue(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const file = await this.#backend.readData();
        let data: ProjectData;
        try {
          data = file ? parseData(file.text) : emptyData();
        } catch (error) {
          throw `Couldn't save ${file!.path}, which has a mistake in it: ${(error as Error).message}`;
        }
        change(data.json);
        if (await this.#backend.writeData(serializeData(data), file?.text ?? null)) {
          this.data = data;
          this.indexRevision++;
          return;
        }
      }
      throw "Couldn't save dialog_data.json: something else keeps changing it.";
    });
  }

  /** Reads what's remembered for this user. Call once, at the start. */
  async loadPreferences() {
    try {
      const { recents, showMetadata } = await this.#backend.preferences();
      this.recents = recents;
      this.showMetadata = showMetadata;
    } catch (error) {
      this.error = String(error);
    }
  }

  openFolder() {
    return this.#run(async () => {
      if (!(await this.#settleChanges())) return;
      const folder = await this.#backend.openFolder();
      if (folder) await this.#show(folder);
    });
  }

  openRecent(path: string) {
    return this.#run(async () => {
      if (!(await this.#settleChanges())) return;
      this.opening = true;
      try {
        await this.#show(await this.#backend.openRecent(path));
      } finally {
        this.opening = false;
      }
    });
  }

  /** Takes a folder off the recent ones. */
  forgetRecent(path: string) {
    return this.#run(async () => {
      await this.#backend.forgetRecent(path);
      this.recents = this.recents.filter((recent) => recent.path !== path);
    });
  }

  /** Goes back to the start screen. */
  closeFolder() {
    return this.#run(async () => {
      if (await this.#settleChanges()) this.#reset(null);
    });
  }

  openScript(path: string) {
    return this.#run(async () => {
      if (path === this.script?.path || !(await this.#settleChanges())) return;
      this.#open(path, await this.#backend.readScript(path));
    });
  }

  closeScript() {
    return this.#run(async () => {
      if (await this.#settleChanges()) this.#clearScript();
    });
  }

  /** Replaces the open script's text with what's on disk, unsaved changes included. */
  reload() {
    return this.#run(() => this.#reload());
  }

  /** Settles for the editor's text over the change on disk, which the next save will replace. */
  keepMine() {
    if (this.#busy || this.#conflicting === null) return;
    this.#onDisk = this.#conflicting;
    this.#savedText = toText(decode(this.#onDisk).text);
    this.#settled();
    this.edited(this.#text!);
  }

  /** Call when files in the open folder may have changed, for whatever reason. */
  async folderChanged() {
    this.#stale = true;
    // An action that's under way comes back to this when it's done.
    if (this.#checking) return;
    this.#checking = true;
    while (this.#stale && !this.#busy && this.folder) {
      this.#stale = false;
      try {
        this.#refreshIndex();
        await this.#checkDisk();
      } catch (error) {
        this.error = String(error);
      }
    }
    this.#checking = false;
  }

  save() {
    return this.#run(() => this.#save());
  }

  /** Whether the window may close: false if the user cancels or a save fails. */
  async canClose(): Promise<boolean> {
    // With nothing to lose, closing doesn't wait on a folder that's slow to open.
    if (!this.dirty) return true;
    return (await this.#run(() => this.#settleChanges())) ?? false;
  }

  async #show(folder: Folder) {
    this.#reset({ ...folder, scripts: inReadingOrder(folder.scripts) });
    this.#refreshIndex();
    this.recents = (await this.#backend.preferences()).recents;
  }

  #reset(folder: Folder | null) {
    this.folder = folder;
    this.#clearScript();
    this.data = null;
    this.packages = [];
    this.assets = NO_ASSETS;
    this.#index = new ProjectIndex();
    this.indexRevision++;
  }

  #clearScript() {
    this.script = null;
    this.#text = this.#savedText = this.reloaded = null;
    this.#format = this.#onDisk = null;
    this.dirty = false;
    this.#settled();
    this.indexRevision++;
  }

  /**
   * Reads every script and `dialog_data.json` file again, and finds the assets.
   * It runs behind whatever else is going on, so a large project doesn't hold
   * anything up.
   */
  #refreshIndex() {
    const index = this.#index;
    this.#queue(async () => {
      // A folder closed or replaced meanwhile has an index of its own.
      if (index !== this.#index) return;
      const scripts = await this.#backend.listScripts();
      const texts = await Promise.all(
        // One that can't be read is left out. Opening it says why.
        scripts.map((path) => this.#backend.rereadScript(path).catch(() => null)),
      );
      const problems: string[] = [];
      const parsed = (name: string, text: string) => {
        try {
          return parseData(text);
        } catch (error) {
          problems.push(`${name} has a mistake in it, so it's being ignored: ${(error as Error).message}`);
          return null;
        }
      };
      let data: ProjectData | null = null;
      try {
        const file = await this.#backend.readData();
        if (file) data = parsed(file.path, file.text);
      } catch (error) {
        problems.push(String(error));
      }
      let packages: PackageData[] = [];
      try {
        packages = (await this.#backend.readPackageData()).flatMap((file) => {
          const data = parsed(`${file.path} in ${file.package}`, file.text);
          return data ? [{ package: file.package, data }] : [];
        });
      } catch (error) {
        problems.push(String(error));
      }
      let assets = NO_ASSETS;
      try {
        const files = await this.#backend.listAssets();
        assets = await findAssets(files, data, (images) => this.#backend.readImports(images));
      } catch (error) {
        problems.push(String(error));
      }
      if (index !== this.#index) return;
      index.keep(scripts.filter((_, i) => texts[i] !== null));
      scripts.forEach((path, i) => {
        const contents = texts[i];
        if (contents !== null) index.set(path, decode(contents).text);
      });
      this.data = data;
      this.packages = packages;
      this.assets = assets;
      if (problems.length) this.error = problems.join(" ");
      this.indexRevision++;
    });
  }

  /** Runs reads and writes of the project's files one after another. */
  #queue(action: () => Promise<void>): Promise<void> {
    const done = this.#indexing.then(action);
    this.#indexing = done.catch((error) => {
      this.error = String(error);
    });
    return this.#indexing;
  }

  #open(path: string, contents: string) {
    const { text, format } = decode(contents);
    const initialState = createEditorState(text, format.lineEnding);
    this.#text = this.#savedText = initialState.doc;
    this.#format = format;
    this.#onDisk = contents;
    this.script = { path, initialState };
    this.reloaded = null;
    this.dirty = false;
    this.#settled();
  }

  #settled() {
    this.diskProblem = null;
    this.#conflicting = null;
  }

  /** Takes the file's new contents in place of the editor's text. */
  #take(contents: string) {
    const { text, format } = decode(contents);
    // The editor's state is made for one kind of line ending, so a new kind needs a new one.
    if (format.lineEnding !== this.#format!.lineEnding) return this.#open(this.script!.path, contents);
    this.#format = format;
    this.#onDisk = contents;
    this.#text = this.#savedText = this.reloaded = toText(text);
    this.dirty = false;
    this.#settled();
  }

  async #reload() {
    if (this.script) this.#take(await this.#backend.readScript(this.script.path));
  }

  async #checkDisk() {
    const { script } = this;
    const onDisk = this.#onDisk;
    const [scripts, contents] = await Promise.all([
      this.#backend.listScripts(),
      script && this.#backend.rereadScript(script.path),
    ]);
    // What was read may be out of date if the user did something meanwhile.
    if (this.#busy || !this.folder || script !== this.script || onDisk !== this.#onDisk) {
      this.#stale = true;
      return;
    }
    // The open script stays listed even if its last heading is gone for now.
    if (script && contents !== null && !scripts.includes(script.path)) scripts.push(script.path);
    this.folder = { ...this.folder, scripts: inReadingOrder(scripts) };
    if (!script) return;
    if (contents === null) {
      this.#settled();
      this.diskProblem = "missing";
    } else if (contents === this.#onDisk) {
      this.#settled();
    } else if (contents === encode(this.#text!.toString(), this.#format!)) {
      // The same change made in both places.
      this.#onDisk = contents;
      this.#savedText = this.#text;
      this.#settled();
      this.dirty = false;
    } else if (this.dirty) {
      this.diskProblem = "changed";
      this.#conflicting = contents;
    } else {
      this.#take(contents);
    }
  }

  async #save() {
    if (!this.script || (!this.dirty && this.diskProblem !== "missing")) return;
    // Typing can go on during the write, so what's saved is this text, not the latest.
    const text = this.#text!;
    const { path } = this.script;
    const contents = encode(text.toString(), this.#format!);
    if (!(await this.#backend.writeScript(path, contents, this.#onDisk))) {
      const choice = await this.#backend.askConflict(path);
      if (choice === "reload") await this.#reload();
      if (choice !== "overwrite") return;
      await this.#backend.writeScript(path, contents, null);
    }
    this.#onDisk = contents;
    this.#savedText = text;
    // Without waiting for the watcher, in case the script is closed first.
    this.#index.set(path, text.toString());
    this.#settled();
    this.edited(this.#text!);
  }

  /** Offers to save unsaved changes. True once they no longer matter. */
  async #settleChanges(): Promise<boolean> {
    if (!this.script || !this.dirty) return true;
    const choice = await this.#backend.askUnsaved(this.script.path);
    if (choice === "save") {
      await this.#save();
      return !this.dirty;
    }
    return choice === "discard";
  }

  /** One action at a time: a second one, while the first waits on a dialog or the disk, is dropped. */
  async #run<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (this.#busy) return;
    this.#busy = true;
    this.error = null;
    try {
      return await action();
    } catch (error) {
      this.error = String(error);
    } finally {
      this.#busy = false;
      if (this.#stale) this.folderChanged();
    }
  }
}

const { compare } = new Intl.Collator(undefined, { numeric: true });
const inReadingOrder = (scripts: string[]) => scripts.toSorted(compare);

/** Text from {@link decode}, whose lines all end in `\n`. */
const toText = (text: string) => Text.of(text.split("\n"));
