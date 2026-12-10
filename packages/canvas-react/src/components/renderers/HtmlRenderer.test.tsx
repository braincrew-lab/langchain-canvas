/**
 * A read-only host shows a page to look at: the edit toolbar is left out and
 * the frame is flagged so selection and editing remain disabled.
 * Rendered with react-dom directly (no testing library in this package).
 */
import { act } from "react";
// @ts-expect-error — react-dom ships no types here and this package adds no
// devDependency for a single test; the runtime import is real.
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Artifact, HtmlData } from "../../protocol/artifacts";
import { createCanvasStore } from "../../store/store";
import { CanvasProvider } from "../../store/context";
import { ChromeProvider, DEFAULT_LABELS, type CanvasChrome } from "../chrome";
import { HtmlRenderer } from "./HtmlRenderer";
import { ElementSelectionContext } from "../../hooks/elementSelection";
import type { CanvasElementSelectionProps } from "../../protocol/elements";

const page: Artifact<HtmlData> = {
  id: "dash.html",
  type: "html",
  title: "Dash",
  version: 1,
  status: "complete",
  data: { html: "<!doctype html><html><head></head><body><h1>Hi</h1></body></html>" },
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.unstubAllGlobals();
});

function mount(
  readOnly: boolean,
  {
    chrome,
    artifact = page,
    assetBaseUrl,
    selection = {},
  }: { chrome?: Partial<CanvasChrome>; artifact?: Artifact<HtmlData>; assetBaseUrl?: string; selection?: CanvasElementSelectionProps } = {},
) {
  const store = createCanvasStore();
  store.getState().applyEvent({ type: "canvas.create", artifact });
  store.getState().setReadOnly(readOnly);
  if (assetBaseUrl !== undefined) store.getState().setAssetBaseUrl(assetBaseUrl);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <CanvasProvider store={store}>
        <ChromeProvider chrome={chrome}>
          <ElementSelectionContext.Provider value={selection}>
            <HtmlRenderer artifact={artifact} />
          </ElementSelectionContext.Provider>
        </ChromeProvider>
      </CanvasProvider>,
    ),
  );
  return store;
}

describe("HtmlRenderer readOnly", () => {
  it("draws the edit toolbar by default", () => {
    mount(false);
    expect(host!.querySelectorAll(".cv-html-add").length).toBeGreaterThan(0);
    expect(host!.textContent).toContain(DEFAULT_LABELS.modeCode);
  });

  it("read-only leaves out editing controls", () => {
    mount(true);
    expect(host!.querySelectorAll(".cv-html-add").length).toBe(0);
    expect(host!.textContent).not.toContain(DEFAULT_LABELS.modeCode);
    // the device-width switch is the one control that stays
    expect(host!.querySelectorAll(".cv-html-seg button").length).toBe(3);
  });
});

