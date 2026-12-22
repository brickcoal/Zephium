<script lang="ts">
  import * as m from "$shared/i18n/messages";
  import {
    Add01Icon,
    ArrowLeft02Icon,
    ArrowRight02Icon,
    ArrowDown01Icon,
    EllipsisIcon,
    GridViewIcon,
    Layers01Icon,
    Refresh01Icon,
  } from "@hugeicons/core-free-icons";
  import { tabs } from "$domain/tabs";
  import { blocker, siteMenuState } from "$domain/blocker";
  import { pageSite } from "$domain/site-data";
  import { extensions } from "$domain/extensions";
  import { webext } from "$domain/webext";
  import { uiCommands as ui } from "$domain/ui-commands";
  import { holdWhilePopupOpen } from "$session/popup-hold";
  import * as tabDrag from "$session/tab-drag.svelte";
  import { untrack } from "svelte";
  import { commands } from "$shared/ipc/bindings";
  import { IS_MAC, IS_WINDOWS } from "$shared/platform";
  import { fullscreen } from "$shared/lib/fullscreen.svelte";
  import Button from "$shared/ui/Button";
  import Icon from "$shared/ui/Icon";
  import IconButton from "$shared/ui/IconButton";
  import WindowControls from "$shared/ui/WindowControls";
  import { EssentialTile } from "$features/essentials";
  import { AddressField } from "$features/address";
  import { PinnedExtensions } from "$features/extensions";
  import { ModeTabs } from "$features/sidebar";
  import { DownloadButton } from "$features/downloads";
  import { surface as browserPage } from "$domain/surface";
  import { SpaceDialog, SpaceGlyph, TabList, type SidebarTree } from "$features/tabs";

  let {
    tree,
    splitting,
    onSelect,
    onCancelSplit,
    page = true,
  }: {
    tree: SidebarTree;
    splitting: boolean;
    onSelect: (id: string) => void;
    onCancelSplit: () => void;
    /** Back, forward and reload act on a page; Work shows none. */
    page?: boolean;
  } = $props();

  let active = $derived(tabs.activeTab());
  let space = $derived(tabs.activeSpace());
  let incognito = $derived(tabs.profile()?.kind === "incognito");
  // In fullscreen AppKit hides the lights, and the room kept for them goes too.
  let lights = $derived(IS_MAC && !fullscreen());

  // Native menus hang from the control that opened them: a DOM menu could not
  // reach past this strip, which is as tall as the chrome gets over a page.
  function below(event: MouseEvent) {
    const target = event.currentTarget;
    return target instanceof HTMLElement ? target.getBoundingClientRect() : null;
  }
  function openSpaces(event: MouseEvent) {
    const anchor = below(event);
    if (anchor) void commands.spacesMenuPopup(anchor.left, anchor.bottom);
  }
  function openTools(event: MouseEvent) {
    const anchor = below(event);
    if (anchor) void commands.toolsMenuPopup(anchor.left, anchor.bottom);
  }
  function openHistoryMenu(forward: boolean, anchor: DOMRect) {
    const id = tabs.activeId();
    if (id) void commands.historyMenuPopup(id, forward, anchor.left, anchor.bottom);
  }

  let menuAnchor: DOMRect | null = null;
  function openBrowserMenu(event: MouseEvent) {
    const anchor = below(event);
    if (!anchor) return;
    menuAnchor = anchor;
    const { siteProtected, canHide } = siteMenuState(blocker.status());
    const canClearData =
      tabs.profile()?.kind !== "incognito" &&
      (active?.content ?? "web") === "web" &&
      pageSite(active?.url) !== null;
    const listed = extensions
      .activeActions(tabs.profile()?.id ?? null, tabs.activeId())
      .map((action) => ({
        id: action.runtime.install_id,
        label: action.badge ? `${action.label} (${action.badge})` : action.label,
        icon: action.icon_rgba_base64,
        enabled: action.enabled,
      }));
    void commands.sidebarMenuPopup(
      anchor.left,
      anchor.bottom,
      siteProtected,
      canHide,
      canClearData,
      listed,
      webext.isAvailable(),
    );
  }

  // A popup chosen from that menu hangs from the button that opened it.
  let handledCommand = 0;
  $effect(() => {
    const command = ui.uiCommand();
    if (command.seq === 0 || command.seq === handledCommand) return;
    handledCommand = command.seq;
    if (!command.id.startsWith("extension.action=")) return;
    const id = command.id.slice("extension.action=".length);
    untrack(() => {
      const profile = tabs.profile()?.id ?? null;
      const tab = tabs.activeId();
      const action = extensions
        .activeActions(profile, tab)
        .find((candidate) => candidate.runtime.install_id === id);
      if (profile === null || tab === null || !action?.enabled || !menuAnchor) return;
      if (action.presents_popup) holdWhilePopupOpen();
      void extensions.invoke(profile, tab, action, menuAnchor);
    });
  });

  // The strip keeps the active tab in view as tabs outgrow it.
  let scroller = $state<HTMLElement>();
  $effect(() => {
    const id = tabs.activeId();
    if (!scroller || !id) return;
    untrack(() => {
      const current = [...scroller!.querySelectorAll<HTMLElement>("[data-zephium-tab-id]")].find(
        (row) => row.dataset.zephiumTabId === id,
      );
      current?.scrollIntoView({ inline: "nearest", block: "nearest" });
    });
  });
  // Wheeling over the strip scrolls it sideways, as it does in other browsers.
  function wheel(event: WheelEvent) {
    if (!scroller || event.ctrlKey || event.shiftKey || event.deltaX !== 0) return;
    if (scroller.scrollWidth <= scroller.clientWidth) return;
    scroller.scrollLeft += event.deltaY;
    event.preventDefault();
  }
