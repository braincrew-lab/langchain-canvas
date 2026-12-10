/**
 * Links between the pages of one canvas.
 *
 * A multi-page site lives on the canvas as separate root files (`index.html`,
 * `about.html`, …) whose shared navigation uses relative links. The sandboxed
 * frame never navigates; its guard hands the clicked `href` to the host, and
 * this module decides — host-side, because the frame is untrusted — whether
 * that `href` names another root `.html` page of the same canvas.
 */

/** A link the reader followed from one canvas page to another. */
export interface CanvasPageLink {
  /** The canvas path of the page to open (a root `.html` / `.htm` file). */
  path: string;
  /** The `#fragment` to scroll to once it is on screen, decoded; null for none. */
  fragment: string | null;
  /** The canvas path of the page the link was clicked in. */
  from: string;
  /** Whether the canvas currently holds an artifact at `path`. */
  exists: boolean;
}

const MAX_HREF_LENGTH = 2048;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const PAGE_SUFFIX = /\.html?$/i;

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Resolve an `href` clicked in the root page `fromPath` to another root page.
 * Returns null for anything that is not one: external and protocol URLs,
 * absolute or protocol-relative paths, queries, `..` or any folder, non-page
 * files, and links clicked in a page that is not itself at the canvas root.
 * A bare `#fragment` is left to the frame (it scrolls in place).
 */
export function resolvePageLink(
  fromPath: string,
  href: string,
): { path: string; fragment: string | null } | null {
  if (typeof href !== "string" || typeof fromPath !== "string") return null;
  if (fromPath.includes("/")) return null;
  const raw = href.trim();
  if (!raw || raw.length > MAX_HREF_LENGTH || CONTROL.test(raw)) return null;
  if (SCHEME.test(raw) || raw.startsWith("/") || raw.includes("\\") || raw.includes("?")) return null;

  const hash = raw.indexOf("#");
  const encodedPath = hash < 0 ? raw : raw.slice(0, hash);
  if (!encodedPath) return null;
  const fragment = hash < 0 ? null : safeDecode(raw.slice(hash + 1));
  if (hash >= 0 && fragment === null) return null;

  let path = safeDecode(encodedPath);
  if (path === null || CONTROL.test(path) || path.includes("\\")) return null;
  while (path.startsWith("./")) path = path.slice(2);
  if (!path || path.includes("/") || path === "." || path === "..") return null;
  if (!PAGE_SUFFIX.test(path)) return null;
  return { path, fragment: fragment || null };
}
