import { duration, easing } from "$shared/lib/motion";

/**
 * Reordering a list in place. The rows it passes slide aside to open a slot
 * for the row being dragged, which waits in that slot as a placeholder while
 * a card of it follows the pointer; all by transform, so the list never lays
 * itself out while a finger is down. Nothing is committed
 * until the drop; then the transforms are held until the reordered list
 * arrives and hands its rows to the list's own motion, which lands each one
 * from wherever it is drawn.
 */

const KEY = "data-motion-key";

type Slot = { element: HTMLElement; rect: DOMRect };

/** Which way the rows run: a sidebar column is vertical, a tab strip horizontal. */
export type Axis = "x" | "y";

export class Reorder {
  #slots: Slot[];
  #from: number;
  #index: number;
  #pointerStart: number;
  #step: number;
  #reach: number;
  #inside = false;
  #axis: Axis;

  private constructor(
    slots: Slot[],
    from: number,
    pointerStart: number,
    step: number,
    reach: number,
    axis: Axis,
  ) {
    this.#axis = axis;
    this.#slots = slots;
    this.#from = from;
    this.#index = from;
    this.#pointerStart = pointerStart;
    this.#step = step;
    this.#reach = reach;
  }

  /** Starts a reorder of the direct row `key` in `list`, or declines when
   *  the row is not one the list can reorder by itself. */
  static begin(
    list: HTMLElement | undefined,
    key: string,
    pointer: number,
    region?: HTMLElement,
    axis: Axis = "y",
  ): Reorder | null {
    if (!list) return null;
    const slots = [...list.querySelectorAll<HTMLElement>(`:scope > [${KEY}]`)]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ element, rect: element.getBoundingClientRect() }));
    const from = slots.findIndex((slot) => slot.element.getAttribute(KEY) === key);
    if (from < 0 || slots.length < 2) return null;
    const next = slots[from + 1] ?? slots[from - 1]!;
    const start = (rect: DOMRect) => (axis === "x" ? rect.left : rect.top);
    const end = (rect: DOMRect) => (axis === "x" ? rect.right : rect.bottom);
    const step =
      from + 1 < slots.length
        ? start(next.rect) - start(slots[from]!.rect)
        : start(slots[from]!.rect) - start(next.rect);
    const motion = `transform ${duration("base")}ms ${easing("emphasized")}`;
    // The dragged row steps from slot to slot with the rest; only its dimming
    // eases in.
    const lift = ["opacity"]
      .map((property) => `${property} ${duration("fast")}ms ${easing("out")}`)
      .join(", ");
    for (const [index, slot] of slots.entries()) {
      slot.element.style.transition = index === from ? `${lift}, ${motion}` : motion;
    }
    const dragged = slots[from]!.element;
    dragged.dataset.lifted = "";
    // Past the last row the list's own space still means the end of it.
    const reach = Math.max(
      end(slots.at(-1)!.rect),
      end(region?.getBoundingClientRect() ?? new DOMRect()),
    );
    return new Reorder(slots, from, pointer, Math.abs(step), reach, axis);
  }

  /** Follows the pointer. Returns whether it is over the list, where a drop
   *  reorders; elsewhere the list rests and the drop means something else. */
  update(x: number, y: number): boolean {
    const horizontal = this.#axis === "x";
    // Along the rows' own axis; across it is the other one.
    const along = horizontal ? x : y;
    const across = horizontal ? y : x;
    const start = (rect: DOMRect) => (horizontal ? rect.left : rect.top);
    const end = (rect: DOMRect) => (horizontal ? rect.right : rect.bottom);
    const size = (rect: DOMRect) => (horizontal ? rect.width : rect.height);
    const first = this.#slots[0]!.rect;
    const last = this.#slots.at(-1)!.rect;
    const inside =
      across >= (horizontal ? first.top : first.left) - 12 &&
      across <= (horizontal ? first.bottom : first.right) + 12 &&
      along >= start(first) - this.#step / 2 &&
      along <= Math.max(end(last) + this.#step / 2, this.#reach);
    const dragged = this.#slots[this.#from]!;
    if (!inside) {
      if (this.#inside) this.#rest();
      this.#inside = false;
      return false;
    }
    this.#inside = true;
    dragged.element.dataset.lifted = "";

    // Where the row would land if let go decides the slot; the row itself
    // waits there.
    const travel = Math.max(
      start(first) - start(dragged.rect),
      Math.min(start(last) - start(dragged.rect), along - this.#pointerStart),
    );
    const centre = start(dragged.rect) + size(dragged.rect) / 2 + travel;
    let index = 0;
    for (const [at, slot] of this.#slots.entries()) {
      if (at === this.#from) continue;
      // A tie counts as passed: travel stops with the row's centre on the
      // last row's, and the end of the list must still be reachable.
      if (start(slot.rect) + size(slot.rect) / 2 <= centre) index += 1;
    }
    const translate = horizontal ? "translateX" : "translateY";
    dragged.element.style.transform =
      index === this.#from ? "" : `${translate}(${(index - this.#from) * this.#step}px)`;
    this.#index = index;
    for (const [at, slot] of this.#slots.entries()) {
      if (at === this.#from) continue;
      const shift =
        at > this.#from && at <= index
          ? -this.#step
          : at < this.#from && at >= index
            ? this.#step
            : 0;
      slot.element.style.transform = shift === 0 ? "" : `${translate}(${shift}px)`;
    }
    return true;
  }

  /** The slot the dragged row would take. */
  get slot() {
    return this.#index;
  }

  /** Where the drop lands: whether anything moved, and the tab it goes before. */
  target(): { changed: boolean; before: string | null } {
    if (!this.#inside || this.#index === this.#from) return { changed: false, before: null };
    // The first tab at or after the slot: a folder has no tab of its own to
    // stand before, so the drop lands before the next row that does.
    const others = this.#slots.filter((_, at) => at !== this.#from).slice(this.#index);
    for (const { element } of others) {
      const tab = element.dataset.zephiumTabId
        ? element
        : element.querySelector<HTMLElement>("[data-zephium-tab-id]");
      if (tab?.dataset.zephiumTabId) return { changed: true, before: tab.dataset.zephiumTabId };
    }
    return { changed: true, before: null };
  }

  /** No reorder after all: everything slides back to where it was. */
  release() {
    const dragged = this.#slots[this.#from]!.element;
    dragged.style.transition = `transform ${duration("base")}ms ${easing("emphasized")}`;
    this.#rest();
    const done = () => this.clear();
    setTimeout(done, duration("base"));
  }

  /** The reordered list has arrived: drop the transforms without animating,
   *  after its motion has measured where every row was drawn. */
  clear() {
    for (const { element } of this.#slots) {
      element.style.transition = "none";
      element.style.transform = "";
      delete element.dataset.lifted;
    }
    requestAnimationFrame(() => {
      for (const { element } of this.#slots) element.style.transition = "";
    });
  }

  #rest() {
    for (const { element } of this.#slots) element.style.transform = "";
    delete this.#slots[this.#from]!.element.dataset.lifted;
  }
}
