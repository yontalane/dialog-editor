import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";

export interface Folder {
  name: string;
  /** Whether it's a Unity project, whose scripts are all under `Assets/`. */
  isProject: boolean;
  /** Paths relative to the folder, with `/` between the parts. */
  scripts: string[];
}

/** A recently opened folder. */
export interface Recent {
  name: string;
  path: string;
}

/** What's remembered for this user. */
export interface Preferences {
  /** Latest first. */
  recents: Recent[];
  showMetadata: boolean;
}

/** The project's `dialog_data.json` as it is on disk. */
export interface DataFile {
  path: string;
  text: string;
}

/** A package's `dialog_data.json`. */
export interface PackageFile {
  /** The package's name. */
  package: string;
  /** Relative to the package. */
  path: string;
  text: string;
}

/** The open folder's pictures and sounds, each in order of path. */
export interface AssetFiles {
  images: string[];
  sounds: string[];
}

/** A part of an image, in pixels. */
export interface Slice {
  name: string;
  x: number;
  /** As in Unity, from the image's bottom edge up to the slice's. */
  y: number;
  width: number;
  height: number;
}

/** How Unity imports an image. */
export interface ImageImport {
  /** False for an ordinary texture, or an image with no slices that's set to have some. */
  isSprite: boolean;
  /** Empty for an image that's one sprite. */
  slices: Slice[];
}

export type UnsavedChoice = "save" | "discard" | "cancel";
export type ConflictChoice = "overwrite" | "reload" | "cancel";

/** What the interface asks of the desktop side. Tests supply their own. */
export interface Backend {
  /** Asks for a folder and opens it. `null` if the user cancels. */
  openFolder(): Promise<Folder | null>;
  openRecent(path: string): Promise<Folder>;
  forgetRecent(path: string): Promise<void>;
  preferences(): Promise<Preferences>;
  readScript(script: string): Promise<string>;
  /** The script's text as it is now, or `null` if it was moved or deleted. */
  rereadScript(script: string): Promise<string | null>;
  /** The open folder's scripts as they are now. */
  listScripts(): Promise<string[]>;
  /**
   * Saves, unless the file holds something other than `expected`: then it's
   * left alone and the result is false. `null` replaces whatever is there.
   */
  writeScript(script: string, text: string, expected: string | null): Promise<boolean>;
  /** The project's `dialog_data.json`, or `null` if it has none. */
  readData(): Promise<DataFile | null>;
  /**
   * Saves `dialog_data.json`, unless it holds something other than `expected`
   * (`null` for no file): then it's left alone and the result is false.
   */
  writeData(text: string, expected: string | null): Promise<boolean>;
  /** The files the project's packages ship, in the manifest's order. They're never written. */
  readPackageData(): Promise<PackageFile[]>;
  listAssets(): Promise<AssetFiles>;
  /** How Unity imports each of these, in the same order. `null` for one it hasn't imported. */
  readImports(images: string[]): Promise<(ImageImport | null)[]>;
  /** A picture's or sound's contents. */
  readAsset(path: string): Promise<ArrayBuffer>;
  askUnsaved(script: string): Promise<UnsavedChoice>;
  /** Asks what to do about a save that would replace someone else's changes. */
  askConflict(script: string): Promise<ConflictChoice>;
  /** Says the window isn't closing after all, in case the system is waiting on it to quit. */
  stayOpen(): Promise<void>;
}

export const tauriBackend: Backend = {
  openFolder: () => invoke("open_folder"),
  openRecent: (path) => invoke("open_recent", { path }),
  forgetRecent: (path) => invoke("forget_recent", { path }),
  preferences: () => invoke("preferences"),
  readScript: (script) => invoke("read_script", { script }),
  rereadScript: (script) => invoke("reread_script", { script }),
  listScripts: () => invoke("list_scripts"),
  writeScript: (script, text, expected) => invoke("write_script", { script, text, expected }),
  readData: () => invoke("read_data"),
  writeData: (text, expected) => invoke("write_data", { text, expected }),
  readPackageData: () => invoke("read_package_data"),
  listAssets: () => invoke("list_assets"),
  readImports: (images) => invoke("read_imports", { images }),
  readAsset: (asset) => invoke("read_asset", { asset }),
  stayOpen: () => invoke("stay_open"),
  async askUnsaved(script) {
    const buttons = { yes: "Save", no: "Don’t Save", cancel: "Cancel" };
    const answer = await message("Your changes will be lost if you don’t save them.", {
      title: `Save the changes to ${script}?`,
      kind: "warning",
      buttons,
    });
    if (answer === buttons.yes || answer === "Yes") return "save";
    if (answer === buttons.no || answer === "No") return "discard";
    return "cancel";
  },
  async askConflict(script) {
    const buttons = { yes: "Save Anyway", no: "Reload", cancel: "Cancel" };
    const answer = await message(
      "Save Anyway replaces the file with your version, after backing it up. Reload replaces your unsaved changes with the file.",
      { title: `${script} was changed by something else`, kind: "warning", buttons },
    );
    if (answer === buttons.yes || answer === "Yes") return "overwrite";
    if (answer === buttons.no || answer === "No") return "reload";
    return "cancel";
  },
};
