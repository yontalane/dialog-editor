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

export type UnsavedChoice = "save" | "discard" | "cancel";

/** What the interface asks of the desktop side. Tests supply their own. */
export interface Backend {
  /** Asks for a folder and opens it. `null` if the user cancels. */
  openFolder(): Promise<Folder | null>;
  openRecent(path: string): Promise<Folder>;
  forgetRecent(path: string): Promise<void>;
  preferences(): Promise<Preferences>;
  readScript(script: string): Promise<string>;
  writeScript(script: string, text: string): Promise<void>;
  askUnsaved(script: string): Promise<UnsavedChoice>;
  /** Says the window isn't closing after all, in case the system is waiting on it to quit. */
  stayOpen(): Promise<void>;
}

export const tauriBackend: Backend = {
  openFolder: () => invoke("open_folder"),
  openRecent: (path) => invoke("open_recent", { path }),
  forgetRecent: (path) => invoke("forget_recent", { path }),
  preferences: () => invoke("preferences"),
  readScript: (script) => invoke("read_script", { script }),
  writeScript: (script, text) => invoke("write_script", { script, text }),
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
};
