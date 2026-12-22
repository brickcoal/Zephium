<script lang="ts">
  import "$shared/ui/Menu/surface.css";
  import * as m from "$shared/i18n/messages";
  import { holdChromeModal } from "$domain/surface";
  import { uiCommands as ui } from "$domain/ui-commands";
  import Button from "$shared/ui/Button";
  import { untrack } from "svelte";
  import SpaceFlowBody from "./SpaceFlowBody.svelte";
  import * as requests from "../lib/space-requests.svelte";
  import { SpaceFlow } from "../lib/space-flow.svelte";

  // "New Space…" and "Edit Space…" where there is no column to hold them: a
  // window-modal sheet, since the top bar is too short for a panel.
  const flow = new SpaceFlow();
  /** A new space was asked for; its storage is still to be chosen. */
  let choosing = $state(false);
  let busy = $state(false);
  let shown = $derived(choosing || flow.open);
  let dialog = $state<HTMLDialogElement>();

  $effect(() => {
    const command = ui.uiCommand();
    if (command.id !== "space.new" && command.id !== "space.edit") return;
    untrack(() => {
      if (!requests.claim(command.seq)) return;
      flow.dismiss();
      flow.makeFailed = false;
      choosing = command.id === "space.new";
      if (!choosing) flow.show(flow.active?.id ?? null);
    });
  });

  // Pages leave the screen while it is open, or they would cover it.
  $effect(() => {
    if (shown) return holdChromeModal();
  });
  $effect(() => {
    if (!dialog) return;
    if (shown && !dialog.open) dialog.showModal();
    else if (!shown && dialog.open) dialog.close();
  });

  function close() {
    choosing = false;
    flow.dismiss();
  }
  function cancel(event: Event) {
    event.preventDefault();
    if (choosing) close();
    else flow.escape();
  }
  function share() {
    choosing = false;
    void flow.make();
  }
  async function separate() {
    if (busy) return;
    busy = true;
    await flow.makeSeparate();
    busy = false;
    if (!flow.makeFailed) choosing = false;
  }
</script>

<dialog
  bind:this={dialog}
  class="space-dialog"
  aria-label={choosing ? m.space_new() : m.space_switcher()}
  oncancel={cancel}
  onpointerdown={(event) => {
    if (event.target === dialog) close();
  }}
>
  {#if shown}<div class="space-dialog-body" data-editing={flow.editing !== null || undefined}>
      {#if choosing}
        <h2>{m.space_new()}</h2>
        <Button variant="ghost" onclick={share}>{m.space_new_shared()}</Button>
        <p>{m.space_new_shared_help()}</p>
        <Button variant="ghost" disabled={busy} onclick={() => void separate()}
          >{m.space_new_separate()}</Button
        >
        <p>{m.space_new_separate_help()}</p>
        {#if flow.makeFailed}<p role="alert">{m.space_new_failed()}</p>{/if}
        <Button variant="ghost" onclick={close}>{m.action_cancel()}</Button>
      {:else}<SpaceFlowBody {flow} />{/if}
    </div>{/if}
</dialog>

<style>
  .space-dialog {
    width: min(360px, calc(100vw - 32px));
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-menu);
    margin: auto;
    background: var(--color-float);
    color: var(--color-text);
  }

  .space-dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  .space-dialog-body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: min(600px, calc(100vh - 64px));
    padding: var(--menu-pad);
    overflow-y: auto;
  }

  .space-dialog-body[data-editing] {
    padding: 0;
    overflow: hidden;
  }

  h2 {
    margin: 8px 8px 4px;
    font-size: 14px;
    font-weight: 600;
  }

  p {
    margin: 0 8px 8px;
    color: var(--color-muted);
    font-size: 12px;
  }
</style>
