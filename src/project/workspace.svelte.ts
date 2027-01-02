import { type EditorState, Text } from "@codemirror/state";
import { createEditorState } from "../editor/setup";
import type { Backend, Folder, Recent } from "./backend";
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

  constructor(backend: Backend) {
    this.#backend = backend;
  }

  /** The editor reports its text here after every change. */
  edited(text: Text) {
    this.#text = text;
    this.dirty = !text.eq(this.#savedText!);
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
    this.recents = (await this.#backend.preferences()).recents;
  }

  #reset(folder: Folder | null) {
    this.folder = folder;
    this.#clearScript();
  }

  #clearScript() {
    this.script = null;
    this.#text = this.#savedText = this.reloaded = null;
    this.#format = this.#onDisk = null;
    this.dirty = false;
    this.#settled();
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
