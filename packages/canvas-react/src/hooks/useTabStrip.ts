/**
 * View behaviour of the document tab strip:
 *
 * - `newIds`: tabs that arrived after the strip first rendered, for a short
 *   entrance highlight (the tabs present when the panel opens do not flash).
 * - `data-overflow-start` / `data-overflow-end` on the strip while there is
 *   more to scroll toward that edge, so the stylesheet can fade it.
 * - a vertical wheel over an overflowing strip scrolls it sideways.
 */

import { useEffect, useRef, useState, type RefObject } from "react";

/** How long a new tab keeps its entrance class (covers the CSS highlight). */
export const NEW_TAB_MS = 1500;

export function useTabStrip(tabs: string[], stripRef: RefObject<HTMLElement | null>): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null) seen.current = new Set(tabs);
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const known = seen.current!;
    const added = tabs.filter((id) => !known.has(id));
    if (!added.length) return;
    added.forEach((id) => known.add(id));
    setNewIds((current) => new Set([...current, ...added]));
    const timer = setTimeout(() => {
      setNewIds((current) => new Set([...current].filter((id) => !added.includes(id))));
    }, NEW_TAB_MS);
    return () => clearTimeout(timer);
  }, [tabs]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const mark = () => {
      const start = strip.scrollLeft > 1;
      const end = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      strip.toggleAttribute("data-overflow-start", start);
      strip.toggleAttribute("data-overflow-end", end);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaX !== 0 || event.deltaY === 0 || strip.scrollWidth <= strip.clientWidth) return;
      strip.scrollLeft += event.deltaY;
    };
    mark();
    strip.addEventListener("scroll", mark, { passive: true });
    strip.addEventListener("wheel", onWheel, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    observer?.observe(strip);
    return () => {
      strip.removeEventListener("scroll", mark);
      strip.removeEventListener("wheel", onWheel);
      observer?.disconnect();
    };
  }, [tabs, stripRef]);

  return newIds;
}
