// Opaque Gaussian blur for redaction.
// A canvas blur filter treats everything outside the image as transparent, so near an image edge the
// blurred result becomes see-through and the original (sensitive) pixels would show through when it is
// drawn over them. Here the source is first padded by repeating its edge pixels, then blurred, then
// cropped back – the result is fully opaque everywhere.
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

/**
 * @param {CanvasImageSource} image source
 * @param {number} sx @param {number} sy @param {number} sw @param {number} sh source rect
 * @param {number} radius blur radius in px
 * @param {number} [dw] @param {number} [dh] output size (defaults to sw/sh)
 */
export function opaqueBlur(image, sx, sy, sw, sh, radius, dw = sw, dh = sh) {
  const w = Math.max(1, Math.round(dw)); const h = Math.max(1, Math.round(dh));
  const m = Math.ceil(Math.max(1, radius) * 3);
  const pad = makeCanvas(w + 2 * m, h + 2 * m);
  const p = pad.getContext('2d');
  p.imageSmoothingEnabled = true;
  p.drawImage(image, sx, sy, sw, sh, m, m, w, h);
  // clamp-to-edge: stretch the outermost columns / rows into the margin
  p.drawImage(pad, m, m, 1, h, 0, m, m, h);
  p.drawImage(pad, m + w - 1, m, 1, h, m + w, m, m, h);
  p.drawImage(pad, 0, m, w + 2 * m, 1, 0, 0, w + 2 * m, m);
  p.drawImage(pad, 0, m + h - 1, w + 2 * m, 1, 0, m + h, w + 2 * m, m);
  const blurred = makeCanvas(w + 2 * m, h + 2 * m);
  const b = blurred.getContext('2d');
  b.filter = `blur(${radius}px)`;
  b.drawImage(pad, 0, 0);
  b.filter = 'none';
  const out = makeCanvas(w, h);
  const o = out.getContext('2d');
  o.fillStyle = '#808080'; o.fillRect(0, 0, w, h); // never transparent
  o.drawImage(blurred, m, m, w, h, 0, 0, w, h);
  return out;
}
