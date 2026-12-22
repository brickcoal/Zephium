<!--
  The toolbar's download control. It appears once there is a download to show,
  fills as transfers run, and opens the downloads page. Nothing can float over
  the page below the toolbar, so the detail lives on that page.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Download01Icon } from "@hugeicons/core-free-icons";
  import { DownloadSession, downloadProgress, finished } from "$domain/downloads";
  import IconButton from "$shared/ui/IconButton";
  import * as m from "$shared/i18n/messages";

  let { profile, onopen }: { profile: string; onopen: () => void } = $props();
  let session = $state.raw(untrack(() => new DownloadSession(profile)));

  $effect(() => {
    const next = new DownloadSession(profile);
    session = next;
    // One bounded native snapshot, then changes as they come; no polling.
    void next.start(false);
    return () => next.stop();
  });

  let active = $derived(session.entries.filter((entry) => !finished(entry)));
  /** A held download waits on an answer. */
  let held = $derived(active.some((entry) => entry.state === "held"));
  /** How far the running transfers are, together; unknown sizes are left out. */
  let progress = $derived.by(() => {
    const known = active.map(downloadProgress).filter((value) => value !== undefined);
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : 0;
  });
</script>

{#if session.entries.length}
  <span class="download" data-active={active.length > 0} data-held={held}>
    <IconButton
      icon={Download01Icon}
      label={m.menu_downloads()}
      shape="rounded"
      buttonSize={28}
      size={16}
      onclick={onopen}
    />
    {#if active.length}
      <span class="track" aria-hidden="true">
        <span class="fill" style:width="{Math.max(0.08, progress) * 100}%"></span>
      </span>
    {/if}
  </span>
{/if}

<style>
  .download {
    position: relative;
    display: flex;
  }

  .download[data-active="true"] {
    color: var(--color-accent);
  }

  .download[data-active="true"] :global(button) {
    color: inherit;
  }

  .track {
    position: absolute;
    inset-inline: 5px;
    inset-block-end: 1px;
    height: 2px;
    overflow: hidden;
    border-radius: var(--radius-capsule);
    background: var(--color-border);
    pointer-events: none;
  }

  .fill {
    display: block;
    height: 100%;
    background: var(--color-accent);
  }

  .download[data-held="true"] .fill {
    background: var(--color-danger);
  }
</style>
