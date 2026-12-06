import assert from 'node:assert/strict';
import { findSensitive, luhnValid, ibanValid, summarizeSensitive } from '../../src/redaction/detect.js';
const types = (t) => findSensitive(t).map((m) => `${m.type}:${t.substr(m.index, m.length)}`);
export const tests = [
  ['emails', () => assert.deepEqual(types('Contact jane.doe+news@mail.example.co.uk or support@acme.io.'), ['email:jane.doe+news@mail.example.co.uk', 'email:support@acme.io'])],
  ['card numbers need a valid Luhn checksum', () => {
    assert.equal(luhnValid('4111111111111111'), true); assert.equal(luhnValid('4111111111111112'), false);
    assert.deepEqual(types('Visa 4111 1111 1111 1111, Amex 3782-822463-10005, order 4111111111111112'), ['card:4111 1111 1111 1111', 'card:3782-822463-10005']);
  }],
  ['IBANs need a valid mod-97 checksum', () => {
    assert.equal(ibanValid('GB82 WEST 1234 5698 7654 32'), true); assert.equal(ibanValid('GB82 WEST 1234 5698 7654 33'), false);
    assert.deepEqual(types('Pay to DE89 3704 0044 0532 0130 00 please'), ['iban:DE89 3704 0044 0532 0130 00']);
  }],
  ['phone numbers in common formats', () => {
    assert.deepEqual(types('Call +44 20 7946 0958 or (555) 123-4567 or 555-123-4567 or +1.555.123.4567'),
      ['phone:+44 20 7946 0958', 'phone:(555) 123-4567', 'phone:555-123-4567', 'phone:+1.555.123.4567']);
  }],
  ['no false positives on dates, prices, versions, years, IDs', () => {
    assert.deepEqual(types('On 2026-11-27 at 10:30 the price was $1,299.00 for v1.66.5 (1999–2024). Order 12345678. Ref 2026 1127.'), []);
  }],
  ['type filter and summary', () => {
    const list = findSensitive('a@b.io +44 20 7946 0958 4111111111111111', ['email', 'card']);
    assert.deepEqual(list.map((x) => x.type), ['email', 'card']);
    assert.equal(summarizeSensitive([...list, { type: 'email' }]), '2 email addresses, 1 card number');
  }],
];
