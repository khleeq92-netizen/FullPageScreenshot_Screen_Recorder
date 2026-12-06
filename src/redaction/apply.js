// Turn detected sensitive rectangles into blur annotations for the screenshot edit document.
export function redactionAnnotations(sensitive, { style = 'blur', scale = 1 } = {}) {
  const pad = Math.round(3 * scale);
  return (sensitive || []).map((r, i) => ({
    id: `redact-${i}-${r.x}-${r.y}`, type: 'blur', auto: true, sensitiveType: r.type,
    x1: Math.max(0, r.x - pad), y1: Math.max(0, r.y - pad), x2: r.x + r.w + pad, y2: r.y + r.h + pad,
    mode: style === 'pixelate' ? 'pixelate' : style === 'solid' ? 'solid' : 'blur',
    strength: Math.round((style === 'pixelate' ? 9 : 14) * scale), color: '#111827',
  }));
}

/** Add redactions to a document, skipping ones already present. Returns the number added. */
export function addRedactions(doc, sensitive, opts) {
  doc.annotations ||= [];
  const have = new Set(doc.annotations.map((a) => a.id));
  const add = redactionAnnotations(sensitive, opts).filter((a) => !have.has(a.id));
  doc.annotations.push(...add);
  return add.length;
}
