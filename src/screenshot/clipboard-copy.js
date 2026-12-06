// Copy a capture to the clipboard from the service worker.
// Chrome only lets a *focused* document write images to the clipboard, so the image is rendered here
// (with the capture's edits/redactions applied) and written from a script in the captured page.
// Callers fall back to the editor page (which copies on open) when that is not possible.
import { getBlob, getProject } from '../storage/db.js';
import { SegmentSource, renderRegion, outputSize, buildBlurPatches } from '../image-processing/renderer.js';

export const MAX_COPY_PIXELS = 100_000_000; // larger images are impractical on the clipboard
const MAX_COPY_DIM = 32767;
const MAX_INLINE_BYTES = 48 * 1024 * 1024;

export class CopyError extends Error {}

/** Render the capture (with edits) to one PNG blob. */
export async function renderItemPng(item, doc = undefined) {
  if (doc === undefined) doc = await getProject(item.id);
  const { width, height } = outputSize(doc, item.width, item.height);
  if (width > MAX_COPY_DIM || height > MAX_COPY_DIM || width * height > MAX_COPY_PIXELS) {
    throw new CopyError(`The image (${width} × ${height} px) is too large for the clipboard. Use Download instead.`);
  }
  const hasEdits = doc && (doc.crop || doc.rotation || doc.annotations?.length);
  if (!hasEdits && item.segments.length === 1) return getBlob(item.segments[0].key);
  const segments = [];
  for (const s of item.segments) segments.push({ blob: await getBlob(s.key), y: s.y, height: s.height });
  const src = new SegmentSource(segments, item.width);
  const patches = await buildBlurPatches(src, doc);
  const c = new OffscreenCanvas(width, height);
  await renderRegion(c.getContext('2d'), src, doc, { x: 0, y: 0, w: width, h: height }, { patches });
  src.close();
  return c.convertToBlob({ type: 'image/png' });
}

async function toDataUrl(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

/** Try to write the PNG to the clipboard from the (focused) tab. Returns {ok, error}. */
export async function copyViaTab(tabId, blob, { toast = '✓ Copied to clipboard' } = {}) {
  if (blob.size > MAX_INLINE_BYTES) return { ok: false, error: 'too large to transfer' };
  const dataUrl = await toDataUrl(blob);
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: async (url, toastText) => {
        try {
          const b = await (await fetch(url)).blob();
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
          if (!toastText) return { ok: true };
          // brief confirmation toast (removed after 1.6 s; never part of a capture)
          const t = document.createElement('div');
          t.textContent = toastText;
          t.style.cssText = 'all:initial;position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;font:600 13px system-ui,sans-serif;padding:9px 14px;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35)';
          (document.body || document.documentElement).appendChild(t);
          setTimeout(() => t.remove(), 1600);
          return { ok: true };
        } catch (e) { return { ok: false, error: `${e.name}: ${e.message}` }; }
      },
      args: [dataUrl, toast],
    });
    return res?.result || { ok: false, error: 'no result' };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}

/** Short confirmation message at the bottom of the page (e.g. after an automatic download). */
export async function pageToast(tabId, text, error = false) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: (msg, err) => {
        const t = document.createElement('div');
        t.textContent = msg;
        t.style.cssText = `all:initial;position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;background:${err ? '#991b1b' : '#111827'};color:#fff;font:600 13px system-ui,sans-serif;padding:9px 14px;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);max-width:80vw`;
        (document.body || document.documentElement).appendChild(t);
        setTimeout(() => t.remove(), err ? 4500 : 2200);
      },
      args: [text, error],
    });
  } catch { /* page not scriptable */ }
}
