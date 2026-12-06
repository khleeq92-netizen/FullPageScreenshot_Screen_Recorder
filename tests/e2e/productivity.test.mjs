// Productivity features: clipboard copy, area selection, element capture, step markers & presets,
// sensitive-data detection and auto-redaction.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { tabIdOf, sendMsg, IDB_HELPERS, bandColor } from './harness.mjs';
import { sleep } from './rec-helpers.mjs';
import { completedDownloads } from './screenshot.test.mjs';

export const launchOptions = { dropFake: true };

const py = (code, ...a) => execFileSync('python3', ['-I', '-c', code, ...a], { encoding: 'utf8' }).trim();

async function openFixture(env, url, path) {
  const page = await env.context.newPage();
  await page.goto(`${url}${path}`);
  await page.bringToFront();
  await env.context.grantPermissions(['clipboard-read'], { origin: url });
  return { page, tabId: await tabIdOf(env.ctrl, `${url}${path}`) };
}

/** Read the image on the clipboard from a (focused) web page: {width, height, px(x,y)}. */
async function readClipboard(page, points = []) {
  await page.bringToFront();
  return page.evaluate(async (points) => {
    const items = await navigator.clipboard.read();
    const it = items.find((i) => i.types.includes('image/png'));
    if (!it) return { none: true, types: items.map((i) => i.types) };
    const bmp = await createImageBitmap(await it.getType('image/png'));
    const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    const px = points.map(([a, b]) => [...x.getImageData(a, b, 1, 1).data].slice(0, 3));
    // local contrast (std-dev of luminance) for regions [x,y,w,h]
    return { width: bmp.width, height: bmp.height, px };
  }, points);
}

async function clipboardRegionStd(page, rect) {
  return page.evaluate(async ([x0, y0, w, h]) => {
    const it = (await navigator.clipboard.read()).find((i) => i.types.includes('image/png'));
    const bmp = await createImageBitmap(await it.getType('image/png'));
    const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(x0, y0, w, h).data; let s = 0; let s2 = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; s += l; s2 += l * l; }
    return Math.sqrt(s2 / n - (s / n) ** 2);
  }, [rect.x, rect.y, rect.w, rect.h]);
}

async function setSettings(env, patch) {
  await env.ctrl.evaluate(async (s) => { const cur = (await chrome.storage.local.get('settings')).settings || {}; await chrome.storage.local.set({ settings: { ...cur, ...s } }); }, patch);
}

const getItem = (env, id) => env.ctrl.evaluate(async ({ id, h }) => { eval(h); return __get('items', id); }, { id, h: IDB_HELPERS });

/** Start a capture that needs the on-page selector; returns the pending result promise once the overlay is up. */
async function startSelection(env, page, tabId, mode) {
  const p = sendMsg(env.ctrl, { type: 'capture:start-wait', mode, tabId, openEditor: false });
  await page.waitForSelector('#__fphd_select__', { state: 'attached', timeout: 10000 });
  await page.bringToFront();
  await sleep(200);
  return { done: p }; // wrapped so callers can act on the overlay before awaiting the capture
}

