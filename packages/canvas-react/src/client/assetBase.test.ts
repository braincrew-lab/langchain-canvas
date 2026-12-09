/** A renewed asset URL reaches a loaded page by message, without a reload.
 *  Exercised in jsdom by running the injected scripts against a real document. */
import { afterEach, describe, expect, it } from "vitest";

import { INSPECTOR_MARK, withInspector } from "./inspector";

const FIRST = "https://api.example.com/canvas/file?ticket=first&path=";
const SECOND = "https://api.example.com/canvas/file?ticket=second&path=";

function load(body: string, assetBaseUrl: string) {
  const doc = new DOMParser().parseFromString(withInspector(`<html><body>${body}</body></html>`, assetBaseUrl), "text/html");
  document.body.innerHTML = doc.body.innerHTML;
  for (const script of Array.from(doc.querySelectorAll("script[data-lcx]"))) new Function(script.textContent ?? "")();
}

function post(data: unknown) {
  window.dispatchEvent(new MessageEvent("message", { data }));
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.innerHTML = "";
  delete (window as unknown as { __LCX_ASSET_BASE?: string }).__LCX_ASSET_BASE;
});

describe("asset_base message", () => {
  // One load per file: the injected scripts leave listeners and an observer on
  // the shared jsdom window, so a second load in another test would overlap.
  it("only the canvas can renew the URL, and later images use the renewed one", async () => {
    load('<img id="a" src="assets/a.png">', FIRST);
    expect(document.getElementById("a")!.getAttribute("src")).toBe(`${FIRST}assets%2Fa.png`);

    const add = async (name: string) => {
      const img = document.createElement("img");
      img.setAttribute("src", `assets/${name}`);
      document.body.appendChild(img);
      await flush();
      return img.getAttribute("src");
    };

    post({ source: "elsewhere", type: "asset_base", value: SECOND });
    expect(await add("b.png")).toBe(`${FIRST}assets%2Fb.png`);

    post({ source: INSPECTOR_MARK, type: "asset_base", value: SECOND });
    expect(await add("c.png")).toBe(`${SECOND}assets%2Fc.png`);
    // jsdom never finishes loading an image, so "a" counts as still loading and
    // is pointed at the renewed URL; a browser leaves an image it already has.
    expect(document.getElementById("a")!.getAttribute("src")).toBe(`${SECOND}assets%2Fa.png`);
  });
});
