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

  const workspace = new Workspace(tauriBackend);
  const isMac = navigator.platform.startsWith("Mac");
  let editor = $state<Editor>();
  /** The editor's latest state, for what's drawn from it. */
  let editorState = $state.raw<EditorState>();
  /** Flipped by the View menu's check item, which starts unchecked too. */
  let showMetadata = $state(false);

  const title = $derived(
    [workspace.script && workspace.script.path + (workspace.dirty ? " (edited)" : ""), workspace.folder?.name, "Dialog Writer"]
      .filter(Boolean)
      .join(" — "),
  );
  $effect(() => void getCurrentWindow().setTitle(title));

  function run(command: string) {
    if (command === "open") workspace.openFolder();
    else if (command === "save") workspace.save();
    else if (command === "metadata") showMetadata = !showMetadata;
    else if (command === "undo" || command === "redo" || command === "find") editor?.command(command);
  }

  onMount(() => {
    const listeners = [
      listen<string>("menu", (event) => run(event.payload)),
      getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await workspace.canClose())) event.preventDefault();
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

{#if workspace.folder}
  <main>
    <div class="sidebar">
      <Sidebar {workspace} />
      {#if workspace.script && editorState}
        <Outline {editorState} jump={(position) => editor?.jump(position)} />
      {/if}
    </div>
    {#if workspace.script}
      <Editor bind:this={editor} {workspace} metadata={showMetadata} onstate={(state) => (editorState = state)} />
    {:else}
      <p class="hint">Choose a script to edit.</p>
    {/if}
  </main>
{:else}
  <div class="start">
    <h1>Dialog Writer</h1>
    <p>Open a folder of Dialog scripts to start.</p>
    <button class="primary" onclick={() => workspace.openFolder()}>Open Folder…</button>
  </div>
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
  .start {
    flex: 1;
    display: grid;
    place-content: center;
    justify-items: center;
  }
  .start h1 {
    margin: 0;
    font-size: 28px;
  }
  .start p {
    margin: 8px 0 20px;
  }
  .hint {
    place-self: center;
  }
  .start p,
  .hint {
    color: var(--faint);
  }
  .error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 16px;
    color: white;
    background: #a3341f;
  }
  button {
    padding: 4px 12px;
    border: 1px solid currentColor;
    border-radius: 6px;
    font: inherit;
    color: inherit;
    background: none;
  }
  button.primary {
    padding: 8px 18px;
    border: none;
    color: var(--on-accent);
    background: var(--accent);
  }
</style>
