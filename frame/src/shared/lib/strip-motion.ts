/**
 * Motion for a horizontal strip of tabs: one that opens grows in from a sliver,
 * one that closes shrinks away where it stood, and the strip's own room eases
 * between its old and new size so the tabs beside it keep their width and the
 * new-tab button slides rather than jumps. Only the strip's own changes move:
 * a first draw, a change of space and a wholesale swap of its tabs are changes
 * of place, not openings or closings.
 *
 * Sizes are those of the strip as it last settled. By the time the strip is
 * about to change its room has already changed with it, so measuring then
 * would measure the new, squeezed layout.
 */
import { duration, easing, reducedMotion } from "./motion";

const KEY = "data-motion-key";
/** More tabs than this leaving at once is a swap of the list, not a closing. */
const CLOSING = 3;
/** A closing tab takes about as long as it does in Chrome, and eases out. */
const CLOSE_MS = 150;
const CLOSE_EASE = "cubic-bezier(0.2, 0, 0, 1)";

interface Held {
  copy: HTMLElement;
  index: number;
}

const rowsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(`:scope > [${KEY}]`)];
const widthOf = (element: Element | null) => element?.getBoundingClientRect().width ?? 0;

export class StripMotion {
  #held: Map<string, Held> | null = null;
  #known: Set<string> | null = null;
  #widths = new Map<string, number>();
  #span = 0;
  #scope = "";

  /** Before the strip changes: keep each tab's copy. */
  capture(list: HTMLElement | undefined) {
    if (!list) return;
    const held = new Map<string, Held>();
    rowsOf(list).forEach((row, index) => {
      held.set(row.dataset.motionKey ?? "", { copy: row.cloneNode(true) as HTMLElement, index });
    });
    this.#held = held;
  }

  /** After it has changed. `scope` names which strip this is (profile, space). */
  play(list: HTMLElement | undefined, scope: string, animate = true) {
    if (!list) return;
    const rows = rowsOf(list);
    const keys = new Set(rows.map((row) => row.dataset.motionKey ?? ""));
    const before = this.#known;
    const held = this.#held;
    const widths = this.#widths;
    const span = this.#span;
    const host = list.parentElement;
    const sameScope = this.#scope === scope;

    // The settled layout, measured before anything below moves it.
    const now = widthOf(host);
    this.#known = keys;
    this.#scope = scope;
    this.#held = null;
    this.#span = now;
    this.#widths = new Map(rows.map((row) => [row.dataset.motionKey ?? "", widthOf(row)]));
    if (!before || !sameScope || !animate || reducedMotion()) return;

    let moved = false;
    for (const row of rows) {
      if (before.has(row.dataset.motionKey ?? "")) continue;
      moved = true;
      row.animate(
        [
          { maxWidth: "0px", minWidth: "0px", overflow: "hidden" },
          { maxWidth: "var(--tab-strip-width, 240px)", overflow: "hidden" },
        ],
        { duration: duration("base"), easing: easing("emphasized") },
      );
    }

    const gone = held ? [...held].filter(([key]) => !keys.has(key)) : [];
    const closing = gone.length > 0 && gone.length <= CLOSING;
    // The strip's room eases from its old size to its new one in step with the
    // tab arriving or leaving.
    if (host && span > 0 && span !== now && (moved || closing)) {
      host.animate([{ flexBasis: `${span}px` }, { flexBasis: `${now}px` }], {
        duration: closing ? CLOSE_MS : duration("base"),
        easing: closing ? CLOSE_EASE : easing("emphasized"),
      });
    }
    // The tabs that stay are held at the width they had until the change is
    // over, then left at the width they settle at (the same one unless the
    // strip was crowded). Nothing about them is squeezed by what comes or goes.
    if (moved || closing) {
      const time = closing ? CLOSE_MS : duration("base");
      for (const row of rows) {
        const key = row.dataset.motionKey ?? "";
        const from = widths.get(key) ?? 0;
        const to = this.#widths.get(key) ?? 0;
        if (!before.has(key) || from <= 0 || to <= 0) continue;
        row.animate(
          [
            { flexShrink: 0, flexBasis: `${from}px`, minWidth: `${from}px`, maxWidth: `${from}px` },
            { flexShrink: 0, flexBasis: `${to}px`, minWidth: `${to}px`, maxWidth: `${to}px` },
          ],
          { duration: time, easing: closing ? CLOSE_EASE : easing("emphasized") },
        );
      }
    }
    if (closing) for (const [key, tab] of gone) this.#shrink(list, tab, widths.get(key) ?? 0);
  }

  /** Puts a closed tab back, unreachable and anonymous, and lets it shrink. */
  #shrink(list: HTMLElement, tab: Held, width: number) {
    if (width <= 0) return;
    const copy = tab.copy;
    for (const node of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
      for (const name of node.getAttributeNames()) {
        if (name.startsWith("data-zephium-") || name === "id") node.removeAttribute(name);
      }
    }
    copy.removeAttribute(KEY);
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    // The copy is the tab as it was, plate and all, with its contents clipped
    // as the room closes in on them: nothing fades and nothing is scaled.
    Object.assign(copy.style, { pointerEvents: "none", overflow: "hidden" });
    list.insertBefore(copy, list.children[Math.min(tab.index, list.children.length)] ?? null);
    const shrink = copy.animate(
      [
        { flexBasis: `${width}px`, maxWidth: `${width}px` },
        { flexBasis: "0px", maxWidth: "0px", minWidth: "0px" },
      ],
      { duration: CLOSE_MS, easing: CLOSE_EASE, fill: "forwards" },
    );
    void shrink.finished.catch(() => undefined).then(() => copy.remove());
  }
}
