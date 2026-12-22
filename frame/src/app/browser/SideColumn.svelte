<script lang="ts">
  import { commands } from "$shared/ipc/bindings";
  import { EssentialTile, EssentialsRail } from "$features/essentials";
  import { AddressField, SiteDetails, SiteHead } from "$features/address";
  import { SidebarPagePermission } from "$features/permissions";
  import { Dock } from "$features/dock";
  import { DownloadPulse, DownloadStatus } from "$features/downloads";
  import { loadMediaPlayer } from "$features/media";
  import { mediaPlayer } from "$domain/media-player";
  import { UpdateNotice } from "$features/updates";
  import { ExtensionsSection, PinnedExtensions } from "$features/extensions";
  import { StoreInstallRail } from "$features/webext";
  import { SidebarBody, TabList, TabRail, selectionGlide, type SidebarTree } from "$features/tabs";
  import * as tabDrag from "$session/tab-drag.svelte";
  import { expanded as sidebarWidth } from "$session/sidebar-mode.svelte";
  import { untrack, type Snippet } from "svelte";
  import { BlockerShield, HidingBar } from "$features/blocker";
  import Button from "$shared/ui/Button";
  import { handleNativeSection, SettingsNavigation } from "$features/settings";
  import * as m from "$shared/i18n/messages";
  import { surface as browserPage } from "$domain/surface";
  import { loadToolSlot } from "$features/tools";
  import * as toolHost from "$session/tools.svelte";
  import LazyView from "$shared/ui/LazyView";
  import {
    ModeTabs,
    PrivateBar,
    PrivateReturn,
    Sidebar,
    SidebarSearch,
    SidebarNotice,
    UtilityTray,
  } from "$features/sidebar";
  import { IS_WINDOWS } from "$shared/platform";
  import { tabs } from "$domain/tabs";
  import { preferences } from "$domain/preferences";

  // Loaded on the first visit to Work, the only place it shows.
  let accountButton: ReturnType<typeof importAccountButton> | null = null;
  function importAccountButton() {
    return import("$features/account").then((account) => account.loadAccountButton());
  }
  const loadAccountButton = () => (accountButton ??= importAccountButton());

  let {
    tree,
    splitting,
    inWork,
    incognito,
    onSelect: selectTab,
    onCancelSplit,
    splitCancel = $bindable(),
  }: {
    tree: SidebarTree;
    splitting: boolean;
    inWork: boolean;
    incognito: boolean;
    onSelect: (id: string) => void;
    onCancelSplit: () => void;
    splitCancel?: HTMLButtonElement;
  } = $props();

  function openAbout() {
    handleNativeSection("settings.section.about");
    void browserPage.open("settings");
  }
  let paneled = $derived(
    toolHost.activeTool() !== null || browserPage.currentPage() === "settings",
  );
  // A tool in full keeps the same rail beside its page, under the window's
  // own head, as Work does.
  let toolPage = $derived(browserPage.toolPage());
  let besideRail = $derived(paneled || toolPage);
  // The column's body settles in only when the environment changes, never on launch.
  let modeSwitched = $state(false);
  let shownMode: boolean | null = null;
  $effect(() => {
    const next = inWork;
    untrack(() => {
      if (shownMode !== null && shownMode !== next) modeSwitched = true;
      shownMode = next;
    });
  });

  // Kept sites fill the row beside the tool shelf first; the rest stack in
  // rows of even columns above it. The floor is the narrowest a tile may get
  // before a row gives one up; the lead is the shelf, its rule and their gaps
  // (--dock-tile, --dock-shelf-gap), which the row beside it does not have.
  const TILE_FLOOR = 48;
  const TILE_GAP = 6;
  const SHELF_LEAD = 65;
  let sitesWidth = $state(0);
  // Until the row has been measured, the column's own width stands in for
  // it, so the first frame is already split the way the measured one will be.
  let besideRoom = $derived(sitesWidth || Math.max(0, sidebarWidth() - SHELF_LEAD));
  let beside = $derived(Math.max(1, Math.floor((besideRoom + TILE_GAP) / (TILE_FLOOR + TILE_GAP))));
  let dockColumns = $derived(
    Math.max(1, Math.floor((besideRoom + SHELF_LEAD + TILE_GAP) / (TILE_FLOOR + TILE_GAP))),
  );

  // The current tab's plate travels to the next current tab. Measured before
  // the change lands and played after it, across every list in the column.
  // Another space's list is a different sheet, so a plate never crosses to it:
  // the new space simply shows its own current tab.
  let shownActive: string | null = null;
  let shownSpace: string | null = null;
  let glideFrom: ReturnType<typeof selectionGlide.capture> = null;
  $effect.pre(() => {
    const next = tabs.activeId();
    const space = tabs.activeSpaceId();
    untrack(() => {
      if (next === shownActive) return;
      const origin = selectionGlide.capture(shownActive);
      glideFrom = space === shownSpace ? origin : null;
    });
  });
  $effect(() => {
    const next = tabs.activeId();
    const space = tabs.activeSpaceId();
    untrack(() => {
      if (next === shownActive) {
        shownSpace = space;
        return;
      }
      selectionGlide.play(glideFrom, next);
      glideFrom = null;
      shownActive = next;
      shownSpace = space;
    });
  });
  let keptBeside = $derived(tree.favorites.slice(0, beside));
  let keptAbove = $derived(tree.favorites.slice(beside));
  // The rail shows one flat list. Folders and split grouping are shapes that
  // need labels, so they stay in the expanded body.
  let railTabs = $derived(
    tabs.tabs().filter((tab) => !railEssentials.some((essential) => essential.id === tab.id)),
  );
  let railEssentials = $derived(
    tree.favorites.flatMap((entry) => (entry.kind === "tab" ? [entry.tab] : [])),
  );
  // Beside a tool the rail keeps only the current tab; the switcher holds the rest.
  let railCurrent = $derived(railTabs.filter((tab) => tab.id === tabs.activeId()));
  const openSwitcher = () => void commands.tabSwitcherOpen().catch(() => false);
  let railClosable = $derived(
    new Set(tree.today.flatMap((entry) => (entry.kind === "tab" ? [entry.tab.id] : []))),
  );

  let sidebarBody = $state<ReturnType<typeof SidebarBody>>();
  function selectEssential(id: string) {
    sidebarBody?.clearSelection();
    selectTab(id);
  }
