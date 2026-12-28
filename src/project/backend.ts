import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";

export interface Folder {
  name: string;
  /** Paths relative to the folder, with `/` between the parts. */
  scripts: string[];
}

export type UnsavedChoice = "save" | "discard" | "cancel";

/** What the interface asks of the desktop side. Tests supply their own. */
export interface Backend {
  /** Asks for a folder and opens it. `null` if the user cancels. */
  openFolder(): Promise<Folder | null>;
  readScript(script: string): Promise<string>;
  writeScript(script: string, text: string): Promise<void>;
  askUnsaved(script: string): Promise<UnsavedChoice>;
}

export const tauriBackend: Backend = {
  openFolder: () => invoke("open_folder"),
  readScript: (script) => invoke("read_script", { script }),
  writeScript: (script, text) => invoke("write_script", { script, text }),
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