const close = (a, b, tol = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

export const tests = [
  ['select area: drag a rectangle, Copy → exact region at full resolution on the clipboard', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/bands?n=40&area');
    const { done } = await startSelection(env, page, tabId, 'region');
    await page.mouse.move(100, 120); await page.mouse.down();
    await page.mouse.move(300, 250, { steps: 5 }); await page.mouse.move(500, 420, { steps: 5 }); await page.mouse.up();
    await page.waitForSelector('#__fphd_select__ >> .bar', { state: 'visible' });
    await page.click('#__fphd_select__ >> button[data-act="copy"]');
    const r = await done;
    assert.ok(r.itemId, JSON.stringify(r));
    assert.equal(r.copied?.ok, true, JSON.stringify(r.copied));
    const item = await getItem(env, r.itemId);
    assert.equal(item.mode, 'region'); assert.equal(item.width, 800); assert.equal(item.height, 600);
    // band i covers CSS y [100i, 100i+100); the region starts at CSS y=120
    const clip = await readClipboard(page, [[200, 2 * (180 - 120)], [200, 2 * (390 - 120)]]);
    assert.equal(clip.width, 800); assert.equal(clip.height, 600);
    assert.ok(close(clip.px[0], bandColor(1)), `${clip.px[0]} vs ${bandColor(1)}`);
    assert.ok(close(clip.px[1], bandColor(3)), `${clip.px[1]} vs ${bandColor(3)}`);
    assert.equal(await page.evaluate(() => !!document.getElementById('__fphd_select__')), false, 'overlay removed');
    await page.close();
  }],

  ['select area: Esc cancels without creating a capture', async (env, url) => {
    const before = await env.ctrl.evaluate(async (h) => { eval(h); return (await __all('items')).length; }, IDB_HELPERS);
    const { page, tabId } = await openFixture(env, url, '/bands?n=10&esc');
    const { done } = await startSelection(env, page, tabId, 'region');
    await page.keyboard.press('Escape');
    const r = await done;
    assert.equal(r.itemId, undefined);
    assert.equal(await env.ctrl.evaluate(async (h) => { eval(h); return (await __all('items')).length; }, IDB_HELPERS), before);
    await page.close();
  }],

  ['capture element: tall element (3000 px) under a fixed header is captured in full, without the header', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/element');
    const { done } = await startSelection(env, page, tabId, 'element');
    // hover a band inside #target, then ↑ selects the #target container
    await page.evaluate(() => scrollTo(0, 0));
    await page.mouse.move(400, 560); await sleep(150);
    await page.keyboard.press('ArrowUp'); await sleep(100);
    await page.keyboard.press('Enter');
    const r = await done;
    const item = await getItem(env, r.itemId);
    assert.equal(item.mode, 'element');
    assert.equal(item.width, 1200); assert.equal(item.height, 6000);
    const res = await env.ctrl.evaluate(async ({ id, h }) => {
      eval(h); const it = await __get('items', id); const bad = [];
      const color = (i) => [(i * 37 + 40) % 256, (i * 91 + 20) % 256, (i * 53 + 90) % 256];
      for (const seg of it.segments) {
        const b = (await __get('blobs', seg.key)).blob; const bmp = await createImageBitmap(b);
        const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
        for (let i = 0; i < 20; i++) for (const off of [5, 75, 145]) {
          const py = (i * 150 + off) * 2 - seg.y; if (py < 0 || py >= bmp.height) continue;
          const d = x.getImageData(600, py, 1, 1).data; const e = color(i);
          if ([0, 1, 2].some((k) => Math.abs(d[k] - e[k]) > 3)) bad.push({ i, off, got: [d[0], d[1], d[2]] });
        }
      }
      return bad;
    }, { id: r.itemId, h: IDB_HELPERS });
    assert.deepEqual(res, [], 'element content stitched exactly, fixed header hidden');
    assert.equal(r.copied?.ok, true);
    const clip = await readClipboard(page);
    assert.equal(clip.width, 1200); assert.equal(clip.height, 6000);
    await page.close();
  }],

  ['capture element: small element is cropped exactly', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/element?small');
    const { done } = await startSelection(env, page, tabId, 'element');
    await page.mouse.move(250, 200); await sleep(150);
    await page.keyboard.press('Shift+Enter'); // "Edit" action (editor suppressed in tests)
    const r = await done;
    const item = await getItem(env, r.itemId);
    assert.equal(item.width, 600); assert.equal(item.height, 400);
    await page.close();
  }],

  ['"Copy to clipboard only" after a full-page capture (no editor opened)', async (env, url) => {
    await setSettings(env, { autoCopy: true, autoDownload: false, openEditorAfterCapture: false });
    const { page, tabId } = await openFixture(env, url, '/bands?n=12&copy');
    const pagesBefore = env.context.pages().length;
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'full', tabId });
    assert.equal(r.copied?.ok, true, JSON.stringify(r.copied));
    const clip = await readClipboard(page, [[400, 2 * 1150]]);
    assert.equal(clip.width, 2560); assert.equal(clip.height, 2400);
    assert.ok(close(clip.px[0], bandColor(11)));
    assert.equal(env.context.pages().length, pagesBefore, 'no editor tab was opened');
    await setSettings(env, { autoCopy: false, autoDownload: false });
    await page.close();
  }],

  ['editor "Copy" copies the edited result (crop applied)', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/bands?n=10&edcopy');
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'full', tabId, openEditor: false });
    await env.ctrl.evaluate(async (id) => {
      const db = await new Promise((res) => { const q = indexedDB.open('fullpage-hd-capture'); q.onsuccess = () => res(q.result); });
      await new Promise((res) => { const t = db.transaction('projects', 'readwrite'); t.objectStore('projects').put({ itemId: id, data: { crop: { x: 0, y: 400, w: 1000, h: 600 }, rotation: 0, annotations: [] }, savedAt: Date.now() }); t.oncomplete = res; });
    }, r.itemId);
    const ed = await env.context.newPage();
    await ed.goto(env.extUrl(`screenshot.html?id=${r.itemId}`));
    await ed.waitForFunction(() => window.__ready === true);
    await ed.click('#copy-image');
    await ed.waitForFunction(() => window.__lastCopy, null, { timeout: 30000 });
    assert.equal((await ed.evaluate(() => window.__lastCopy)).ok, true, JSON.stringify(await ed.evaluate(() => window.__lastCopy)));
    const clip = await readClipboard(page, [[10, 10]]);
    assert.equal(clip.width, 1000); assert.equal(clip.height, 600);
    assert.ok(close(clip.px[0], bandColor(2)), 'crop starts at y=400 px = band 2');
    await ed.close(); await page.close();
  }],

  ['numbered step markers auto-number and renumber; presets apply and save', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/bands?n=10&steps');
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'full', tabId, openEditor: false });
    await page.close();
    const ed = await env.context.newPage(); await ed.setViewportSize({ width: 1400, height: 900 });
    await ed.goto(env.extUrl(`screenshot.html?id=${r.itemId}`));
    await ed.waitForFunction(() => window.__ready === true);
    await ed.click('button:has-text("100%")');
    await ed.evaluate(() => { const w = document.getElementById('wrap'); w.scrollLeft = 0; w.scrollTop = 0; });
    await ed.selectOption('#presets', 'p-steps');
    assert.equal(await ed.evaluate(() => document.querySelector('[data-tool="step"]').classList.contains('on')), true, 'preset switched to the step tool');
    const box = await ed.locator('#stage svg').boundingBox();
    for (const [x, y] of [[100, 100], [300, 150], [500, 200]]) await ed.mouse.click(box.x + x, box.y + y);
    const nums = () => ed.$$eval('#stage svg g text', (t) => t.map((x) => x.textContent));
    assert.deepEqual(await nums(), ['1', '2', '3']);
    // delete the 2nd marker -> the 3rd becomes "2"
    await ed.keyboard.press('v'); await ed.mouse.click(box.x + 300, box.y + 150); await ed.keyboard.press('Delete');
    assert.deepEqual(await nums(), ['1', '2']);
    // save a custom preset
    await ed.selectOption('#presets', '__save');
    await ed.fill('.modal input', 'My blue steps'); await ed.click('.modal .btn.primary');
    await sleep(300);
    const saved = await ed.evaluate(async () => (await chrome.storage.local.get('annotationPresets')).annotationPresets.map((p) => p.name));
    assert.ok(saved.includes('My blue steps'), saved.join(', '));
    // markers are in the export (blue disc, white digit)
    const beforeId = await ed.evaluate(() => new Promise((res) => chrome.downloads.search({}, (d) => res(Math.max(0, ...d.map((x) => x.id))))));
    await ed.click('#export-png');
    await ed.waitForFunction(() => window.__lastExport, null, { timeout: 60000 });
    const [file] = await completedDownloads(ed, beforeId, 1);
    const out = py(`
import sys; from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB'); r = 36
print(im.getpixel((100 - r + 6, 100)), im.getpixel((100, 100)))`, file);
    const px = out.match(/\d+/g).map(Number); const ring = px.slice(0, 3); const center = px.slice(3, 6);
    assert.ok(close(ring, [37, 99, 235], 12), `blue step disc ${ring}`);
    assert.ok(center.every((v) => v > 150) || center[2] > 200, `digit/disc at centre ${center}`);
    await ed.close();
  }],

  ['sensitive data: emails, phone, card, IBAN and form field found at the right place; decoys ignored', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/sensitive');
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'full', tabId, openEditor: false });
    const item = await getItem(env, r.itemId);
    const counts = {}; for (const s of item.sensitive) counts[s.type] = (counts[s.type] || 0) + 1;
    assert.deepEqual(counts, { email: 3, phone: 1, card: 1, iban: 1 }, JSON.stringify(item.sensitive));
    const expected = await page.evaluate(() => ['email1', 'email2', 'card1'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, x: r.left + scrollX, y: r.top + scrollY }; }));
    for (const e of expected) {
      const hit = item.sensitive.find((s) => Math.abs(s.x - e.x * 2) < 6 && Math.abs(s.y - e.y * 2) < 10);
      assert.ok(hit, `${e.id} at (${e.x * 2}, ${e.y * 2}) not matched: ${JSON.stringify(item.sensitive)}`);
    }
    // editor: banner + Blur all → 6 redactions
    const ed = await env.context.newPage();
    await ed.goto(env.extUrl(`screenshot.html?id=${r.itemId}`));
    await ed.waitForFunction(() => window.__ready === true);
    await ed.waitForSelector('#sensitive-panel');
    assert.match(await ed.textContent('#sensitive-panel'), /3 email addresses, 1 phone number, 1 card number, 1 IBAN/);
    await ed.click('#redact-all');
    await ed.waitForFunction(() => document.querySelector('#redact-all')?.disabled);
    await sleep(700);
    const n = await env.ctrl.evaluate(async ({ id, h }) => { eval(h); const p = await __get('projects', id); return p.data.annotations.filter((a) => a.type === 'blur').length; }, { id: r.itemId, h: IDB_HELPERS });
    assert.equal(n, 6);
    await ed.close(); await page.close();
  }],

  ['auto-redact + copy: copied image has the card number and email blurred', async (env, url) => {
    await setSettings(env, { autoRedact: true, autoCopy: true, autoDownload: false, redactStyle: 'blur' });
    const { page, tabId } = await openFixture(env, url, '/sensitive?auto');
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'visible', tabId });
    assert.equal(r.copied?.ok, true, JSON.stringify(r.copied));
    const item = await getItem(env, r.itemId);
    const card = item.sensitive.find((s) => s.type === 'card');
    const blurredStd = await clipboardRegionStd(page, { x: card.x + 4, y: card.y + 4, w: card.w - 8, h: card.h - 8 });
    // the same region in the original (unredacted) capture has sharp text
    const origStd = await env.ctrl.evaluate(async ({ id, h, rect }) => {
      eval(h); const it = await __get('items', id); const b = (await __get('blobs', it.segments[0].key)).blob; const bmp = await createImageBitmap(b);
      const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const d = x.getImageData(rect.x, rect.y, rect.w, rect.h).data; let s = 0; let s2 = 0; const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; s += l; s2 += l * l; }
      return Math.sqrt(s2 / n - (s / n) ** 2);
    }, { id: r.itemId, h: IDB_HELPERS, rect: { x: card.x + 4, y: card.y + 4, w: card.w - 8, h: card.h - 8 } });
    assert.ok(origStd > 40 && blurredStd < origStd / 3, `card region contrast: original ${origStd.toFixed(1)}, copied ${blurredStd.toFixed(1)}`);
    console.log(`      card-number contrast: original ${origStd.toFixed(1)} → redacted ${blurredStd.toFixed(1)}`);
    await setSettings(env, { autoRedact: false, autoCopy: false });
    await page.close();
  }],

  ['clipboard fallback: when the page cannot copy, the editor opens and copies instead', async (env, url) => {
    await setSettings(env, { autoCopy: true, autoDownload: false, openEditorAfterCapture: false });
    const { page, tabId } = await openFixture(env, url, '/noclip?n=6');
    const opened = env.context.waitForEvent('page', { predicate: (p) => p.url().includes('screenshot.html'), timeout: 20000 });
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'visible', tabId });
    assert.equal(r.copied?.ok, false, 'the page refused the clipboard write');
    const ed = await opened;
    assert.match(ed.url(), /copy=1/);
    await ed.waitForFunction(() => window.__lastCopy, null, { timeout: 30000 });
    assert.equal((await ed.evaluate(() => window.__lastCopy)).ok, true, JSON.stringify(await ed.evaluate(() => window.__lastCopy)));
    const item = await getItem(env, r.itemId);
    const clip = await readClipboard(page);
    assert.equal(clip.width, item.width); assert.equal(clip.height, item.height);
    await setSettings(env, { autoCopy: false, autoDownload: false });
    await ed.close(); await page.close();
  }],

  ['Alt+Shift+S screenshot bar: F = full page, W = visible screen, buttons work too', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/bands?n=30&menu');
    const run = async (act) => {
      const p = sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'menu', tabId, openEditor: false });
      await page.waitForSelector('#__fphd_select__', { state: 'attached', timeout: 10000 });
      await page.bringToFront(); await sleep(200);
      await act();
      const r = await p; return getItem(env, r.itemId);
    };
    const full = await run(() => page.keyboard.press('f'));
    assert.equal(full.mode, 'full'); assert.equal(full.height, 6000);
    const vis = await run(() => page.keyboard.press('w'));
    assert.equal(vis.mode, 'visible'); assert.ok(vis.height < 2000);
    const btn = await run(() => page.click('#__fphd_select__ >> button[data-shot="full"]'));
    assert.equal(btn.mode, 'full');
    await page.close();
  }],

  ['redaction stays opaque at the image edge (no see-through blur)', async (env, url) => {
    const { page, tabId } = await openFixture(env, url, '/sensitive?edge');
    // region whose bottom edge cuts through the IBAN line
    const rect = await page.evaluate(() => { const b = document.getElementById('iban1').getBoundingClientRect(); return { x: 10, y: b.top - 200, w: 700, h: 200 + b.height }; });
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'region', region: rect, tabId, openEditor: false });
    const item = await getItem(env, r.itemId);
    const iban = item.sensitive.find((x) => x.type === 'iban');
    assert.ok(iban && iban.y + iban.h >= item.height - 2, 'IBAN touches the bottom edge');
    const ed = await env.context.newPage();
    await ed.goto(env.extUrl(`screenshot.html?id=${r.itemId}`)); await ed.waitForFunction(() => window.__ready === true);
    await ed.click('#redact-all'); await sleep(500);
    await ed.click('#copy-image'); await ed.waitForFunction(() => window.__lastCopy);
    for (const s of item.sensitive) {
      const std = await clipboardRegionStd(page, { x: s.x + 3, y: s.y + 3, w: s.w - 6, h: Math.min(s.h, item.height - s.y) - 6 });
      assert.ok(std < 8, `${s.type} still readable (contrast ${std.toFixed(1)})`);
    }
    await ed.close(); await page.close();
  }],

  ['default after Capture Full Page: downloads the JPG in the background AND copies it (no editor)', async (env, url) => {
    // the extension's own defaults (fresh install)
    await env.ctrl.evaluate(() => chrome.storage.local.remove('settings'));
    const { page, tabId } = await openFixture(env, url, '/bands?n=15&autodl');
    const pagesBefore = env.context.pages().length;
    const beforeId = await env.ctrl.evaluate(() => new Promise((r) => chrome.downloads.search({}, (d) => r(Math.max(0, ...d.map((x) => x.id))))));
    const r = await sendMsg(env.ctrl, { type: 'capture:start-wait', mode: 'full', tabId });
    assert.equal(r.downloaded?.ok, true, JSON.stringify(r.downloaded));
    assert.equal(r.downloaded.format, 'jpg');
    assert.equal(r.copied?.ok, true, JSON.stringify(r.copied));
    assert.equal(await page.evaluate(() => document.body.innerText.includes('Saved to Downloads (JPG) and copied to clipboard')), true, 'confirmation shown on the page');
    const [file] = await completedDownloads(env.ctrl, beforeId, 1);
    const dims = py('import sys; from PIL import Image; im = Image.open(sys.argv[1]); print(im.format, im.size[0], im.size[1])', file);
    assert.equal(dims, 'JPEG 2560 3000');
    const clip = await readClipboard(page, [[400, 2 * 1450]]);
    assert.equal(clip.width, 2560); assert.equal(clip.height, 3000);
    assert.ok(close(clip.px[0], bandColor(14)));
    assert.equal(env.context.pages().length, pagesBefore, 'no editor tab opened');
    await setSettings(env, { autoDownload: false, autoCopy: false, openEditorAfterCapture: false });
    await page.close();
  }],
];
