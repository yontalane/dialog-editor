import type { EditorState, Text } from "@codemirror/state";
import { createEditorState } from "../editor/setup";
import type { Backend, Folder } from "./backend";
import { decode, encode, type TextFormat } from "./textFormat";

/** A script as it was when opened. A new object each time one is opened. */
export interface OpenScript {
  path: string;
  format: TextFormat;
  initialState: EditorState;
}

/** The open folder, the open script, and whether it has unsaved changes. */
export class Workspace {
  folder = $state.raw<Folder | null>(null);
  script = $state.raw<OpenScript | null>(null);
  dirty = $state(false);
  error = $state<string | null>(null);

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

  openFolder() {
    return this.#run(async () => {
      if (!(await this.#settleChanges())) return;
      const folder = await this.#backend.openFolder();
      if (!folder) return;
      const { compare } = new Intl.Collator(undefined, { numeric: true });
      this.folder = { ...folder, scripts: folder.scripts.toSorted(compare) };
      this.script = null;
      this.#text = this.#savedText = null;
      this.dirty = false;
    });
  }

  openScript(path: string) {
    return this.#run(async () => {
      if (path === this.script?.path || !(await this.#settleChanges())) return;
      const { text, format } = decode(await this.#backend.readScript(path));
      const initialState = createEditorState(text, format.lineEnding === null);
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
    return (await this.#run(() => this.#settleChanges())) ?? false;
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
