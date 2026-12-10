/** Which clicked hrefs name another root page of the canvas. The frame is
 *  untrusted, so everything else must come back null. */
import { describe, expect, it } from "vitest";

import { resolvePageLink } from "./pageLinks";

describe("resolvePageLink", () => {
  it("resolves a sibling root page, with and without a fragment", () => {
    expect(resolvePageLink("index.html", "about.html")).toEqual({ path: "about.html", fragment: null });
    expect(resolvePageLink("index.html", "./services.html#team")).toEqual({ path: "services.html", fragment: "team" });
    expect(resolvePageLink("index.html", "contact.htm#")).toEqual({ path: "contact.htm", fragment: null });
    expect(resolvePageLink("about.html", "index.html")).toEqual({ path: "index.html", fragment: null });
  });

  it("decodes percent-encoded names and fragments", () => {
    expect(resolvePageLink("index.html", "our%20team.html#%ED%8C%80")).toEqual({ path: "our team.html", fragment: "팀" });
  });

  it("leaves a bare #fragment to the frame", () => {
    expect(resolvePageLink("index.html", "#top")).toBeNull();
    expect(resolvePageLink("index.html", "")).toBeNull();
  });

  it("refuses external, protocol and absolute URLs", () => {
    for (const href of [
      "https://example.com/about.html",
      "http://evil.test/a.html",
      "//evil.test/a.html",
      "javascript:alert(1)",
      "data:text/html,<p>x</p>",
      "file:///etc/passwd.html",
      "mailto:a@b.c",
      "/about.html",
      "\\\\evil\\a.html",
    ]) {
      expect(resolvePageLink("index.html", href), href).toBeNull();
    }
  });

  it("refuses path traversal and folders, encoded or not", () => {
    for (const href of [
      "../index.html",
      "../../secret.html",
      "%2e%2e/index.html",
      "..%2Findex.html",
      "pages/about.html",
      "assets/x.html",
      "a%2Fb.html",
      "a%5Cb.html",
      "..",
    ]) {
      expect(resolvePageLink("index.html", href), href).toBeNull();
    }
  });

  it("refuses non-page files, queries, control characters and malformed encodings", () => {
    for (const href of ["report.docx", "data.table.json", "about.html?x=1", "about\u0000.html", "bad%E0%A4%A.html", "a.html#%E0%A4%A"]) {
      expect(resolvePageLink("index.html", href), href).toBeNull();
    }
    expect(resolvePageLink("index.html", "a".repeat(3000) + ".html")).toBeNull();
  });

  it("only links between root pages", () => {
    expect(resolvePageLink("sources/site.html", "about.html")).toBeNull();
  });
});
