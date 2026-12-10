/**
 * Panel motion and view memory: a write-progress line while the open document
 * streams, an entrance class only for tabs that arrive after the strip first
 * rendered, and the reading position of a web page restored on a tab return.
 * Rendered with react-dom directly (no testing library in this package).
 */
import { act } from "react";
// @ts-expect-error — react-dom ships no types here and this package adds no
// devDependency for a single test; the runtime import is real.
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import type { Artifact } from "../protocol/artifacts";
import { createCanvasStore } from "../store/store";
import { CanvasProvider } from "../store/context";
import { Canvas } from "./Canvas";
import { NEW_TAB_MS } from "../hooks/useTabStrip";

const page = (id: string, status: Artifact["status"] = "complete"): Artifact => ({
  id,
  type: "html",
  title: id,
  version: 1,
  status,
  data: { html: `<!doctype html><html><body><h1>${id}</h1></body></html>` },
});

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

function mount(store: ReturnType<typeof createCanvasStore>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<CanvasProvider store={store}><Canvas readOnly chrome={{ tabClose: true }} /></CanvasProvider>));
}

it("draws the write-progress line only while the open document streams", () => {
  const store = createCanvasStore();
  store.getState().applyEvent({ type: "canvas.create", artifact: page("a.html", "streaming") });
  mount(store);
  expect(host!.querySelector(".cv-progress")).not.toBeNull();
  act(() => store.getState().applyEvent({ type: "canvas.create", artifact: page("a.html", "complete") }));
  expect(host!.querySelector(".cv-progress")).toBeNull();
});

it("marks only tabs that arrive after the first render as new, for a short while", () => {
  vi.useFakeTimers();
  const store = createCanvasStore();
  store.getState().applyEvent({ type: "canvas.create", artifact: page("a.html") });
  mount(store);
  expect(host!.querySelectorAll(".cv-tab-item.is-new")).toHaveLength(0);
  act(() => store.getState().applyEvent({ type: "canvas.create", artifact: page("b.html") }));
  const fresh = Array.from(host!.querySelectorAll(".cv-tab-item.is-new"));
  expect(fresh.map((item) => item.querySelector(".cv-tab")?.getAttribute("data-artifact-id"))).toEqual(["b.html"]);
  act(() => vi.advanceTimersByTime(NEW_TAB_MS + 10));
  expect(host!.querySelectorAll(".cv-tab-item.is-new")).toHaveLength(0);
});

it("returns a web page to where the reader left it when its tab comes back", () => {
  const store = createCanvasStore();
  store.getState().applyEvent({ type: "canvas.create", artifact: page("a.html") });
  store.getState().applyEvent({ type: "canvas.create", artifact: page("b.html") });
  store.getState().setActiveArtifact("a.html");
  mount(store);
  const frame = () => host!.querySelector("iframe")!;
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source: frame().contentWindow,
    data: { source: "langchain-canvas", type: "viewer_scroll", y: 640 },
  })));
  act(() => store.getState().setActiveArtifact("b.html"));
  act(() => store.getState().setActiveArtifact("a.html"));
  const posted = vi.fn();
  Object.defineProperty(frame(), "contentWindow", { value: { postMessage: posted }, configurable: true });
  act(() => frame().dispatchEvent(new Event("load")));
  expect(posted).toHaveBeenCalledWith({ source: "langchain-canvas", type: "restore_scroll", y: 640 }, "*");
});
