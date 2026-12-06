// Automatic download of a capture from the service worker (no editor needed).
// Uses the same full-resolution exporters as the editor; edits/redactions saved for the capture apply.
// The service worker cannot create blob: URLs, so files are handed to chrome.downloads as data: URLs.
import { getBlob, getProject } from '../storage/db.js';
import { exportJpeg, exportPng, exportPdf } from '../image-processing/exporters.js';
import { expandPattern, buildDownloadPath } from '../shared/filenames.js';

const MAX_DATA_URL_BYTES = 400 * 1024 * 1024;

async function toDataUrl(blob, mime) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  for (let i = 0; i < buf.length; i += 0x6000) parts.push(btoa(String.fromCharCode(...buf.subarray(i, i + 0x6000))));
  return `data:${mime};base64,${parts.join('')}`;
}

async function waitForDownload(id, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const [d] = await chrome.downloads.search({ id });
    if (!d) return { ok: false, error: 'download disappeared' };
    if (d.state === 'complete') return { ok: true, filename: d.filename };
    if (d.state === 'interrupted') return { ok: false, error: d.error === 'USER_CANCELED' ? 'cancelled' : d.error || 'interrupted' };
    await new Promise((r) => setTimeout(r, 150));
  }
  return { ok: false, error: 'timed out' };
}

/**
 * Export the capture in the chosen format and save it to Downloads.
 * @returns {Promise<{ok:boolean, files?:string[], error?:string, format:string}>}
 */
export async function autoDownload(item, settings) {
  const format = ['png', 'pdf'].includes(settings.autoDownloadFormat) ? settings.autoDownloadFormat : 'jpg';
  try {
    const doc = await getProject(item.id);
    const segments = [];
    for (const s of item.segments) segments.push({ blob: await getBlob(s.key), y: s.y, height: s.height });
    const job = {
      segments, width: item.width, height: item.height, doc, scale: item.scale || 1, title: item.title,
      quality: Number(settings.jpgQuality) || 95, subsampling: settings.chromaSubsampling || '444', dpi: Math.round(96 * (item.scale || 1)),
      pdfLayout: settings.pdfLayout, pdfPaper: settings.pdfPaper, pdfOrientation: settings.pdfOrientation, pdfMarginMm: settings.pdfMarginMm, pdfSmartBreaks: settings.pdfSmartBreaks,
    };
    const noop = () => {};
    const res = format === 'png' ? await exportPng(job, noop) : format === 'pdf' ? await exportPdf(job, noop) : await exportJpeg(job, noop);
    const mime = format === 'pdf' ? 'application/pdf' : format === 'png' ? 'image/png' : 'image/jpeg';
    const base = expandPattern(settings.screenshotPattern, { url: item.url, title: item.title, date: item.createdAt });
    const saved = [];
    for (let i = 0; i < res.files.length; i++) {
      const blob = res.files[i];
      if (blob.size > MAX_DATA_URL_BYTES) return { ok: false, format, error: 'The file is too large for an automatic download. Use the editor to download it.' };
      const name = res.files.length > 1 ? `${base}_part${i + 1}of${res.files.length}` : base;
      const id = await chrome.downloads.download({
        url: await toDataUrl(blob, mime), filename: buildDownloadPath(name, format, settings),
        conflictAction: 'uniquify', saveAs: !!settings.askWhereToSave,
      });
      const r = await waitForDownload(id);
      if (!r.ok) return { ok: false, format, error: `Download ${r.error}.` };
      saved.push(r.filename);
    }
    return { ok: true, format, files: saved, parts: res.files.length };
  } catch (e) {
    return { ok: false, format, error: String(e?.message || e) };
  }
}