</script>

<!-- The player of a tab playing behind the page in front; its code loads the
     first time there is one. -->
{#snippet player(
  compact: boolean,
)}{#if mediaPlayer.view()}{#await loadMediaPlayer() then { default: MediaPlayer }}<MediaPlayer
        {compact}
      />{/await}{/if}{/snippet}

<Sidebar
  >{#snippet browserBody(compact, sidebarVisible)}
    {#if compact && (inWork || besideRail)}
      {#if !inWork && !(toolPage && !paneled)}<AddressField {compact} /><StoreInstallRail />{/if}
      {#if paneled && IS_WINDOWS}
        {#if browserPage.currentPage() === "settings"}<ModeTabs compact standalone />{/if}
        <div class="rail-search"><SidebarSearch /></div>
      {:else if paneled}<ModeTabs compact standalone />{/if}
    {:else if compact}<AddressField {compact} /><StoreInstallRail />
    {:else if !incognito && preferences.enabled("work")}<div class="sidebar-head">
        <ModeTabs />
      </div>{/if}
    <!-- One column in both environments: only what it lists changes, and the
           new list settles in where the old one was. -->
    {#key inWork}<div class="sidebar-mode-body" data-arriving={modeSwitched}>
        {#if compact}
          <TabRail
            entries={besideRail && !inWork ? railCurrent : railTabs}
            closable={railClosable}
            onSelect={selectTab}
            switcher={besideRail && !inWork ? openSwitcher : undefined}
            spaces={!inWork}
            roomy={besideRail || inWork}
          />
        {:else}
          <!--
            The switch sits above the address field because it governs the
            whole column, field included; the tray rides the field itself,
            because everything in it acts on the page the field names.
          -->
          <AddressField {compact} {sidebarVisible}>
            {#snippet trailing(page)}
              <UtilityTray
                label={page === null
                  ? m.utilities()
                  : page.warning
                    ? m.site_info_label_status({ status: page.warning })
                    : m.site_info_label()}
                warning={page?.warning}
              >
                {#snippet children(open)}
                  {#snippet siteHead(name: string | null, control?: Snippet)}
                    <SiteHead {page} label={name}>{@render control?.()}</SiteHead>
                  {/snippet}
                  <BlockerShield {open} head={page ? siteHead : undefined} />
                  <ExtensionsSection />
                  <SiteDetails {page} {open} />
                {/snippet}
              </UtilityTray>
            {/snippet}
          </AddressField>
          <!-- Work floats its page over the whole window, sidebar included. -->
          {#if !inWork}<SidebarPagePermission />{/if}

          <HidingBar />
          {#if splitting}<div class="flex shrink-0 items-center gap-1 px-3 pb-1">
              <p class="flex-1 text-[12px] text-accent" aria-live="polite">{m.choose_split()}</p>
              <Button variant="ghost" bind:ref={splitCancel} onclick={() => onCancelSplit()}
                >{m.action_cancel()}</Button
              >
            </div>{/if}
          <SidebarBody
            bind:this={sidebarBody}
            pinned={tree.pinned}
            today={tree.today}
            {splitting}
            onSelect={selectTab}
          >
            {#snippet extras()}<PinnedExtensions />{/snippet}
          </SidebarBody>
          <!-- Brief notices and downloads sit at the foot of the column, by the dock. -->
          <SidebarNotice />
          {#if tabs.profile()?.id}<DownloadStatus
              profile={tabs.profile()!.id}
              onopen={() => toolHost.open("downloads")}
            />{/if}
          <UpdateNotice view="cards" />
          <PrivateReturn />
          {@render player(false)}
        {/if}
      </div>{/key}
  {/snippet}{#snippet dock(
    compact,
  )}{#snippet accountFoot()}{#await loadAccountButton() then { default: AccountButton }}<AccountButton
          name={tabs.profile()?.name ?? ""}
        />{/await}{/snippet}{#if compact && incognito}{@render player(true)}<PrivateBar
        compact
      />{:else if compact}{@render player(true)}{#if tabs.profile()?.id && !inWork}<DownloadPulse
          profile={tabs.profile()?.id ?? ""}
        />{/if}<PrivateReturn compact /><UpdateNotice view="glyph" onabout={openAbout} /><Dock
        compact
        roomy={besideRail}
        tools={!inWork}
        foot={inWork ? accountFoot : undefined}
      >
        {#snippet sites()}<EssentialsRail entries={railEssentials} onSelect={selectTab} />{/snippet}
      </Dock>{:else if incognito}
      <!-- A private window keeps nothing, so it has no tools or kept sites;
             its foot names the scope and closes it. -->
      <PrivateBar />{:else}<Dock>
        {#snippet above()}
          <div
            class="dock-sites"
            data-essentials-drop
            data-over={tabDrag.overEssentials()}
            hidden={keptAbove.length === 0}
          >
            <TabList
              entries={keptAbove}
              section="favorites"
              variant="essentials"
              columns={dockColumns}
              label={m.essentials()}
              {splitting}
              onSelect={selectEssential}
              >{#snippet essentialTile(props)}<EssentialTile {...props} />{/snippet}</TabList
            >
          </div>
        {/snippet}
        {#snippet sites()}
          <div
            class="dock-sites"
            bind:clientWidth={sitesWidth}
            data-essentials-drop
            data-over={tabDrag.overEssentials()}
            data-empty={tree.favorites.length === 0}
          >
            {#if tree.favorites.length === 0}<span class="dock-sites-hint"
                >{m.essential_drop_hint()}</span
              >{/if}
            <TabList
              entries={keptBeside}
              section="favorites"
              variant="essentials"
              label={m.essentials()}
              {splitting}
              onSelect={selectEssential}
              >{#snippet essentialTile(props)}<EssentialTile {...props} />{/snippet}</TabList
            >
          </div>
          {#if tabDrag.moveFailed()}<p class="sidebar-move-error" role="alert">
              {m.essential_move_failed()}
            </p>{/if}
        {/snippet}
      </Dock>{/if}{/snippet}{#snippet settingsNavigation()}<SettingsNavigation
    />{/snippet}{#snippet toolPanel(kind)}<LazyView
      loader={loadToolSlot}
      loadingLabel={m.surface_loading()}
      failureLabel={m.surface_render_failed()}
      retryLabel={m.surface_retry()}
      >{#snippet children(View)}<View
          tool={kind}
          profile={tabs.profile()?.id ?? "unbound"}
          onclose={toolHost.close}
        />{/snippet}</LazyView
    >{/snippet}</Sidebar
>

<style>
  .rail-search {
    display: flex;
    justify-content: center;
    margin-block: 8px 14px;
  }

  .sidebar-mode-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .sidebar-mode-body[data-arriving="true"] {
    /* Release the opacity backdrop root after entry so descendant menus can blur. */
    animation: mode-body-in var(--motion-slow) var(--ease-emphasized) backwards;
  }

  @keyframes mode-body-in {
    from {
      opacity: 0;
      translate: 0 6px;
    }
  }
</style>
