// @vitest-environment node
/**
 * Web page viewport gate (Chromium): a page shown in the canvas frame keeps a
 * real viewport — nothing is clipped at the frame's edges and every overflow
 * can be scrolled to — at phone, narrow-panel and wide-panel frame widths.
 *
 * Each fixture goes through the same `withScrollableBody` the renderer uses
 * and is loaded as `srcdoc` in a sandboxed frame of a fixed size inside a
 * host page, the way the panel hosts it.
 *
 * `CANVAS_BROWSER_GATE=1` is the call switch (a bare `vitest run` collects
 * this file too, so `playwright` is imported inside the suite). With the
 * switch on, a missing Chromium is a FAIL, never a skip.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ensureBrowsersPath } from "../../export/__gate__/fontServer";
import { withScrollableBody } from "./pageViewport";

const TALL = Array.from({ length: 40 }, (_, i) => `<p>Line ${i + 1}</p>`).join("");

const FIXTURES: Record<string, string> = {
  // A base sheet that makes every top-level block `width:100%` plus a page
  // rule that adds a margin: the block is wider than the body.
  "full-width blocks with a margin": `<!doctype html><html><head><style>
    *{box-sizing:border-box} body{margin:0} body > *{width:100%;padding:0 20px}
    html{scroll-behavior:smooth} .card{margin:10px;padding:20px;border:1px solid #ccc}</style></head>
    <body><h1>Team</h1><div class="card">One</div><div class="card">Two</div>${TALL}</body></html>`,
  "100vw hero": `<!doctype html><html><head><style>body{margin:8px}</style></head>
    <body><div style="width:100vw;height:160px;background:#eef">Hero</div>${TALL}</body></html>`,
  "fixed-width table": `<!doctype html><html><body><table style="width:900px;border:1px solid">
    <tr><td>A</td><td style="text-align:right">Z</td></tr></table>${TALL}</body></html>`,
  "template that hides overflow": `<!doctype html><html><head><style>
    html,body{overflow:hidden;height:100vh;margin:0}</style></head><body>${TALL}</body></html>`,
};

const FRAMES = [
  { width: 375, height: 640 },
  { width: 360, height: 700 },
  { width: 627, height: 740 },
  { width: 1180, height: 780 },
];

interface Measure {
  frameInHost: boolean;
  bodyOverflowX: string;
  scrollWidth: number;
  clientWidth: number;
  rightmost: number;
  reachedRight: boolean;
  reachedBottom: boolean;
}

type Browser = import("playwright").Browser;
type Page = import("playwright").Page;

describe.skipIf(process.env.CANVAS_BROWSER_GATE !== "1")("web page viewport in the canvas frame", () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    ensureBrowsersPath();
    const { chromium } = await import("playwright");
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  async function measure(html: string, width: number, height: number): Promise<Measure> {
    await page.setContent(
      `<!doctype html><html><body style="margin:0"><div id="host" style="width:${width}px;height:${height}px;overflow:hidden">` +
        `<iframe id="f" sandbox="allow-scripts allow-same-origin" style="display:block;width:100%;height:100%;border:0"></iframe></div></body></html>`,
    );
    // `allow-same-origin` only so the test can read the frame; the panel
    // itself loads with `allow-scripts` alone.
    await page.$eval("#f", (frame, doc) => new Promise<void>((resolve) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      (frame as HTMLIFrameElement).srcdoc = doc;
    }), html);
    return page.$eval("#f", (frame) => {
      const host = frame.parentElement!.getBoundingClientRect();
      const box = frame.getBoundingClientRect();
      const doc = (frame as HTMLIFrameElement).contentDocument!;
      const win = (frame as HTMLIFrameElement).contentWindow!;
      const root = doc.scrollingElement as HTMLElement;
      let rightmost = 0;
      doc.body.querySelectorAll("*").forEach((el) => {
        rightmost = Math.max(rightmost, el.getBoundingClientRect().right + win.scrollX);
      });
      // Instant: a page's own `scroll-behavior: smooth` would defer the jump.
      root.scrollTo({ left: 1e6, top: 1e6, behavior: "instant" });
      const reachedRight = Math.ceil(root.scrollLeft + root.clientWidth) >= Math.floor(rightmost);
      const reachedBottom = root.scrollHeight <= root.clientHeight || root.scrollTop > 0;
      return {
        frameInHost:
          box.left >= host.left && box.top >= host.top && box.right <= host.right && box.bottom <= host.bottom,
        bodyOverflowX: win.getComputedStyle(doc.body).overflowX,
        scrollWidth: root.scrollWidth,
        clientWidth: root.clientWidth,
        rightmost,
        reachedRight,
        reachedBottom,
      };
    });
  }

  for (const [name, html] of Object.entries(FIXTURES)) {
    for (const { width, height } of FRAMES) {
      it(`${name} at ${width}px: no clipping, every overflow scrollable`, async () => {
        const m = await measure(withScrollableBody(html), width, height);
        expect(m.frameInHost).toBe(true);
        // `body` never becomes the scroll container that hides wide content.
        expect(m.bodyOverflowX).toBe("visible");
        // Everything the page draws lies within the scrollable width…
        expect(m.scrollWidth).toBeGreaterThanOrEqual(Math.floor(m.rightmost));
        // …and the frame can scroll to its right edge and to its end.
        expect(m.reachedRight).toBe(true);
        expect(m.reachedBottom).toBe(true);
      });
    }
  }
});
