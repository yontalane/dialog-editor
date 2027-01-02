<script lang="ts">
  import { redo, undo } from "@codemirror/commands";
  import { openSearchPanel } from "@codemirror/search";
  import type { EditorState } from "@codemirror/state";
  import { EditorView } from "@codemirror/view";
  import { replaceText } from "../editor/replace";
  import { setShowMetadata, showMetadata } from "../editor/metadata";
  import type { Workspace } from "../project/workspace.svelte";

  interface Props {
    workspace: Workspace;
    /** Whether the `//@` lines are shown, in every script. */
    metadata: boolean;
    onstate: (state: EditorState) => void;
  }
  let { workspace, metadata, onstate }: Props = $props();
  let view: EditorView | undefined;

  function mountEditor(parent: HTMLElement) {
    view = new EditorView({
      parent,
      dispatchTransactions(transactions, view) {
        view.update(transactions);
        if (transactions.some((transaction) => transaction.docChanged)) workspace.edited(view.state.doc);
        onstate(view.state);
      },
    });
    return () => view?.destroy();
  }

  $effect(() => {
    if (!workspace.script || !view) return;
    view.setState(workspace.script.initialState);
    onstate(view.state);
    view.scrollDOM.scrollTop = 0;
    view.focus();
  });

  $effect(() => {
    if (workspace.reloaded && view) view.dispatch(replaceText(view.state, workspace.reloaded));
  });

  // After the first effect, so that a newly opened script gets the setting too.
  $effect(() => {
    if (!workspace.script || !view || view.state.field(showMetadata) === metadata) return;
    view.dispatch({ effects: setShowMetadata.of(metadata) });
  });

  /** Puts the cursor at a position and scrolls it to the top. */
  export function jump(position: number) {
    if (!view) return;
    view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: "start" }),
    });
    view.focus();
  }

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
