/**
 * Where the reader was in each open document, so switching tabs and coming
 * back lands on the same spot. One map per `<Canvas>`; keys are artifact ids,
 * values are vertical offsets in CSS pixels. View state only — nothing here is
 * persisted or sent anywhere.
 */

import { createContext, useContext } from "react";

export type ScrollMemory = Map<string, number>;

export const ScrollMemoryContext = createContext<ScrollMemory | null>(null);

export const useScrollMemory = (): ScrollMemory | null => useContext(ScrollMemoryContext);

/** A finite, non-negative offset or `null` (a frame's report is untrusted input). */
export function scrollOffsetOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}
