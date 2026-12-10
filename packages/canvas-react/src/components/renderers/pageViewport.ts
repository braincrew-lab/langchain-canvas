/**
 * The viewport of a web page shown in the canvas frame.
 *
 * Agent pages often ship `body{overflow:hidden}` (slide-derived templates),
 * which traps a tall page with no scrollbar. The fix forces the document to
 * scroll, and it does so on the viewport (`html`), not on `body`: when `body`
 * itself becomes the scroll container, content wider than the frame (a
 * `width:100%` block with a margin, a fixed-width table) is clipped at the
 * frame's right edge and its horizontal scrollbar sits at the very end of the
 * document, out of sight. With `body` left `visible`, wide content scrolls
 * the frame sideways like a browser tab. Injected only for non-slide
 * artifacts, as the very last `<style>` so `!important` wins the cascade.
 */
export const SCROLL_FIX =
  "<style>html{overflow:auto!important;height:auto!important;min-height:100%!important}" +
  "body{overflow:visible!important;height:auto!important;min-height:100%!important}</style>";

export function withScrollableBody(html: string): string {
  const i = html.lastIndexOf("</body>");
  return i === -1 ? html + SCROLL_FIX : html.slice(0, i) + SCROLL_FIX + html.slice(i);
}
