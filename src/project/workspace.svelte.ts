import type { EditorState, Text } from "@codemirror/state";
import { createEditorState } from "../editor/setup";
import type { Backend, Folder, Recent } from "./backend";
import { decode, encode, type TextFormat } from "./textFormat";

/** A script as it was when opened. A new object each time one is opened. */
export interface OpenScript {
  path: string;
  format: TextFormat;
  initialState: EditorState;
}

/** The recent folders, the open one and its open script, and whether that has unsaved changes. */
export class Workspace {
  folder = $state.raw<Folder | null>(null);
  script = $state.raw<OpenScript | null>(null);
  dirty = $state(false);
  error = $state<string | null>(null);
  recents = $state.raw<Recent[]>([]);
  /** Whether the `//@` lines are shown, as the View menu has it. */
  showMetadata = $state(false);
  /** True while a recent folder is being read, which can wait on a system prompt. */
  opening = $state(false);

  #backend: Backend;
  #text: Text | null = null;
  #savedText: Text | null = null;
  #busy = false;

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
      const { text, format } = decode(await this.#backend.readScript(path));
      const initialState = createEditorState(text, format.lineEnding);
      this.#text = this.#savedText = initialState.doc;
      this.script = { path, format, initialState };
      this.dirty = false;
    });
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
    const { compare } = new Intl.Collator(undefined, { numeric: true });
    this.#reset({ ...folder, scripts: folder.scripts.toSorted(compare) });
    this.recents = (await this.#backend.preferences()).recents;
  }

  #reset(folder: Folder | null) {
    this.folder = folder;
    this.script = null;
    this.#text = this.#savedText = null;
    this.dirty = false;
  }

  async #save() {
    if (!this.script || !this.dirty) return;
    // Typing can go on during the write, so what's saved is this text, not the latest.
    const text = this.#text!;
    await this.#backend.writeScript(this.script.path, encode(text.toString(), this.script.format));
    this.#savedText = text;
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
    }
  }
}
