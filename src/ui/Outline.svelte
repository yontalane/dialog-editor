<script lang="ts">
  import type { EditorState } from "@codemirror/state";
  import { scriptField } from "../editor/language";
  import { outline, type OutlineItem } from "../format/outline";

  let { editorState, jump }: { editorState: EditorState; jump: (position: number) => void } = $props();

  const script = $derived(editorState.field(scriptField));
  const items = $derived(outline(script));
  /** The node the cursor is in. */
  const current = $derived(script.nodes.findLast(({ from }) => from <= editorState.selection.main.head));
</script>

{#snippet list(items: OutlineItem[])}
  <ul>
    {#each items as { node, children } (node.from)}
      {const name = $derived(node.heading.name.value)}
      <li>
        <button
          class={{ current: node === current }}
          aria-current={node === current ? "location" : undefined}
          title={`${"#".repeat(node.heading.level)} ${name}`}
          onclick={() => jump(node.from)}
        >
          {#if name}{name}{:else}<em>(no name)</em>{/if}
        </button>
        {#if children.length > 0}{@render list(children)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}

<nav aria-label="Outline">
  <h1>Outline</h1>
  {#if items.length > 0}
    {@render list(items)}
  {:else}
    <p>No nodes yet.</p>
  {/if}
</nav>

<style>
  nav {
    overflow-y: auto;
    padding: 12px 8px;
    border-top: 1px solid var(--border);
  }
  h1,
  p {
    margin: 0;
    padding: 0 8px 4px;
    font-size: inherit;
  }
  p {
    color: var(--faint);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  ul ul {
    padding-left: 12px;
  }
  button {
    display: block;
    width: 100%;
    overflow: hidden;
    padding: 3px 8px;
    border: none;
    border-radius: 5px;
    font: inherit;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: inherit;
    background: none;
  }
  button:hover {
    background: var(--active-line);
  }
  button.current {
    background: var(--selection);
  }
</style>
