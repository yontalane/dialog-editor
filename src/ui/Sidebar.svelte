<script lang="ts">
  import type { Workspace } from "../project/workspace.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  const openPath = $derived(workspace.script?.path);
  const isProject = $derived(workspace.folder?.isProject);
  /** The scripts by folder. Every one of a project's is under `Assets/`, so that goes unsaid. */
  const { compare } = new Intl.Collator(undefined, { numeric: true });
  const groups = $derived(
    Array.from(
      Map.groupBy(workspace.folder?.scripts ?? [], (path) =>
        path.slice(isProject ? "Assets/".length : 0, Math.max(0, path.lastIndexOf("/"))),
      ),
    ).toSorted(([a], [b]) => compare(a, b)),
  );
</script>

<nav aria-label="Scripts">
  <h1>{workspace.folder?.name}</h1>
  {#each groups as [folder, scripts] (folder)}
    {#if folder}<h2>{folder}</h2>{/if}
    <ul>
      {#each scripts as path (path)}
        <li>
          <button
            class={{ open: path === openPath }}
            aria-current={path === openPath}
            title={path}
            onclick={() => workspace.openScript(path)}
          >
            <span class="name">{path.slice(path.lastIndexOf("/") + 1)}</span>
            {#if path === openPath && workspace.dirty}<span class="unsaved" role="img" aria-label="Unsaved changes"></span>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p>No scripts {isProject ? "under Assets/" : "in this folder"}. A script is a .txt file with at least one # heading.</p>
  {/each}
</nav>

<style>
  nav {
    overflow-y: auto;
    padding: 12px 8px;
  }
  h1,
  h2,
  p {
    margin: 0;
    padding: 0 8px 4px;
    font-size: inherit;
    overflow-wrap: anywhere;
  }
  h2,
  p {
    font-weight: normal;
    color: var(--faint);
  }
  h2 {
    padding-top: 12px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  button {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 8px;
    border: none;
    border-radius: 5px;
    font: inherit;
    text-align: left;
    color: inherit;
    background: none;
  }
  button:hover {
    background: var(--active-line);
  }
  button.open {
    background: var(--selection);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .unsaved {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
  }
</style>
