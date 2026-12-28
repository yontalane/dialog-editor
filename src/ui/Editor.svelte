<script lang="ts">
  import { redo, undo } from "@codemirror/commands";
  import { openSearchPanel } from "@codemirror/search";
  import { EditorView } from "@codemirror/view";
  import type { Workspace } from "../project/workspace.svelte";

  let { workspace }: { workspace: Workspace } = $props();
  let view: EditorView | undefined;

  function mountEditor(parent: HTMLElement) {
    view = new EditorView({
      parent,
      dispatchTransactions(transactions, view) {
        view.update(transactions);
        if (transactions.some((transaction) => transaction.docChanged)) workspace.edited(view.state.doc);
      },
    });
    return () => view?.destroy();
  }

  $effect(() => {
    if (!workspace.script || !view) return;
    view.setState(workspace.script.initialState);
    view.scrollDOM.scrollTop = 0;
    view.focus();
  });

  /** Runs an Edit menu command, in the find box if that's where the cursor is. */
  export function command(name: "undo" | "redo" | "find") {
    if (!view) return;
    if (name === "find") openSearchPanel(view);
    else if (document.activeElement instanceof HTMLInputElement) document.execCommand(name);
    else (name === "undo" ? undo : redo)(view);
  }
</script>

<div class="editor" {@attach mountEditor}></div>

<style>
  .editor {
    height: 100%;
    min-width: 0;
  }
</style>