</script>

<!--
  The top of the window: a strip of tabs over a toolbar. macOS keeps AppKit's
  traffic lights at the strip's leading edge; Windows keeps its caption
  controls, which stay out, at the trailing edge. Everything that is not a
  control is a place to drag the window by.
-->
<header class="topbar" data-tauri-drag-region aria-label={m.ui_navigation()}>
  <div class="strip" data-tauri-drag-region>
    {#if lights}<span class="lights" data-tauri-drag-region aria-hidden="true"></span>{/if}
    <button
      type="button"
      class="space-chip"
      title={space?.name}
      aria-label={m.space_open_switcher({ name: space?.name ?? "" })}
      aria-haspopup="menu"
      onclick={openSpaces}
    >
      {#if space?.icon}<SpaceGlyph icon={space.icon} color={space.color} size={16} />{:else}<Icon
          icon={Layers01Icon}
          size={15}
        />{/if}
      <span class="space-name">{space?.name}</span>
      <Icon icon={ArrowDown01Icon} size={11} />
    </button>

    <div class="kept" data-essentials-drop data-over={tabDrag.overEssentials()}>
      <TabList
        entries={tree.favorites}
        section="favorites"
        variant="essentials"
        label={m.essentials()}
        {splitting}
        {onSelect}
        >{#snippet essentialTile(props)}<EssentialTile {...props} size={20} />{/snippet}</TabList
      >
    </div>
    <div class="pinned" data-essentials-drop data-over={tabDrag.overEssentials()}>
      <TabList
        orientation="horizontal"
        entries={tree.pinned}
        section="pinned"
        label={m.pinned_tabs()}
        {splitting}
        {onSelect}
      />
    </div>
    <div
      class="tabs-scroll"
      bind:this={scroller}
      style:--tab-count={Math.max(1, tree.today.length)}
      data-tabs-drop
      onwheel={wheel}
    >
      <TabList
        orientation="horizontal"
        entries={tree.today}
        section="today"
        label={m.open_tabs()}
        {splitting}
        {onSelect}
      />
    </div>
    <span class="new-tab">
      <IconButton
        icon={Add01Icon}
        label={m.new_tab()}
        shape="rounded"
        buttonSize={28}
        size={15}
        onclick={tabs.open}
      />
    </span>
    <span class="grow" data-tauri-drag-region></span>
    {#if IS_WINDOWS}
      <!-- Native controls stand here, permanently: three 44px buttons and
           their padding, which nothing else may sit under. -->
      <span class="caption" aria-hidden="true"></span>
    {:else if !IS_MAC}
      <WindowControls />
    {/if}
  </div>

  <div class="toolbar" data-tauri-drag-region>
    <!-- Browse and Work: the word names where you are and opens onto the other. -->
    {#if !incognito}<ModeTabs compact />{/if}
    {#if page}
      <div class="nav" role="group" aria-label={m.ui_navigation()}>
        <IconButton
          icon={ArrowLeft02Icon}
          label={m.ui_back()}
          shape="rounded"
          buttonSize={28}
          size={16}
          disabled={active?.can_go_back !== true}
          onclick={tabs.backActive}
          onmenu={(anchor) => openHistoryMenu(false, anchor)}
        />
        <IconButton
          icon={ArrowRight02Icon}
          label={m.ui_forward()}
          shape="rounded"
          buttonSize={28}
          size={16}
          disabled={active?.can_go_forward !== true}
          onclick={tabs.forwardActive}
          onmenu={(anchor) => openHistoryMenu(true, anchor)}
        />
        <IconButton
          icon={Refresh01Icon}
          label={m.ui_reload()}
          shape="rounded"
          buttonSize={28}
          size={16}
          disabled={active === undefined}
          onclick={tabs.reloadActive}
        />
      </div>
    {/if}
    <div class="address"><AddressField compact={false} sidebarVisible bar /></div>
    {#if splitting}
      <span class="split-hint" aria-live="polite">
        <span>{m.choose_split()}</span>
        <Button variant="ghost" onclick={onCancelSplit}>{m.action_cancel()}</Button>
      </span>
    {/if}
    <PinnedExtensions />
    {#if tabs.profile()?.id}<DownloadButton
        profile={tabs.profile()!.id}
        onopen={() => void browserPage.open("downloads")}
      />{/if}
    <IconButton
      icon={GridViewIcon}
      label={m.dock_tools()}
      shape="rounded"
      buttonSize={28}
      size={16}
      haspopup
      onclick={openTools}
    />
    <IconButton
      icon={EllipsisIcon}
      label={m.ui_sidebar_options()}
      shape="rounded"
      buttonSize={28}
      size={16}
      haspopup
      onclick={openBrowserMenu}
    />
  </div>
</header>

<SpaceDialog />

<style>
  .topbar {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 100%;
    height: var(--topbar-height);
    background: var(--color-canvas);
    /* The toolbar and the current tab are one surface: both take this, resolved
       here, so neither can read a different value of the surface colour. */
    --topbar-plate: var(--color-surface);
    user-select: none;
  }

  /* Tabs hang from the strip's foot so the current one can join the toolbar. */
  .strip {
    display: flex;
    flex: none;
    align-items: flex-end;
    gap: 2px;
    height: var(--topbar-strip-height);
    min-width: 0;
    padding-inline: 8px 0;
  }

  .strip > :global(*) {
    flex-shrink: 0;
  }

  /* Everything in the strip shares the line the tab titles sit on: 23px up from
     the strip's foot, which is the centre of a 34px current tab and of a 30px
     one with 2px beneath it. */
  .new-tab {
    display: flex;
    margin-block-end: 3px;
  }

  .lights {
    flex: none;
    align-self: stretch;
    width: var(--traffic-light-inset);
  }

  .space-chip {
    display: flex;
    align-items: center;
    align-self: flex-end;
    gap: 6px;
    height: 26px;
    margin-block-end: 4px;
    margin-inline-end: 6px;
    padding-inline: 8px 7px;
    border: 0;
    border-radius: var(--radius-capsule);
    background: var(--row-hover);
    color: var(--color-text);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: default;
  }

  .space-chip:hover {
    background: var(--row-pressed);
  }

  .space-name {
    max-width: 96px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .kept,
  .pinned {
    display: flex;
    align-items: flex-end;
    align-self: stretch;
    border-radius: var(--radius-row);
  }

  .kept[data-over="true"],
  .pinned[data-over="true"] {
    box-shadow: inset 0 0 0 1px var(--color-accent);
  }

  .kept :global(.dock-row) {
    display: flex;
    gap: 2px;
  }

  .kept :global(.dock-row > li) {
    width: 30px;
    margin-block-end: 8px;
  }

  /* In the strip a kept site is its mark alone, as a browser's pinned tab is:
     a plate behind each one crowds the icons and boxes them in. */
  .topbar .kept :global(li.essential > button[data-plate]) {
    height: 30px;
    border-radius: var(--radius-row);
    background: transparent;
    box-shadow: none;
  }

  .topbar .kept :global(li.essential > button[data-plate]:hover) {
    background: var(--row-hover);
  }

  .topbar .kept :global(li.essential > button[data-plate][aria-current="page"]) {
    background: var(--color-fill-active);
  }

  .topbar .kept :global(li.essential[data-open="true"]::after) {
    inset-block-end: 0;
    height: 3px;
  }

  /* No room for a close cross over a mark this small; the menu and the close
     shortcut still end the page. */
  .topbar .kept :global(li.essential > .essential-close) {
    display: none;
  }

  /* Pinned tabs are the icon alone. */
  .pinned :global(.tab-strip) {
    --tab-strip-width: 36px;
    --tab-strip-min: 36px;
  }

  .pinned :global(.tab-label),
  .pinned :global(.tab-close) {
    display: none;
  }

  .pinned :global(.tab-open) {
    justify-content: center;
    padding-inline: 0 !important;
  }

  /* Tabs share the room and shrink toward an icon; past that the strip scrolls. */
  /* Room for every tab at its full width, no more: tabs fill the strip, the new
     tab button follows the last one, and a strip that is full shares what it
     has evenly, down to the smallest tab, before it scrolls. */
  .tabs-scroll {
    display: flex;
    flex: 0 1 calc(var(--tab-count) * 242px);
    align-items: flex-end;
    align-self: stretch;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .tabs-scroll::-webkit-scrollbar {
    display: none;
  }

  .tabs-scroll :global(.tab-list[data-tabs-horizontal]) {
    flex: 1 1 100%;
  }

  .grow {
    flex: 1 1 24px !important;
    align-self: stretch;
    min-width: 24px;
  }

  /* The caption's own width: three 44px buttons and 3px of padding each side. */
  .caption {
    flex: none;
    align-self: stretch;
    width: 138px;
  }

  .toolbar {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: var(--topbar-toolbar-height);
    padding-inline: 8px;
    background: var(--topbar-plate);
    border-block-end: 1px solid var(--color-border);
  }

  .nav {
    display: flex;
    gap: 2px;
  }

  .address {
    display: flex;
    flex: 1;
    align-items: center;
    min-width: 0;
    margin-inline: 6px;
  }

  .address > :global(*) {
    flex: 1;
    min-width: 0;
  }

  .split-hint {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    color: var(--color-accent);
    font-size: 12px;
  }
</style>
