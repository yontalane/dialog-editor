<script lang="ts">
  import type { EditorState } from "@codemirror/state";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import { tauriBackend } from "../project/backend";
  import { Workspace } from "../project/workspace.svelte";
  import Editor from "./Editor.svelte";
  import Outline from "./Outline.svelte";
  import Sidebar from "./Sidebar.svelte";
  import Start from "./Start.svelte";

  const workspace = new Workspace(tauriBackend);
  const isMac = navigator.platform.startsWith("Mac");
  let editor = $state<Editor>();
  /** The editor's latest state, for what's drawn from it. */
  let editorState = $state.raw<EditorState>();
  const title = $derived(
    [workspace.script && workspace.script.path + (workspace.dirty ? " (edited)" : ""), workspace.folder?.name, "Dialog Writer"]
      .filter(Boolean)
      .join(" — "),
  );
  $effect(() => void getCurrentWindow().setTitle(title));

  function run(command: string) {
    if (command === "open") workspace.openFolder();
    else if (command === "save") workspace.save();
    else if (command === "close-project") workspace.closeFolder();
    // The View menu's check item, which has already checked or unchecked itself.
    else if (command === "metadata") workspace.showMetadata = !workspace.showMetadata;
    else if (command === "undo" || command === "redo" || command === "find") editor?.command(command);
  }

  onMount(() => {
    workspace.loadPreferences();
    const listeners = [
      listen("folder-changed", () => workspace.folderChanged()),
      listen<string>("menu", (event) => run(event.payload)),
      getCurrentWindow().onCloseRequested(async (event) => {
        // Quit from the Dock or by logging out, the app may be behind others, and the prompt with it.
        if (workspace.dirty) await getCurrentWindow().setFocus();
        if (await workspace.canClose()) return;
        event.preventDefault();
        await tauriBackend.stayOpen();
      }),
    ];
    return () => listeners.forEach(async (stop) => (await stop)());
  });

  // The menu has these keys too, but not every web view passes them on to it.
  function keydown(event: KeyboardEvent) {
    const modifier = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!modifier || event.altKey || event.shiftKey) return;
    const command = { o: "open", s: "save" }[event.key.toLowerCase()];
    if (!command) return;
    event.preventDefault();
    if (!event.repeat) run(command);
  }
</script>

<svelte:window onkeydown={keydown} />

{#if workspace.error}
  <div class="error" role="alert">
    <span>{workspace.error}</span>
    <button onclick={() => (workspace.error = null)}>Dismiss</button>
  </div>
{/if}

{#if workspace.diskProblem}
  <div class="notice" role="alert">
    {#if workspace.diskProblem === "changed"}
      <span>{workspace.script?.path} changed on disk. Reloading replaces your unsaved changes.</span>
      <button onclick={() => workspace.reload()}>Reload</button>
      <button onclick={() => workspace.keepMine()}>Keep Mine</button>
    {:else}
      <span>{workspace.script?.path} was moved or deleted. Saving puts it back.</span>
      <button onclick={() => workspace.save()}>Save</button>
      <button onclick={() => workspace.closeScript()}>Close</button>
    {/if}
  </div>
{/if}

{#if workspace.folder}
  <main>
    <div class="sidebar">
      <Sidebar {workspace} />
      {#if workspace.script && editorState}
        <Outline {editorState} jump={(position) => editor?.jump(position)} />
      {/if}
    </div>
    {#if workspace.script}
      <Editor bind:this={editor} {workspace} metadata={workspace.showMetadata} onstate={(state) => (editorState = state)} />
    {:else}
      <p class="hint">Choose a script to edit.</p>
    {/if}
  </main>
{:else}
  <Start {workspace} />
{/if}

<style>
  main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template: minmax(0, 1fr) / 240px minmax(0, 1fr);
  }
  .sidebar {
    min-height: 0;
    display: grid;
    grid-auto-rows: minmax(0, 1fr);
    background: var(--sidebar);
    border-right: 1px solid var(--border);
  }
  .hint {
    place-self: center;
    color: var(--faint);
  }
  .error,
  .notice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
  }
  .error {
    color: white;
    background: #a3341f;
  }
  .notice {
    color: var(--on-accent);
    background: var(--accent);
  }
  .error span,
  .notice span {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .error button,
  .notice button {
    padding: 4px 12px;
    border: 1px solid currentColor;
    border-radius: 6px;
    font: inherit;
    color: inherit;
    background: none;
  }
</style>
