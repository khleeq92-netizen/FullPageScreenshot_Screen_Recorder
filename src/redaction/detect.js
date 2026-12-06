// Sensitive-data detection for auto-redaction. Runs locally on page text; nothing is stored or sent.
// Card numbers must pass the Luhn checksum and IBANs the ISO 7064 mod-97 check, which keeps
// false positives (order numbers, dates, prices) low.

export const SENSITIVE_TYPES = {
  email: 'Email addresses',
  phone: 'Phone numbers',
  card: 'Payment card numbers',
  iban: 'IBANs (bank accounts)',
};

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,24}/gi;
const CARD = /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g;
// +44 20 7946 0958 · (555) 123-4567 · 555-123-4567 · 0161 496 0000 · +1.555.123.4567
const PHONE = /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}(?:[\s.-]\d{2,4}){1,4}(?![\w])/g;

export function luhnValid(digits) {
  let sum = 0; let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

export function ibanValid(raw) {
  const s = raw.replace(/ /g, '').toUpperCase();
  if (s.length < 15 || s.length > 34) return false;
  const re = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of re) {
    const v = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

function looksLikeDateOrVersion(s) {
  return /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(s) || /^\d{1,2}[-./]\d{1,2}[-./]\d{2,4}$/.test(s) || /^\d+\.\d+\.\d+$/.test(s);
}

/**
 * Find sensitive substrings. Returns [{type, index, length}] sorted by index, without overlaps.
 * @param {string} text
 * @param {string[]} types subset of Object.keys(SENSITIVE_TYPES)
 */
export function findSensitive(text, types = Object.keys(SENSITIVE_TYPES)) {
  const out = [];
  const want = new Set(types);
  const add = (type, index, length) => {
    if (out.some((o) => index < o.index + o.length && o.index < index + length)) return;
    out.push({ type, index, length });
  };
  if (want.has('email')) for (const m of text.matchAll(EMAIL)) add('email', m.index, m[0].length);
  if (want.has('iban')) for (const m of text.matchAll(IBAN)) if (ibanValid(m[0])) add('iban', m.index, m[0].length);
  if (want.has('card')) {
    for (const m of text.matchAll(CARD)) {
      const digits = m[0].replace(/[ -]/g, '');
      if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits) && !/^(\d)\1+$/.test(digits)) add('card', m.index, m[0].length);
    }
  }
  if (want.has('phone')) {
    for (const m of text.matchAll(PHONE)) {
      const s = m[0].trim();
      const digits = s.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 15) continue;
      if (looksLikeDateOrVersion(s)) continue;
      // Require phone-like structure: a leading +, parentheses, or at least two separator groups.
      const groups = s.split(/[\s.-]+/).length;
      if (!s.startsWith('+') && !s.includes('(') && groups < 3) continue;
      if (/^\d{4}$/.test(s.split(/[\s.-]/)[0]) && /^(19|20)\d\d$/.test(s.split(/[\s.-]/)[0]) && groups < 3) continue;
      add('phone', m.index, s.length);
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Masked description for the UI (the detected text itself is never stored). */
export function summarizeSensitive(list) {
  const counts = {};
  for (const s of list) counts[s.type] = (counts[s.type] || 0) + 1;
  const names = { email: ['email address', 'email addresses'], phone: ['phone number', 'phone numbers'], card: ['card number', 'card numbers'], iban: ['IBAN', 'IBANs'] };
  return Object.entries(counts).map(([t, n]) => `${n} ${names[t][n === 1 ? 0 : 1]}`).join(', ');
}
