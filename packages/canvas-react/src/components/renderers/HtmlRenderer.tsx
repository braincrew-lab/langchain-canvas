/**
 * Renders a `type: "html"` artifact — the base substrate — in a sandboxed
 * iframe, wired for direct-manipulation editing plus a lightweight visual
 * page-builder chrome (device preview, an insert palette, and structural actions
 * on the selected element).
 *
 * The HTML is passed through `withInspector`, which stamps every element with a
 * `data-cid` and reports hover/click/marquee selections via `postMessage`. This
 * component records selections in the store (the SelectionBar / StylePanel pick
 * them up), forwards editing commands back into the iframe, and persists the two
 * kinds of edit the iframe emits: a single-node change (`node_edit`) and a
 * whole-document change after a structural edit (`doc_edit`).
 *
 * Sandbox: `allow-scripts` only — no `allow-same-origin`, so the page runs in a
 * null origin and cannot touch the parent, cookies, or storage (the Claude
 * Artifacts security model). It communicates solely through `postMessage`.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { INSPECTOR_MARK, withInspector } from "../../client/inspector";
import { resolvePageLink } from "../../client/pageLinks";
import type { HtmlData } from "../../protocol/artifacts";
import type { IframeCommand } from "../../store/store";
import { useCanvasStore, useCanvasStoreApi } from "../../hooks/useCanvasStore";
import type { RendererProps } from "../../registry/registry";
import { useChrome, useLabels } from "../chrome";
import { scrollOffsetOf, useScrollMemory } from "../../hooks/scrollMemory";
import { deriveAssetOrigin, withCspPrefix } from "./csp-prefix";

const DEVICES = [
  { id: "desktop", label: "Desktop", width: "100%" },
  { id: "tablet", label: "Tablet", width: "768px" },
  { id: "mobile", label: "Mobile", width: "390px" },
] as const;

const BLOCKS = [
  { tag: "h2", label: "Heading" },
  { tag: "p", label: "Text" },
  { tag: "button", label: "Button" },
  { tag: "img", label: "Image" },
  { tag: "hr", label: "Divider" },
];

// On a fixed-aspect slide, Button/Divider and the web section templates
// (hero / features / CTA) are web-page furniture that read wrong on a deck. Keep
// only slide-native blocks so the toolbar feels like a slide editor, not a page
// builder.
const SLIDE_BLOCK_TAGS = new Set(["h2", "p", "img"]);

// Self-contained, responsive section templates (inline-styled so they render the
// same wherever they're dropped; grids use auto-fit so they reflow on mobile).
const TEMPLATES: Record<string, { label: string; html: string }> = {
  hero: {
    label: "Hero",
    html: `<section style="padding:72px 24px;text-align:center;background:linear-gradient(180deg,#0b1020,#151a2e);color:#e6e8ef">
  <h1 style="font-size:clamp(30px,5vw,52px);margin:0 0 14px;font-weight:800">Ship faster with confidence</h1>
  <p style="font-size:18px;line-height:1.6;color:#9aa4b2;max-width:560px;margin:0 auto 28px">One clear sentence about the value you deliver to customers.</p>
  <a href="#" style="display:inline-block;padding:13px 26px;background:#6366f1;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">Get started free</a>
</section>`,
  },
  features: {
    label: "Features",
    html: `<section style="padding:56px 24px;background:#0b1020;color:#e6e8ef">
  <div style="max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:20px">
    <div style="background:#151a2e;border:1px solid #232a44;border-radius:14px;padding:24px"><h3 style="margin:0 0 8px;font-size:18px">Fast</h3><p style="margin:0;color:#9aa4b2;line-height:1.6">Explain this benefit in a sentence or two.</p></div>
    <div style="background:#151a2e;border:1px solid #232a44;border-radius:14px;padding:24px"><h3 style="margin:0 0 8px;font-size:18px">Reliable</h3><p style="margin:0;color:#9aa4b2;line-height:1.6">Explain this benefit in a sentence or two.</p></div>
    <div style="background:#151a2e;border:1px solid #232a44;border-radius:14px;padding:24px"><h3 style="margin:0 0 8px;font-size:18px">Secure</h3><p style="margin:0;color:#9aa4b2;line-height:1.6">Explain this benefit in a sentence or two.</p></div>
  </div>
</section>`,
  },
  cta: {
    label: "Call to action",
    html: `<section style="margin:24px;padding:48px 24px;text-align:center;background:#6366f1;color:#fff;border-radius:16px">
  <h2 style="margin:0 0 10px;font-size:26px">Ready to get started?</h2>
  <p style="margin:0 0 22px;opacity:.9">Join thousands of teams already building with us.</p>
  <a href="#" style="display:inline-block;padding:12px 24px;background:#fff;color:#4338ca;border-radius:10px;text-decoration:none;font-weight:700">Sign up</a>
</section>`,
  },
  navbar: {
    label: "Nav bar",
    html: `<nav style="display:flex;align-items:center;justify-content:space-between;padding:18px 32px;background:#0b1020;color:#e6e8ef;border-bottom:1px solid #232a44">
  <strong style="font-size:18px;letter-spacing:-.01em">Brand</strong>
  <div style="display:flex;gap:26px;align-items:center;font-size:15px">
    <a href="#" style="color:#c7cddb;text-decoration:none">Product</a>
    <a href="#" style="color:#c7cddb;text-decoration:none">Pricing</a>
    <a href="#" style="color:#c7cddb;text-decoration:none">Docs</a>
    <a href="#" style="padding:9px 18px;background:#6366f1;color:#fff;border-radius:9px;text-decoration:none;font-weight:600">Sign in</a>
  </div>
</nav>`,
  },
  pricing: {
    label: "Pricing",
    html: `<section style="padding:56px 24px;background:#0b1020;color:#e6e8ef">
  <div style="max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px">
    <div style="background:#151a2e;border:1px solid #232a44;border-radius:16px;padding:28px"><h3 style="margin:0 0 6px">Starter</h3><p style="font-size:34px;font-weight:800;margin:0 0 4px">$0<span style="font-size:15px;font-weight:400;color:#9aa4b2">/mo</span></p><ul style="margin:16px 0 0;padding-left:1.1em;color:#9aa4b2;line-height:1.9"><li>1 project</li><li>Community support</li></ul></div>
    <div style="background:#1b2140;border:1px solid #3a44f1;border-radius:16px;padding:28px"><h3 style="margin:0 0 6px">Pro</h3><p style="font-size:34px;font-weight:800;margin:0 0 4px">$29<span style="font-size:15px;font-weight:400;color:#9aa4b2">/mo</span></p><ul style="margin:16px 0 0;padding-left:1.1em;color:#c7cddb;line-height:1.9"><li>Unlimited projects</li><li>Priority support</li></ul></div>
    <div style="background:#151a2e;border:1px solid #232a44;border-radius:16px;padding:28px"><h3 style="margin:0 0 6px">Team</h3><p style="font-size:34px;font-weight:800;margin:0 0 4px">$99<span style="font-size:15px;font-weight:400;color:#9aa4b2">/mo</span></p><ul style="margin:16px 0 0;padding-left:1.1em;color:#9aa4b2;line-height:1.9"><li>SSO &amp; roles</li><li>SLA</li></ul></div>
  </div>
</section>`,
  },
  stats: {
    label: "Stats",
    html: `<section style="padding:56px 24px;background:#0b1020;color:#e6e8ef">
  <div style="max-width:900px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:24px;text-align:center">
    <div><div style="font-size:44px;font-weight:800">12k+</div><div style="color:#9aa4b2">Customers</div></div>
    <div><div style="font-size:44px;font-weight:800">99.9%</div><div style="color:#9aa4b2">Uptime</div></div>
    <div><div style="font-size:44px;font-weight:800">4.9/5</div><div style="color:#9aa4b2">Rating</div></div>
  </div>
</section>`,
  },
  testimonial: {
    label: "Testimonial",
    html: `<section style="padding:64px 24px;background:#151a2e;color:#e6e8ef;text-align:center">
  <p style="max-width:640px;margin:0 auto 20px;font-size:24px;line-height:1.5;font-weight:600">“This is the tool our team didn't know it was missing. Shipped a landing page in an afternoon.”</p>
  <p style="margin:0;color:#9aa4b2">Jordan Lee · Head of Product, Acme</p>
</section>`,
  },
  faq: {
    label: "FAQ",
    html: `<section style="padding:56px 24px;background:#0b1020;color:#e6e8ef">
  <div style="max-width:720px;margin:0 auto">
    <h2 style="margin:0 0 24px;font-size:26px">Frequently asked</h2>
    <div style="border-top:1px solid #232a44;padding:18px 0"><h4 style="margin:0 0 6px">Is there a free plan?</h4><p style="margin:0;color:#9aa4b2">Yes — the Starter plan is free forever.</p></div>
    <div style="border-top:1px solid #232a44;padding:18px 0"><h4 style="margin:0 0 6px">Can I cancel anytime?</h4><p style="margin:0;color:#9aa4b2">Absolutely, no questions asked.</p></div>
  </div>
</section>`,
  },
  gallery: {
    label: "Gallery",
    html: `<section style="padding:40px 24px;background:#0b1020">
  <div style="max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px">
    <img src="https://placehold.co/400x300/1b2140/9aa4b2?text=1" alt="" style="width:100%;border-radius:12px;display:block" />
    <img src="https://placehold.co/400x300/1b2140/9aa4b2?text=2" alt="" style="width:100%;border-radius:12px;display:block" />
    <img src="https://placehold.co/400x300/1b2140/9aa4b2?text=3" alt="" style="width:100%;border-radius:12px;display:block" />
  </div>
</section>`,
  },
  contact: {
    label: "Contact form",
    html: `<section style="padding:56px 24px;background:#151a2e;color:#e6e8ef">
  <form style="max-width:480px;margin:0 auto;display:flex;flex-direction:column;gap:12px">
    <h2 style="margin:0 0 6px;font-size:24px">Get in touch</h2>
    <input placeholder="Your name" style="padding:12px 14px;border-radius:10px;border:1px solid #232a44;background:#0b1020;color:#e6e8ef" />
    <input placeholder="Email" style="padding:12px 14px;border-radius:10px;border:1px solid #232a44;background:#0b1020;color:#e6e8ef" />
    <textarea placeholder="Message" rows="4" style="padding:12px 14px;border-radius:10px;border:1px solid #232a44;background:#0b1020;color:#e6e8ef"></textarea>
    <button style="padding:12px;background:#6366f1;color:#fff;border:0;border-radius:10px;font-weight:700;cursor:pointer">Send</button>
  </form>
</section>`,
  },
  footer: {
    label: "Footer",
    html: `<footer style="padding:40px 32px;background:#080b16;color:#9aa4b2;display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between;border-top:1px solid #232a44">
  <div><strong style="color:#e6e8ef;font-size:16px">Brand</strong><p style="margin:8px 0 0;max-width:260px;font-size:14px">Build faster with confidence.</p></div>
  <div style="display:flex;gap:48px;font-size:14px">
    <div style="display:flex;flex-direction:column;gap:8px"><a href="#" style="color:#9aa4b2;text-decoration:none">Product</a><a href="#" style="color:#9aa4b2;text-decoration:none">Pricing</a></div>
    <div style="display:flex;flex-direction:column;gap:8px"><a href="#" style="color:#9aa4b2;text-decoration:none">About</a><a href="#" style="color:#9aa4b2;text-decoration:none">Contact</a></div>
  </div>
</footer>`,
  },
};

// Full-page starters — a whole document composed from the section templates, so
// a blank web artifact can jump to a real page in one click.
function pageDoc(title: string, sections: string[]): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="margin:0;font-family:'Segoe UI',system-ui,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;background:#0b1020;color:#e6e8ef">${sections.join("\n")}</body></html>`;
}
const STARTERS: Record<string, { label: string; build: () => string }> = {
  landing: { label: "Landing page", build: () => pageDoc("Landing", [TEMPLATES.navbar.html, TEMPLATES.hero.html, TEMPLATES.features.html, TEMPLATES.pricing.html, TEMPLATES.cta.html, TEMPLATES.footer.html]) },
  saas: { label: "SaaS", build: () => pageDoc("SaaS", [TEMPLATES.navbar.html, TEMPLATES.hero.html, TEMPLATES.stats.html, TEMPLATES.features.html, TEMPLATES.testimonial.html, TEMPLATES.faq.html, TEMPLATES.cta.html, TEMPLATES.footer.html]) },
  portfolio: { label: "Portfolio", build: () => pageDoc("Portfolio", [TEMPLATES.navbar.html, TEMPLATES.hero.html, TEMPLATES.gallery.html, TEMPLATES.contact.html, TEMPLATES.footer.html]) },
};

// Slide-native layouts (for fixed-aspect slides). Inline-styled so they read the
// same dropped into any slide; sized in the slide's own coordinate space.
const SLIDE_TEMPLATES: Record<string, { label: string; html: string }> = {
  title: {
    label: "Title",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:0 8%">
  <h1 style="font-size:64px;font-weight:800;letter-spacing:-.02em;margin:0 0 20px;line-height:1.1">Presentation title</h1>
  <p style="font-size:26px;opacity:.7;margin:0">Subtitle or one-line summary</p>
</div>`,
  },
  section: {
    label: "Section",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 9%">
  <div style="width:72px;height:6px;border-radius:3px;background:currentColor;opacity:.85;margin-bottom:28px"></div>
  <h2 style="font-size:52px;font-weight:800;margin:0;line-height:1.1">Section title</h2>
</div>`,
  },
  bullets: {
    label: "Bullets",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 9%">
  <h2 style="font-size:40px;font-weight:750;margin:0 0 28px">Heading</h2>
  <ul style="font-size:26px;line-height:1.9;margin:0;padding-left:1.1em">
    <li>First key point</li><li>Second key point</li><li>Third key point</li>
  </ul>
</div>`,
  },
  "two-column": {
    label: "Two column",
    html: `<div style="height:100%;display:grid;grid-template-columns:1fr 1fr;gap:56px;align-content:center;padding:0 9%">
  <div><h3 style="font-size:28px;font-weight:700;margin:0 0 14px">Left heading</h3><p style="font-size:22px;line-height:1.6;margin:0;opacity:.85">Supporting copy for the left column.</p></div>
  <div><h3 style="font-size:28px;font-weight:700;margin:0 0 14px">Right heading</h3><p style="font-size:22px;line-height:1.6;margin:0;opacity:.85">Supporting copy for the right column.</p></div>
</div>`,
  },
  "image-text": {
    label: "Image + text",
    html: `<div style="height:100%;display:grid;grid-template-columns:1fr 1fr;gap:56px;align-items:center;padding:0 9%">
  <img src="https://placehold.co/720x480/eef/335?text=Image" alt="image" style="width:100%;border-radius:16px;display:block" />
  <div><h2 style="font-size:36px;font-weight:750;margin:0 0 16px">Heading</h2><p style="font-size:24px;line-height:1.65;margin:0;opacity:.85">Explain the visual in a sentence or two.</p></div>
</div>`,
  },
  quote: {
    label: "Quote",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 12%">
  <p style="font-size:44px;font-weight:700;line-height:1.3;margin:0 0 24px">“A short, memorable quote that anchors the point.”</p>
  <p style="font-size:22px;opacity:.65;margin:0">— Attribution</p>
</div>`,
  },
  agenda: {
    label: "Agenda",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 9%">
  <h2 style="font-size:40px;font-weight:750;margin:0 0 28px">Agenda</h2>
  <ol style="font-size:25px;line-height:2;margin:0;padding-left:1.2em">
    <li>Background &amp; goals</li><li>Approach</li><li>Results</li><li>Next steps</li>
  </ol>
</div>`,
  },
  stat: {
    label: "Big stat",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:0 8%">
  <div style="font-size:140px;font-weight:800;letter-spacing:-.03em;line-height:1">12×</div>
  <p style="font-size:28px;opacity:.7;margin:16px 0 0">faster than the previous approach</p>
</div>`,
  },
  comparison: {
    label: "Comparison",
    html: `<div style="height:100%;display:grid;grid-template-columns:1fr 1fr;gap:40px;align-content:center;padding:0 9%">
  <div style="border:2px solid currentColor;opacity:.9;border-radius:16px;padding:28px"><h3 style="font-size:26px;margin:0 0 14px">Before</h3><ul style="font-size:21px;line-height:1.8;margin:0;padding-left:1.1em"><li>Point one</li><li>Point two</li></ul></div>
  <div style="border-radius:16px;padding:28px;background:currentColor"><div style="color:#fff;mix-blend-mode:difference"><h3 style="font-size:26px;margin:0 0 14px">After</h3><ul style="font-size:21px;line-height:1.8;margin:0;padding-left:1.1em"><li>Point one</li><li>Point two</li></ul></div></div>
</div>`,
  },
  closing: {
    label: "Closing",
    html: `<div style="height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:0 8%">
  <h1 style="font-size:56px;font-weight:800;margin:0 0 16px">Thank you</h1>
  <p style="font-size:24px;opacity:.7;margin:0">Questions? · contact@example.com</p>
</div>`,
  },
};

// One-click slide themes — background + text color applied to the slide root.
const SLIDE_THEMES: Record<string, { label: string; style: Record<string, string> }> = {
  light: { label: "Light", style: { background: "#ffffff", color: "#141821" } },
  paper: { label: "Paper", style: { background: "#f7f5ef", color: "#2b2a26" } },
  ink: { label: "Ink", style: { background: "#14161d", color: "#f0f1f5" } },
  navy: { label: "Navy", style: { background: "#0d1b3e", color: "#eef2ff" } },
  forest: { label: "Forest", style: { background: "#0f2a22", color: "#e6f2ec" } },
  sunset: { label: "Sunset", style: { background: "#2a1533", color: "#ffe8d6" } },
  brand: { label: "Brand", style: { background: "#ffffff", color: "#b01722" } },
};

// Drop-in shapes (self-contained inline SVG/div, sized in slide space).
const SLIDE_SHAPES: Record<string, { label: string; html: string }> = {
  rect: { label: "Rectangle", html: `<div style="width:280px;height:160px;background:currentColor;opacity:.9;border-radius:10px;margin:24px"></div>` },
  circle: { label: "Circle", html: `<div style="width:200px;height:200px;background:currentColor;opacity:.9;border-radius:50%;margin:24px"></div>` },
  line: { label: "Line", html: `<div style="width:360px;height:4px;background:currentColor;opacity:.85;margin:24px"></div>` },
  arrow: { label: "Arrow", html: `<svg width="240" height="60" viewBox="0 0 240 60" style="margin:24px;color:currentColor"><path d="M0 30 H210 M188 12 L212 30 L188 48" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>` },
  badge: { label: "Pill", html: `<span style="display:inline-block;padding:10px 22px;border-radius:999px;background:currentColor;color:#fff;mix-blend-mode:normal;font-weight:700;margin:24px">Label</span>` },
};

// Slide-wide font families (self-contained web-safe stacks — no CDN).
const SLIDE_FONTS: Record<string, { label: string; stack: string }> = {
  sans: { label: "Sans", stack: "'Segoe UI', system-ui, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif" },
  serif: { label: "Serif", stack: "Georgia, 'Times New Roman', 'Apple SD Gothic Neo', serif" },
  mono: { label: "Mono", stack: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
  rounded: { label: "Rounded", stack: "'Trebuchet MS', 'Segoe UI', 'Apple SD Gothic Neo', sans-serif" },
  condensed: { label: "Condensed", stack: "'Arial Narrow', 'Helvetica Neue', 'Apple SD Gothic Neo', sans-serif" },
};

/** Quick, dependency-free accessibility scan of a page's HTML. Returns a list of
 *  human-readable issues (empty = clean). Parsed in the host, not the iframe. */
