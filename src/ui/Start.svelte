<script lang="ts">
  import type { Workspace } from "../project/workspace.svelte";

  let { workspace }: { workspace: Workspace } = $props();

  /** A path as the Finder's users read it, with the home folder as `~`. */
  const short = (path: string) => path.replace(/^\/Users\/[^/]+(?=\/)/, "~");
</script>

<div class="start">
  <h1>Dialog Writer</h1>
  <p>Open a Unity project, or a folder of Dialog scripts.</p>
  <button class="primary" disabled={workspace.opening} onclick={() => workspace.openFolder()}>Open Project…</button>
  <p class="status" role="status">{workspace.opening ? "Opening…" : ""}</p>

  {#if workspace.recents.length > 0}
    <section aria-labelledby="recent">
      <h2 id="recent">Recent</h2>
      <ul>
        {#each workspace.recents as { name, path } (path)}
          <li>
            <button class="recent" title={path} disabled={workspace.opening} onclick={() => workspace.openRecent(path)}>
              <span class="name">{name}</span>
              <span class="path">{short(path)}</span>
            </button>
            <button
              class="remove"
              aria-label={`Remove ${name} from the recent list`}
              title="Remove from this list"
              disabled={workspace.opening}
              onclick={() => workspace.forgetRecent(path)}
            >
              ✕
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .start {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* Centered while it fits, and scrolling from the top once it doesn't. */
    justify-content: safe center;
    padding: 24px;
  }
  h1 {
    margin: 0;
    font-size: 28px;
  }
  p {
    margin: 8px 0 20px;
    color: var(--faint);
  }
  .status {
    min-height: 1.5em;
    margin: 8px 0;
  }
  section {
    width: min(460px, 100%);
  }
  h2 {
    margin: 0;
    padding: 0 10px 4px;
    font-size: inherit;
    font-weight: normal;
    color: var(--faint);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 6px;
  }
  li:hover {
    background: var(--active-line);
  }
  button {
    border: none;
    border-radius: 6px;
    font: inherit;
    color: inherit;
    background: none;
  }
  button.primary {
    padding: 8px 18px;
    color: var(--on-accent);
    background: var(--accent);
  }
  button:disabled {
    opacity: 0.6;
  }
  .recent {
    flex: 1;
    min-width: 0;
    display: grid;
    padding: 5px 10px;
    text-align: left;
  }
  .recent span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .path,
  .remove {
    color: var(--faint);
  }
  .remove {
    padding: 4px 10px;
  }
</style>