describe("HtmlRenderer iframe sandbox", () => {
  it("is allow-scripts only on the non-slide (web page) iframe", () => {
    mount(false);
    expect(host!.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  });

  it("is allow-scripts only on the fixed-aspect slide iframe", () => {
    if (typeof ResizeObserver === "undefined") {
      vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    }
    mount(false, { artifact: { ...page, meta: { ratio: "16:9" } } });
    expect(host!.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-scripts");
  });
});

describe("HtmlRenderer srcDoc CSP", () => {
  it("carries a meta CSP as the first head element, independent of any route or parent CSP", () => {
    mount(false);
    const srcDoc = host!.querySelector("iframe")!.getAttribute("srcdoc")!;
    expect(srcDoc.startsWith('<!DOCTYPE html><meta http-equiv="Content-Security-Policy"')).toBe(true);
    const doc = new DOMParser().parseFromString(srcDoc, "text/html");
    const meta = doc.head?.firstElementChild;
    expect(meta?.tagName.toLowerCase()).toBe("meta");
    expect(meta?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
    expect(meta?.getAttribute("content")).not.toContain("connect-src");
  });

  function contentOf(host: HTMLDivElement): string {
    const srcDoc = host.querySelector("iframe")!.getAttribute("srcdoc")!;
    const doc = new DOMParser().parseFromString(srcDoc, "text/html");
    return doc.head!.firstElementChild!.getAttribute("content")!;
  }

  it("allows an absolute asset base URL's own origin, derived automatically (no assetOrigins prop path exists)", () => {
    mount(false, { assetBaseUrl: "https://cdn.example.com/files/" });
    const content = contentOf(host!);
    expect(content).toContain("https://cdn.example.com");
    expect(content).not.toContain("connect-src");
  });

  it("resolves a relative asset base URL to the parent page's origin, not the opaque srcDoc iframe origin", () => {
    mount(false, { assetBaseUrl: "/api/canvas/files/" });
    const content = contentOf(host!);
    expect(content).toContain(window.location.origin);
    expect(content).not.toContain("connect-src");
  });

  it("omits any asset origin when no asset base URL is configured", () => {
    mount(false);
    const content = contentOf(host!);
    expect(content).toBe("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'");
  });
});

describe("HtmlRenderer preview width switch", () => {
  it("a host can leave the switch out of the edit toolbar", () => {
    mount(false, { chrome: { htmlPreviewWidth: false } });
    expect(host!.querySelectorAll(".cv-html-add").length).toBeGreaterThan(0);
    expect(host!.textContent).not.toContain(DEFAULT_LABELS.viewportMobile);
    // only the design / code switch is left
    expect(host!.querySelectorAll(".cv-html-seg button").length).toBe(2);
    expect(host!.querySelector("iframe")?.style.width).toBe("100%");
  });

  it("read-only without the switch draws no toolbar at all", () => {
    mount(true, { chrome: { htmlPreviewWidth: false } });
    expect(host!.querySelector(".cv-html-bar")).toBeNull();
    expect(host!.querySelector("iframe")?.style.width).toBe("100%");
  });

  it("a read-only fixed-ratio slide draws no empty toolbar", () => {
    if (typeof ResizeObserver === "undefined") {
      vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    }
    mount(true, { artifact: { ...page, meta: { ratio: "16:9" } } });
    expect(host!.querySelector(".cv-html-bar")).toBeNull();
    expect(host!.querySelector("iframe")).not.toBeNull();
  });
});

it("rejects frame edits in read-only mode and forwards Escape only from its own frame", () => {
  const store = mount(true);
  const frame = host!.querySelector("iframe")!;
  const edited = vi.fn();
  store.getState().setOnUserEdit(edited);
  const keys: string[] = [];
  host!.addEventListener("keydown", (event) => keys.push(event.key));
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source: frame.contentWindow,
    data: { source: "langchain-canvas", type: "doc_edit", html: "<p>Changed</p>" },
  })));
  expect(store.getState().canvas.artifacts[page.id].data).toEqual(page.data);
  expect(edited).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source: window,
    data: { source: "langchain-canvas", type: "viewer_escape" },
  })));
  expect(keys).toEqual([]);
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source: frame.contentWindow,
    data: { source: "langchain-canvas", type: "viewer_escape" },
  })));
  expect(keys).toEqual(["Escape"]);
});

it("semantic selection opt-in does not enable the HTML editor or relax its sandbox", () => {
  const onAddElement = vi.fn();
  const store = mount(true, { selection: { selectionMode: "elements", onAddElement } });
  const frame = host!.querySelector("iframe")!;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(host!.querySelectorAll(".cv-html-add")).toHaveLength(0);
  act(() => window.dispatchEvent(new MessageEvent("message", {
    source: frame.contentWindow,
    data: { source: "langchain-canvas", type: "doc_edit", html: "<p>Changed</p>" },
  })));
  expect(store.getState().canvas.artifacts[page.id].data).toEqual(page.data);
  expect(onAddElement).not.toHaveBeenCalled();
});

describe("HtmlRenderer asset ticket rotation", () => {
  const withTicket = (ticket: string, thread = "t1") =>
    `https://api.example.com/threads/${thread}/canvas/file?ticket=${ticket}&path=`;
  const frame = () => host!.querySelector("iframe")!;

  it("keeps the page loaded when only the ticket in the asset URL changes", () => {
    const store = mount(false, { assetBaseUrl: withTicket("first") });
    const before = frame().getAttribute("srcdoc");
    const posted = vi.fn();
    Object.defineProperty(frame(), "contentWindow", { value: { postMessage: posted }, configurable: true });

    act(() => store.getState().setAssetBaseUrl(withTicket("second")));

    // A rewritten srcdoc reloads the page and drops what the reader did in it.
    expect(frame().getAttribute("srcdoc")).toBe(before);
    expect(posted).toHaveBeenCalledWith(
      expect.objectContaining({ type: "asset_base", value: withTicket("second") }),
      "*",
    );
  });

  it("rebuilds the page when the asset URL points somewhere else", () => {
    const store = mount(false, { assetBaseUrl: withTicket("first", "t1") });
    const before = frame().getAttribute("srcdoc");

    act(() => store.getState().setAssetBaseUrl(withTicket("first", "t2")));

    expect(frame().getAttribute("srcdoc")).not.toBe(before);
    expect(frame().getAttribute("srcdoc")).toContain("/threads/t2/");
  });
});