function checkA11y(html: string): string[] {
  if (typeof DOMParser === "undefined") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const issues: string[] = [];
  const count = (sel: string, keep: (el: Element) => boolean) =>
    Array.from(doc.querySelectorAll(sel)).filter(keep).length;

  const imgs = count("img", (el) => !el.getAttribute("alt"));
  if (imgs) issues.push(`${imgs} image${imgs > 1 ? "s" : ""} missing alt text`);
  const links = count("a", (el) => !el.textContent?.trim() && !el.getAttribute("aria-label"));
  if (links) issues.push(`${links} link${links > 1 ? "s" : ""} with no text or aria-label`);
  const btns = count("button", (el) => !el.textContent?.trim() && !el.getAttribute("aria-label"));
  if (btns) issues.push(`${btns} button${btns > 1 ? "s" : ""} with no accessible label`);
  const fields = count("input, textarea, select", (el) => {
    const id = el.getAttribute("id");
    const labelled = id && doc.querySelector(`label[for="${CSS.escape(id)}"]`);
    return !labelled && !el.getAttribute("aria-label") && !el.getAttribute("placeholder");
  });
  if (fields) issues.push(`${fields} form field${fields > 1 ? "s" : ""} with no label`);
  if (!doc.documentElement.getAttribute("lang")) issues.push("Missing a <html lang> attribute");
  if (!doc.querySelector("h1")) issues.push("No <h1> — every page needs one top-level heading");
  return issues;
}

