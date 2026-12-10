/** The navigation guard keeps every link inside the frame: in-page anchors
 *  scroll, everything else is dropped. Exercised in jsdom by running the
 *  injected script against a real document. */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NAV_GUARD_SCRIPT, withInspector } from "./inspector";

function mount(html: string, readOnly: boolean) {
  document.body.innerHTML = html;
  (window as unknown as { __LCX_READONLY?: boolean }).__LCX_READONLY = readOnly || undefined;
  new Function(NAV_GUARD_SCRIPT)();
}

function click(el: Element): MouseEvent {
  const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return ev;
}

describe("navigation guard", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("an in-page anchor scrolls to its target instead of navigating (read-only)", () => {
    mount('<nav><a id="l" href="#cover">목차</a></nav><section id="cover"></section>', true);
    const ev = click(document.getElementById("l")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.getElementById("cover")!.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("a click inside the anchor (nested element) is handled too", () => {
    mount('<a href="#top"><span id="s">↑</span></a><div id="top"></div>', true);
    const ev = click(document.getElementById("s")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.getElementById("top")!.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("a bare '#' or a missing target scrolls to the top of the document", () => {
    mount('<a id="a" href="#"></a><a id="b" href="#nowhere"></a>', true);
    click(document.getElementById("a")!);
    click(document.getElementById("b")!);
    expect(document.documentElement.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("an external link never navigates", () => {
    mount('<a id="x" href="https://example.com" target="_blank">out</a>', true);
    const ev = click(document.getElementById("x")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("a form never submits", () => {
    mount('<form id="f" action="/x"><button>go</button></form>', true);
    const ev = new Event("submit", { bubbles: true, cancelable: true });
    document.getElementById("f")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("in edit mode links are blocked but do not scroll (click = select)", () => {
    mount('<a id="l" href="#cover">목차</a><section id="cover"></section>', false);
    const ev = click(document.getElementById("l")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it("a click that is not on a link is left alone", () => {
    mount('<p id="p">text</p>', true);
    const ev = click(document.getElementById("p")!);
    expect(ev.defaultPrevented).toBe(false);
  });

  it("a relative page link is handed to the host as open_page (read-only), the frame never navigates", () => {
    const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    mount('<a id="a" href="about.html">About</a><a id="b" href="./services.html#team">Team</a>', true);
    const ev = click(document.getElementById("a")!);
    click(document.getElementById("b")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(posted.mock.calls.map((call) => call[0])).toEqual([
      { source: "langchain-canvas", type: "open_page", href: "about.html" },
      { source: "langchain-canvas", type: "open_page", href: "./services.html#team" },
    ]);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    posted.mockRestore();
  });

  it("external and protocol links are not handed to the host", () => {
    const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    mount(
      '<a id="a" href="https://example.com/a.html">x</a><a id="b" href="//evil.test/a.html">x</a>' +
        '<a id="c" href="javascript:alert(1)">x</a><a id="d" href="mailto:a@b.c">x</a>',
      true,
    );
    for (const id of ["a", "b", "c", "d"]) expect(click(document.getElementById(id)!).defaultPrevented).toBe(true);
    expect(posted).not.toHaveBeenCalled();
    posted.mockRestore();
  });

  it("in edit mode a page link is blocked and not handed on (click = select)", () => {
    const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    mount('<a id="a" href="about.html">About</a>', false);
    expect(click(document.getElementById("a")!).defaultPrevented).toBe(true);
    expect(posted).not.toHaveBeenCalled();
    posted.mockRestore();
  });

  it("scroll_fragment from the parent scrolls to the element; from anywhere else it is ignored", async () => {
    mount('<section id="team"></section>', true);
    const team = document.getElementById("team")!;
    const data = { source: "langchain-canvas", type: "scroll_fragment", id: "team" };
    window.dispatchEvent(new MessageEvent("message", { data, source: null }));
    expect(team.scrollIntoView).not.toHaveBeenCalled();
    window.dispatchEvent(new MessageEvent("message", { data, source: window.parent }));
    await vi.waitFor(() => expect(team.scrollIntoView).toHaveBeenCalledTimes(1));
    // A page that just opened lands on its fragment at once, like a browser.
    expect(team.scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
  });

  it("a same-page scroll_fragment (smooth) scrolls like a bare #fragment", () => {
    mount('<section id="faq"></section>', true);
    const faq = document.getElementById("faq")!;
    window.dispatchEvent(new MessageEvent("message", {
      data: { source: "langchain-canvas", type: "scroll_fragment", id: "faq", smooth: true },
      source: window.parent,
    }));
    expect(faq.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("an SVG link (href or xlink:href) is cancelled and handled like any link", () => {
    const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    mount(
      '<svg><a id="s1" href="about.html"><text id="t1">a</text></a>' +
        '<a id="s2" xlink:href="https://example.com/"><rect id="r2"></rect></a></svg>',
      true,
    );
    // jsdom's HTML parser drops the namespace on `xlink:href`; set it the way a browser parses it.
    const s2 = document.getElementById("s2")!;
    s2.removeAttribute("xlink:href");
    s2.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "https://example.com/");
    expect(click(document.getElementById("t1")!).defaultPrevented).toBe(true);
    expect(click(document.getElementById("r2")!).defaultPrevented).toBe(true);
    expect(posted.mock.calls.map((call) => call[0])).toEqual([
      { source: "langchain-canvas", type: "open_page", href: "about.html" },
    ]);
    posted.mockRestore();
  });

  it("a link inside an open shadow root is cancelled and handled", () => {
    const posted = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    mount('<div id="host"></div>', true);
    const shadow = document.getElementById("host")!.attachShadow({ mode: "open" });
    shadow.innerHTML = '<a href="services.html#pricing"><span id="in">go</span></a>';
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true, composed: true });
    shadow.getElementById("in")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(posted).toHaveBeenCalledWith({ source: "langchain-canvas", type: "open_page", href: "services.html#pricing" }, "*");
    posted.mockRestore();
  });

  it("an image-map area is cancelled too", () => {
    mount('<map name="m"><area id="ar" href="https://example.com/" shape="rect" coords="0,0,1,1"></map>', true);
    expect(click(document.getElementById("ar")!).defaultPrevented).toBe(true);
  });

  it("is part of the injected inspector script in both modes", () => {
    const page = "<!doctype html><html><body></body></html>";
    expect(withInspector(page)).toContain(NAV_GUARD_SCRIPT);
    expect(withInspector(page, undefined, { readOnly: true })).toContain(NAV_GUARD_SCRIPT);
  });
});