describe("HtmlRenderer first paint", () => {
  it("nudges the frame's layout once a page loads, without reloading it", () => {
    mount(false);
    const frame = host!.querySelector("iframe")!;
    const before = frame.getAttribute("srcdoc");
    const styles: Array<string | null> = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) styles.push((record.target as HTMLElement).style.display);
    });
    observer.observe(frame, { attributes: true, attributeFilter: ["style"] });

    // Chrome can leave a freshly mounted sandboxed srcdoc frame unpainted until
    // its box is laid out again (measured on a live canvas: 4 of 4 blank).
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    // Mutation records are delivered as a microtask; take them now.
    for (const record of observer.takeRecords()) styles.push((record.target as HTMLElement).style.display);
    observer.disconnect();

    expect(styles.length).toBeGreaterThan(0);
    expect(frame.style.display).toBe("");
    expect(frame.getAttribute("srcdoc")).toBe(before);
  });
});

describe("HtmlRenderer links between canvas pages", () => {
  const site = (id: string): Artifact<HtmlData> => ({
    ...page,
    id,
    title: id,
    data: { html: `<!doctype html><html><body><nav><a href="about.html">About</a></nav><section id="team"></section></body></html>` },
  });

  function mountSite(readOnly = true) {
    const store = mount(readOnly, { artifact: site("index.html") });
    act(() => {
      store.getState().applyEvent({ type: "canvas.create", artifact: site("about.html") });
      store.getState().setActiveArtifact("index.html");
    });
    return store;
  }

  function fromFrame(data: unknown, source: MessageEventSource | null = host!.querySelector("iframe")!.contentWindow) {
    act(() => window.dispatchEvent(new MessageEvent("message", { source, data })));
  }

  it("opens the linked root page's tab and queues its fragment", () => {
    const store = mountSite();
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "./about.html#team" });
    expect(store.getState().canvas.activeId).toBe("about.html");
    expect(store.getState().pageFragment).toMatchObject({ artifactId: "about.html", fragment: "team" });
  });

  it("reopens a closed page's tab", () => {
    const store = mountSite();
    act(() => store.getState().closeArtifact("about.html"));
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "about.html" });
    expect(store.getState().canvas.activeId).toBe("about.html");
    expect(store.getState().closedArtifactIds).not.toContain("about.html");
  });

  it("rejects a forged message from another frame, traversal, external URLs and edit mode", () => {
    const store = mountSite();
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "about.html" }, window);
    for (const href of ["../about.html", "%2e%2e/about.html", "https://evil.test/about.html", "/about.html", 42]) {
      fromFrame({ source: "langchain-canvas", type: "open_page", href });
    }
    expect(store.getState().canvas.activeId).toBe("index.html");
    expect(host!.querySelector(".cv-html-notice")).toBeNull();

    act(() => store.getState().setReadOnly(false));
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "about.html" });
    expect(store.getState().canvas.activeId).toBe("index.html");
  });

  it("says briefly that a missing page is not on the canvas, and stays put", () => {
    vi.useFakeTimers();
    try {
      const store = mountSite();
      fromFrame({ source: "langchain-canvas", type: "open_page", href: "pricing.html" });
      expect(store.getState().canvas.activeId).toBe("index.html");
      expect(host!.querySelector(".cv-html-notice")?.textContent).toBe(DEFAULT_LABELS.pageLinkMissing("pricing.html"));
      act(() => { vi.advanceTimersByTime(4000); });
      expect(host!.querySelector(".cv-html-notice")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("hands the validated link to the host handler, which may take over", () => {
    const store = mountSite();
    const handler = vi.fn(() => true);
    act(() => store.getState().setOnOpenPage(handler));
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "about.html#team" });
    expect(handler).toHaveBeenCalledWith({ path: "about.html", fragment: "team", from: "index.html", exists: true });
    expect(store.getState().canvas.activeId).toBe("index.html");

    handler.mockReturnValue(undefined as unknown as boolean);
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "about.html" });
    expect(store.getState().canvas.activeId).toBe("about.html");
  });

  it("scrolls the opened page to the fragment once its frame has loaded", () => {
    const store = mount(true, { artifact: site("about.html") });
    act(() => store.getState().openPage("about.html", "team"));
    const frame = host!.querySelector("iframe")!;
    const posted = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    expect(posted).not.toHaveBeenCalled();
    act(() => { frame.dispatchEvent(new Event("load")); });
    expect(posted).toHaveBeenCalledWith({ source: "langchain-canvas", type: "scroll_fragment", id: "team" }, "*");
    expect(store.getState().pageFragment).toBeNull();
  });

  it("a link to the page itself with a fragment scrolls in place, smoothly like a bare #fragment", () => {
    const store = mountSite();
    const frame = host!.querySelector("iframe")!;
    act(() => { frame.dispatchEvent(new Event("load")); });
    const posted = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "index.html#team" });
    expect(store.getState().canvas.activeId).toBe("index.html");
    expect(store.getState().pageFragment).toBeNull();
    expect(posted).toHaveBeenCalledWith({ source: "langchain-canvas", type: "scroll_fragment", id: "team", smooth: true }, "*");
  });

  it("a page's missing-page note does not follow the reader to another html tab", () => {
    const store = mountSite();
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "pricing.html" });
    expect(host!.querySelector(".cv-html-notice")).not.toBeNull();
    // The same renderer instance shows another artifact (as Canvas does across html tabs).
    act(() =>
      root!.render(
        <CanvasProvider store={store}>
          <ChromeProvider>
            <ElementSelectionContext.Provider value={{}}>
              <HtmlRenderer artifact={site("about.html")} />
            </ElementSelectionContext.Provider>
          </ChromeProvider>
        </CanvasProvider>,
      ),
    );
    expect(host!.querySelector(".cv-html-notice")).toBeNull();
  });

  it("a link to a root .html name that is not an html artifact counts as missing", () => {
    const store = mountSite();
    act(() => {
      store.getState().applyEvent({
        type: "canvas.create",
        artifact: { id: "notes.html", type: "document", title: "notes", version: 1, status: "complete", data: { markdown: "x" } } as never,
      });
      store.getState().setActiveArtifact("index.html");
    });
    const handler = vi.fn();
    act(() => store.getState().setOnOpenPage(handler));
    fromFrame({ source: "langchain-canvas", type: "open_page", href: "notes.html#a" });
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ path: "notes.html", exists: false }));
    expect(store.getState().canvas.activeId).toBe("index.html");
    expect(store.getState().pageFragment).toBeNull();
  });
});