const SLIDE_W = 1280;

// Force a web artifact's document to scroll even when its own CSS says
// `body{overflow:hidden}` (common in slide-derived templates). Injected only for
// non-slide artifacts, as the very last <style> so `!important` wins the cascade.
const SCROLL_FIX =
  "<style>html,body{overflow:auto!important;height:auto!important;min-height:100%!important}</style>";
function withScrollableBody(html: string): string {
  const i = html.lastIndexOf("</body>");
  return i === -1 ? html + SCROLL_FIX : html.slice(0, i) + SCROLL_FIX + html.slice(i);
}

/** Fit a fixed-aspect slide's design width into the available column, returning
 *  the scale factor and the design height for a given `ratio` (e.g. "16:9"). */
function useSlideFit(ratio: string | undefined, boxRef: React.RefObject<HTMLDivElement | null>) {
  const [scale, setScale] = useState(1);
  const [rw, rh] = (ratio ?? "16:9").split(/[:x/]/).map(Number);
  const height = rw && rh ? Math.round((SLIDE_W * rh) / rw) : 720;
  useEffect(() => {
    if (!ratio) return;
    const el = boxRef.current;
    if (!el) return;
    // Guard against an unmeasurable box: while the Design stage is unmounted (Code
    // view) the ResizeObserver can fire at clientWidth 0, which would yield a
    // negative scale and shrink the iframe to nothing — the returning Design view
    // then renders blank. Keep the last good scale until the box is laid out again.
    const fit = () => {
      const w = el.clientWidth;
      if (w <= 40) return;
      setScale(Math.min(1, (w - 40) / SLIDE_W));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratio, height]);
  return { scale, width: SLIDE_W, height };
}

/**
 * Lay a loaded frame out again. Chrome can leave a freshly mounted sandboxed
 * srcdoc frame blank until its box changes (measured on a live canvas: 4 of 4
 * blank, 4 of 4 painted with this); a display toggle makes it paint without a
 * reload. A redraw inside the page cannot reach this, the frame itself is unpainted.
 */
function repaintFrame(frame: HTMLIFrameElement): void {
  const display = frame.style.display;
  frame.style.display = "none";
  void frame.offsetHeight;
  frame.style.display = display;
}

/** Where an asset URL points: the URL with its query values blanked. */
function assetBaseTargetOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const query = url.indexOf("?");
  return query < 0 ? url : url.slice(0, query) + url.slice(query).replace(/=[^&#]*/g, "=");
}

export function HtmlRenderer({
  artifact,
  assetOrigins = [],
}: RendererProps<HtmlData> & { assetOrigins?: string[] }) {
  const labels = useLabels();
  const chrome = useChrome();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const imgFileRef = useRef<HTMLInputElement>(null);
  const bgFileRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const api = useCanvasStoreApi();
  const setSelections = useCanvasStore((s) => s.setSelections);
  const applyEvent = useCanvasStore((s) => s.applyUserEvent);
  const sendIframeCommand = useCanvasStore((s) => s.sendIframeCommand);
  const selections = useCanvasStore((s) => s.selections);
  const iframeCommand = useCanvasStore((s) => s.iframeCommand);
  const assetBaseUrl = useCanvasStore((s) => s.assetBaseUrl);
  const readOnly = useCanvasStore((s) => s.readOnly);
  const [device, setDevice] = useState<(typeof DEVICES)[number]["id"]>("desktop");
  const [mode, setMode] = useState<"design" | "code">("design");
  const [a11y, setA11y] = useState<string[] | null>(null);
  const [missingPage, setMissingPage] = useState<string | null>(null);
  const [loadedSrcDoc, setLoadedSrcDoc] = useState<string | null>(null);
  // The frame stays transparent until its first load (no white flash of an
  // empty page); a fallback reveals it should a load event never arrive.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (painted) return;
    const timer = setTimeout(() => setPainted(true), 1500);
    return () => clearTimeout(timer);
  }, [painted]);
  const scrollMemory = useScrollMemory();
  const restoredFor = useRef<string | null>(null);
  const pageFragment = useCanvasStore((s) => s.pageFragment);
  // The renderer can be reused across html tabs: a note about another page's
  // link does not follow the reader to this one.
  const [noticeFor, setNoticeFor] = useState(artifact.id);
  if (noticeFor !== artifact.id) {
    setNoticeFor(artifact.id);
    setMissingPage(null);
  }

  // A single-node edit made *inside* the iframe is already reflected there, so we
  // keep the same srcDoc (no reload/flicker). Only tree-changing edits (structural
  // / code view / agent updates) rebuild it so cids get re-stamped.
  //
  // This self-edit short-circuit is only valid while the *same* iframe stays
  // mounted. In "code" view the iframe is unmounted (replaced by a textarea), so
  // returning to "design" mounts a fresh iframe that must reload from the current
  // html — otherwise it would load a stale (or empty) cached srcDoc and render
  // blank. Keying srcDoc on `mode` rebuilds it whenever we come back to design.
  const lastSelfHtml = useRef<string | null>(null);
  const srcDocRef = useRef<string>("");
  // A fixed-aspect slide keeps its own `overflow:hidden` (it's a 1280×720 page);
  // a fluid web page must scroll, but agent templates often ship `body{overflow:
  // hidden}`, which traps a tall page inside the iframe with no scrollbar. For the
  // web case, force the document scrollable so it scrolls inside the panel.
  const isFixedSlide = Boolean(artifact.meta?.ratio);
  // `<Canvas>` has no prop path to forward `assetOrigins` down to this renderer
  // (`RendererProps` is just `{ artifact }`), so the live canvas' own asset
  // origin — served from `assetBaseUrl` — must be derived here rather than
  // relied upon to arrive as a prop. Any explicit `assetOrigins` a host does
  // pass are additive.
  const derivedAssetOrigin = deriveAssetOrigin(assetBaseUrl);
  const effectiveAssetOrigins = derivedAssetOrigin
    ? Array.from(new Set([derivedAssetOrigin, ...assetOrigins]))
    : assetOrigins;
  // Compared by value: the array is rebuilt every render (and `assetOrigins` defaults to a fresh []).
  const assetOriginsKey = effectiveAssetOrigins.join(" ");
  // Hosts renew the credential in the asset URL's query while the page is open.
  // Rebuilding srcDoc for a new credential would reload the page and drop what
  // the reader did in it, so srcDoc follows where the URL points, and the new
  // URL itself is posted to the page (below).
  const assetBaseTarget = assetBaseTargetOf(assetBaseUrl);
  const srcDoc = useMemo(() => {
    if (mode === "design" && artifact.data.html === lastSelfHtml.current) return srcDocRef.current;
    const base = withInspector(artifact.data.html, assetBaseUrl ?? undefined, { readOnly });
    const scrollable = isFixedSlide ? base : withScrollableBody(base);
    // Last step: a meta CSP goes in front of every model byte so the sandbox
    // is enforced inside the document itself. A route-scoped CSP header does
    // not help here — a soft SPA navigation into an existing page never
    // re-fetches the document response, so it never re-applies.
    srcDocRef.current = withCspPrefix(scrollable, effectiveAssetOrigins);
    lastSelfHtml.current = null; // rebuilt from source — no longer a live self-edit
    return srcDocRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifact.data.html, mode, isFixedSlide, assetBaseTarget, readOnly, assetOriginsKey]);
  const selected = selections.filter((s) => s.artifactId === artifact.id);
  const single = selected.length === 1 ? selected[0] : null;

  // Page outline — headings parsed from the source, for jump-to navigation.
  const outline = useMemo(() => {
    if (typeof DOMParser === "undefined") return [] as { level: number; text: string }[];
    const doc = new DOMParser().parseFromString(artifact.data.html, "text/html");
    return Array.from(doc.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((h) => ({
      level: Number(h.tagName[1]),
      text: (h.textContent ?? "").trim().slice(0, 48) || "(untitled)",
    }));
  }, [artifact.data.html]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data;
      if (data?.source !== INSPECTOR_MARK) return;
      if (data.type === "viewer_scroll") {
        const offset = scrollOffsetOf(data.y);
        if (offset !== null) scrollMemory?.set(`frame:${artifact.id}`, offset);
        return;
      }
      // Keys a read-only page hands back are replayed on the frame element so
      // they bubble through the host like a key pressed on the panel itself.
      if (data.type === "viewer_key" && api.getState().readOnly) {
        if (data.key !== "\\") return;
        iframeRef.current?.dispatchEvent(new KeyboardEvent("keydown", {
          key: "\\", code: "Backslash", bubbles: true, cancelable: true,
          metaKey: data.metaKey === true, ctrlKey: data.ctrlKey === true, shiftKey: data.shiftKey === true,
        }));
        return;
      }
      if (data.type === "viewer_escape" && api.getState().readOnly) {
        iframeRef.current?.dispatchEvent(new KeyboardEvent("keydown", {
          key: "Escape", code: "Escape", bubbles: true, cancelable: true,
        }));
        return;
      }
      if (data.type === "open_page" && api.getState().readOnly) {
        followPageLink(data.href);
        return;
      }
      // The iframe is untrusted even when its editing inspector is disabled.
      if (api.getState().readOnly) return;

      if (data.type === "select") {
        setSelections([
          { artifactId: artifact.id, cid: data.cid, selector: data.selector, tag: data.tag, text: data.text, outerHtml: data.outerHtml, styles: data.styles, isGroup: data.isGroup },
        ]);
      } else if (data.type === "multi_select") {
        setSelections(
          (data.items ?? []).map((it: any) => ({
            artifactId: artifact.id,
            cid: it.cid,
            selector: it.selector,
            tag: it.tag,
            text: it.text,
            outerHtml: it.outerHtml,
          })),
        );
      } else if (data.type === "node_edit") {
        // A single-node edit (text / style / move / resize) — patch that node. The
        // iframe already shows it, so mark the result self-applied to skip a reload.
        applyEvent({ type: "canvas.node_patch", id: artifact.id, cid: data.cid, html: data.html });
        lastSelfHtml.current = (api.getState().canvas.artifacts[artifact.id]?.data as HtmlData | undefined)?.html ?? null;
      } else if (data.type === "doc_edit") {
        // A structural edit — replace the whole document. A reorder (`self`) is
        // already reflected in the iframe with every cid intact, so mark it
        // self-applied to skip the reload (no flicker) and keep the selection;
        // other structural edits mint new nodes and reload to re-tag cids.
        applyEvent({ type: "canvas.patch", id: artifact.id, patch: { html: data.html } });
        if (data.self) {
          lastSelfHtml.current = (api.getState().canvas.artifacts[artifact.id]?.data as HtmlData | undefined)?.html ?? null;
        } else {
          setSelections([]);
        }
      }
    }
    // A link to another root page of this canvas: the frame asked, the host
    // validates (the frame is untrusted) and opens that page's tab.
    function followPageLink(href: unknown) {
      if (typeof href !== "string") return;
      const link = resolvePageLink(artifact.id, href);
      if (!link) return;
      const state = api.getState();
      if (link.path === artifact.id) {
        iframeRef.current?.contentWindow?.postMessage(
          { source: INSPECTOR_MARK, type: "scroll_fragment", id: link.fragment ?? "", smooth: true },
          "*",
        );
        return;
      }
      const exists = state.canvas.artifacts[link.path]?.type === "html";
      if (state.onOpenPage?.({ ...link, from: artifact.id, exists }) === true) return;
      if (exists) state.openPage(link.path, link.fragment);
      else setMissingPage(link.path);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [artifact.id, setSelections, applyEvent, api, scrollMemory]);

  // Coming back to a page: once its frame has loaded, return to where the
  // reader was (a pending link fragment wins; it is handled just below).
  useEffect(() => {
    if (mode !== "design" || loadedSrcDoc !== srcDoc || restoredFor.current === artifact.id) return;
    restoredFor.current = artifact.id;
    const pending = api.getState().pageFragment;
    if (pending && pending.artifactId === artifact.id) return;
    const offset = scrollMemory?.get(`frame:${artifact.id}`);
    if (!offset) return;
    iframeRef.current?.contentWindow?.postMessage({ source: INSPECTOR_MARK, type: "restore_scroll", y: offset }, "*");
  }, [artifact.id, mode, loadedSrcDoc, srcDoc, api, scrollMemory]);

  // A followed link's fragment scrolls once this page's frame has loaded.
  useEffect(() => {
    if (!pageFragment || pageFragment.artifactId !== artifact.id) return;
    if (mode !== "design" || loadedSrcDoc !== srcDoc) return;
    iframeRef.current?.contentWindow?.postMessage(
      { source: INSPECTOR_MARK, type: "scroll_fragment", id: pageFragment.fragment },
      "*",
    );
    api.getState().clearPageFragment(pageFragment.seq);
  }, [pageFragment, artifact.id, mode, loadedSrcDoc, srcDoc, api]);

  // The "page not found" note goes away by itself.
  useEffect(() => {
    if (!missingPage) return;
    const timer = setTimeout(() => setMissingPage(null), 4000);
    return () => clearTimeout(timer);
  }, [missingPage]);

  // Clear the in-iframe highlight when nothing here is selected anymore.
  useEffect(() => {
    if (!selected.length) {
      iframeRef.current?.contentWindow?.postMessage({ source: INSPECTOR_MARK, type: "clear" }, "*");
    }
  }, [selected.length]);

  // Hand a renewed asset URL to the loaded page instead of reloading it.
  useEffect(() => {
    if (!assetBaseUrl) return;
    iframeRef.current?.contentWindow?.postMessage(
      { source: INSPECTOR_MARK, type: "asset_base", value: assetBaseUrl },
      "*",
    );
  }, [assetBaseUrl]);

  // Forward editing commands (style / structure) to this artifact's iframe.
  useEffect(() => {
    if (!iframeCommand || iframeCommand.artifactId !== artifact.id) return;
    iframeRef.current?.contentWindow?.postMessage({ source: INSPECTOR_MARK, ...iframeCommand }, "*");
  }, [iframeCommand, artifact.id]);

  const command = (type: IframeCommand["type"], extra: Partial<IframeCommand> = {}) =>
    sendIframeCommand({ artifactId: artifact.id, type, cid: single?.cid, ...extra });

  const commitCode = (html: string) => {
    if (html !== artifact.data.html) applyEvent({ type: "canvas.patch", id: artifact.id, patch: { html } });
  };

  const onImgFile = (file: File | undefined) => {
    if (!file || !single) return;
    const reader = new FileReader();
    reader.onload = () => sendIframeCommand({ artifactId: artifact.id, type: "set_src", cid: single.cid, value: String(reader.result) });
    reader.readAsDataURL(file); // embed as a data URI so the page stays self-contained
  };

  // Set the slide's background image (embedded as a data URI, cover-fit).
  const onSlideBg = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () =>
      sendIframeCommand({
        artifactId: artifact.id,
        type: "set_slide_style",
        style: { backgroundImage: `url("${String(reader.result)}")`, backgroundSize: "cover", backgroundPosition: "center" },
      });
    reader.readAsDataURL(file);
  };

  // Slide-wide edits (font, background) target the .slide-container root.
  const setSlideStyle = (style: Record<string, string>) =>
    sendIframeCommand({ artifactId: artifact.id, type: "set_slide_style", style });

  // A fixed-aspect slide (the agent set `meta.ratio`, e.g. "16:9") lays out at a
  // fixed design width (1280×ratio) and is scaled to fit its column. It stays
  // fully editable — a transform-scaled iframe still maps clicks to its own
  // coordinates — so element select / drag / style / chat editing all work; only
  // the fluid device-width switch (meaningless for a fixed slide) is hidden.
  const ratio = artifact.meta?.ratio as string | undefined;
  const slide = useSlideFit(ratio, stageRef);
  // A host may leave the switch out; the page then always takes the full width.
  const showWidthSwitch = !ratio && chrome.htmlPreviewWidth;

  const deviceSeg = (
    <div className="cv-html-seg" role="group" aria-label={labels.previewWidth}>
      {DEVICES.map((d) => (
        <button key={d.id} className={device === d.id ? "is-on" : ""} onClick={() => setDevice(d.id)}>
          {d.id === "desktop" ? labels.viewportDesktop : d.id === "tablet" ? labels.viewportTablet : labels.viewportMobile}
        </button>
      ))}
    </div>
  );

  return (
    <div className="cv-html-wrap">
      <input ref={imgFileRef} type="file" accept="image/*" hidden onChange={(e) => { onImgFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={bgFileRef} type="file" accept="image/*" hidden onChange={(e) => { onSlideBg(e.target.files?.[0]); e.target.value = ""; }} />
      {/* Looking only, the width switch is the whole toolbar: without it there is no bar. */}
      {(!readOnly || showWidthSwitch) && (
      <div className="cv-html-bar cv-chrome">
        {readOnly ? (
          deviceSeg
        ) : (
          <>
        {mode === "design" && (
          <>
            {showWidthSwitch && (
              <>
                {deviceSeg}
                <span className="cv-html-bar__sep" />
              </>
            )}
            <span className="cv-html-bar__label">{labels.addLabel}</span>
            {(ratio ? BLOCKS.filter((b) => SLIDE_BLOCK_TAGS.has(b.tag)) : BLOCKS).map((b) => (
              <button key={b.tag} className="cv-html-add" onClick={() => command("insert", { block: b.tag })}>
                {b.label}
              </button>
            ))}
            {/* Web section templates + full-page starters — only for fluid web pages. */}
            {!ratio && (
              <>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.pagePickTitle}
                  onChange={(e) => {
                    const s = STARTERS[e.target.value];
                    if (s) applyEvent({ type: "canvas.patch", id: artifact.id, patch: { html: s.build() } });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.pagePick}</option>
                  {Object.entries(STARTERS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.sectionPickTitle}
                  onChange={(e) => {
                    const t = TEMPLATES[e.target.value];
                    if (t) sendIframeCommand({ artifactId: artifact.id, type: "insert_html", cid: single?.cid, html: t.html });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.sectionPick}</option>
                  {Object.entries(TEMPLATES).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                {outline.length > 0 && (
                  <select
                    className="cv-html-tpl"
                    value=""
                    title={labels.outlinePickTitle}
                    onChange={(e) => {
                      const idx = Number(e.target.value);
                      if (!Number.isNaN(idx)) sendIframeCommand({ artifactId: artifact.id, type: "scroll_to", index: idx });
                      e.currentTarget.value = "";
                    }}
                  >
                    <option value="">{labels.outlinePick}</option>
                    {outline.map((h, i) => (
                      <option key={i} value={i}>{" ".repeat((h.level - 1) * 2) + h.text}</option>
                    ))}
                  </select>
                )}
                <button className="cv-html-add" title={labels.a11yCheckTitle} onClick={() => setA11y(checkA11y(artifact.data.html))}>{labels.a11yCheck}</button>
              </>
            )}
            {/* Slide-native layouts + one-click themes — only for fixed-aspect slides. */}
            {ratio && (
              <>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.slideLayoutPickTitle}
                  onChange={(e) => {
                    const t = SLIDE_TEMPLATES[e.target.value];
                    if (t) sendIframeCommand({ artifactId: artifact.id, type: "insert_html", cid: single?.cid, html: t.html });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.layoutPick}</option>
                  {Object.entries(SLIDE_TEMPLATES).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.slideThemePickTitle}
                  onChange={(e) => {
                    const t = SLIDE_THEMES[e.target.value];
                    if (t) sendIframeCommand({ artifactId: artifact.id, type: "set_slide_style", style: t.style });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.themePick}</option>
                  {Object.entries(SLIDE_THEMES).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.shapePickTitle}
                  onChange={(e) => {
                    const t = SLIDE_SHAPES[e.target.value];
                    if (t) sendIframeCommand({ artifactId: artifact.id, type: "insert_html", cid: single?.cid, html: t.html });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.shapePick}</option>
                  {Object.entries(SLIDE_SHAPES).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <select
                  className="cv-html-tpl"
                  value=""
                  title={labels.fontPickTitle}
                  onChange={(e) => {
                    const f = SLIDE_FONTS[e.target.value];
                    if (f) setSlideStyle({ fontFamily: f.stack });
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{labels.fontPick}</option>
                  {Object.entries(SLIDE_FONTS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <button className="cv-html-add" title={labels.slideBackgroundImage} onClick={() => bgFileRef.current?.click()}>{labels.backgroundImage}</button>
              </>
            )}

            {selected.length >= 1 && (
              <>
                <span className="cv-html-bar__sep" />
                <span className="cv-html-bar__label">{labels.selectionLabel}</span>
                {single?.isGroup ? (
                  <button className="cv-html-actbtn" onClick={() => command("ungroup")}>{labels.ungroup}</button>
                ) : (
                  <button
                    className="cv-html-actbtn"
                    disabled={selected.length < 2}
                    title={selected.length < 2 ? labels.groupNeedsTwo : labels.groupHint}
                    onClick={() => sendIframeCommand({ artifactId: artifact.id, type: "group", cids: selected.map((s) => s.cid) })}
                  >
                    {labels.group}
                  </button>
                )}
                {single?.tag === "img" && (
                  <>
                    <button className="cv-html-add" onClick={() => imgFileRef.current?.click()}>🖼 Upload</button>
                    <button
                      className="cv-html-add"
                      onClick={() => {
                        const url = window.prompt("Image URL");
                        if (url && single) sendIframeCommand({ artifactId: artifact.id, type: "set_src", cid: single.cid, value: url });
                      }}
                    >
                      🔗 URL
                    </button>
                  </>
                )}
                {single && single.tag !== "img" && (
                  <>
                    <button className="cv-html-act" title="Align left" onClick={() => command("style_persist", { prop: "textAlign", value: "left" })}>⬅</button>
                    <button className="cv-html-act" title="Align center" onClick={() => command("style_persist", { prop: "textAlign", value: "center" })}>⬌</button>
                    <button className="cv-html-act" title="Align right" onClick={() => command("style_persist", { prop: "textAlign", value: "right" })}>➡</button>
                    <button className="cv-html-act" title="Bold" onClick={() => command("style_persist", { prop: "fontWeight", value: "800" })}>B</button>
                  </>
                )}
                {single && (
                  <>
                    <button className="cv-html-act" title="Duplicate" onClick={() => command("duplicate")}>⧉</button>
                    <button className="cv-html-act" title="Move up" onClick={() => command("move_up")}>↑</button>
                    <button className="cv-html-act" title="Move down" onClick={() => command("move_down")}>↓</button>
                    <button className="cv-html-act cv-html-act--del" title="Delete" onClick={() => command("delete")}>🗑</button>
                  </>
                )}
              </>
            )}
          </>
        )}

        <span className="cv-html-bar__spacer" />
        <div className="cv-html-seg" role="group" aria-label="View mode">
          <button className={mode === "design" ? "is-on" : ""} onClick={() => setMode("design")}>{labels.modeDesign}</button>
          <button className={mode === "code" ? "is-on" : ""} onClick={() => setMode("code")}>{labels.modeCode}</button>
        </div>
          </>
        )}
      </div>
      )}

      {missingPage !== null && (
        <div className="cv-html-notice" role="status">{labels.pageLinkMissing(missingPage)}</div>
      )}

      {a11y !== null && (
        <div className="cv-a11y" role="status">
          <button className="cv-a11y__close" onClick={() => setA11y(null)} aria-label={labels.dismiss}>×</button>
          {a11y.length === 0 ? (
            <span className="cv-a11y__ok">{labels.a11yOk}</span>
          ) : (
            <>
              <b>{labels.a11yIssues(a11y.length)}</b>
              <ul>{a11y.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </>
          )}
        </div>
      )}

      {mode === "design" ? (
        <div
          className={`cv-html-stage${ratio ? " cv-html-stage--slide" : ""}${showWidthSwitch && device !== "desktop" ? " cv-html-stage--device" : ""}`}
          ref={stageRef}
        >
          {ratio ? (
            // Scaled slide: the iframe lays out at its full design size, then a
            // transform shrinks it to fit; a sized wrapper reserves the scaled box
            // so the stage scrolls correctly. Clicks still hit the right elements.
            <div style={{ width: slide.width * slide.scale, height: slide.height * slide.scale, flex: "0 0 auto" }}>
              <iframe
                ref={iframeRef}
                className={`cv-html${painted ? "" : " is-loading"}`}
                title={artifact.title}
                srcDoc={srcDoc}
                sandbox="allow-scripts"
                onLoad={(event) => { repaintFrame(event.currentTarget); setLoadedSrcDoc(srcDoc); setPainted(true); }}
                style={{ width: slide.width, height: slide.height, transform: `scale(${slide.scale})`, transformOrigin: "top left" }}
              />
            </div>
          ) : (
            <iframe
              ref={iframeRef}
              className={`cv-html${painted ? "" : " is-loading"}`}
              title={artifact.title}
              srcDoc={srcDoc}
              sandbox="allow-scripts"
              onLoad={(event) => { repaintFrame(event.currentTarget); setLoadedSrcDoc(srcDoc); setPainted(true); }}
              style={{ width: showWidthSwitch ? DEVICES.find((d) => d.id === device)!.width : "100%" }}
            />
          )}
        </div>
      ) : (
        <textarea
          key={artifact.data.html}
          className="cv-html-code"
          defaultValue={artifact.data.html}
          spellCheck={false}
          onBlur={(e) => commitCode(e.target.value)}
          aria-label={labels.htmlSource}
        />
      )}
    </div>
  );
}