describe("canvas store page fragments", () => {
  const html = (id: string, type = "html"): Artifact =>
    ({ id, type, title: id, version: 1, status: "complete", data: type === "html" ? { html: "<p></p>" } : { markdown: "" } }) as never;

  it("a manual switch to another tab drops a pending fragment", () => {
    const store = createCanvasStore();
    store.getState().applyEvent({ type: "canvas.create", artifact: html("index.html") });
    store.getState().applyEvent({ type: "canvas.create", artifact: html("about.html") });
    store.getState().openPage("about.html", "team");
    expect(store.getState().pageFragment).toMatchObject({ artifactId: "about.html", fragment: "team" });
    store.getState().setActiveArtifact("about.html");
    expect(store.getState().pageFragment).not.toBeNull();
    store.getState().setActiveArtifact("index.html");
    expect(store.getState().pageFragment).toBeNull();
  });

  it("only an html page gets a pending fragment", () => {
    const store = createCanvasStore();
    store.getState().applyEvent({ type: "canvas.create", artifact: html("notes.html", "document") });
    store.getState().openPage("notes.html", "a");
    expect(store.getState().canvas.activeId).toBe("notes.html");
    expect(store.getState().pageFragment).toBeNull();
  });
});

describe("HtmlRenderer viewer bridge", () => {
  const post = (frame: HTMLIFrameElement, data: Record<string, unknown>) =>
    act(() => window.dispatchEvent(new MessageEvent("message", {
      source: frame.contentWindow,
      data: { source: "langchain-canvas", ...data },
    })));

  it("replays the panel toggle key from its own read-only frame on the frame element", () => {
    mount(true);
    const frame = host!.querySelector("iframe")!;
    const keys: { key: string; ctrl: boolean; meta: boolean }[] = [];
    host!.addEventListener("keydown", (event) => keys.push({ key: event.key, ctrl: event.ctrlKey, meta: event.metaKey }));
    post(frame, { type: "viewer_key", key: "a", ctrlKey: true });
    act(() => window.dispatchEvent(new MessageEvent("message", {
      source: window,
      data: { source: "langchain-canvas", type: "viewer_key", key: "\\", ctrlKey: true },
    })));
    expect(keys).toEqual([]);
    post(frame, { type: "viewer_key", key: "\\", ctrlKey: true, metaKey: "yes" });
    expect(keys).toEqual([{ key: "\\", ctrl: true, meta: false }]);
  });

  it("ignores the panel toggle key from an editable frame", () => {
    mount(false);
    const frame = host!.querySelector("iframe")!;
    const keys: string[] = [];
    host!.addEventListener("keydown", (event) => keys.push(event.key));
    post(frame, { type: "viewer_key", key: "\\", ctrlKey: true });
    expect(keys).toEqual([]);
  });

  it("keeps the frame transparent until its first load", () => {
    mount(true);
    const frame = host!.querySelector("iframe")!;
    expect(frame.classList.contains("is-loading")).toBe(true);
    act(() => frame.dispatchEvent(new Event("load")));
    expect(frame.classList.contains("is-loading")).toBe(false);
  });
});
