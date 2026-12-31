import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceiptText } from '../receiptParser.mjs';

test('uses the explicit receipt total and ignores subtotal, tax, and card lines', () => {
  const result = parseReceiptText(`FRESH MARKET\nProduce and pantry\nSubtotal $72.00\nTax $5.40\nTOTAL $77.40\nVISA $77.40`);
  assert.equal(result.merchant, 'FRESH MARKET');
  assert.equal(result.amountCents, 7740);
});

test('falls back to a plausible final amount when the receipt has no total label', () => {
  const result = parseReceiptText(`Corner Shop\nApples 2.50\nBread 3.25\nCash $10.00\n`);
  assert.equal(result.merchant, 'Corner Shop');
  assert.equal(result.amountCents, 325);
});

test('returns empty fields when OCR has no useful receipt text', () => {
  assert.deepEqual(parseReceiptText(''), { merchant: '', amountCents: null });
});

test('does not treat a long receipt identifier as a price', () => {
  const result = parseReceiptText('Market Place\nReceipt 202612300045\nNo total shown');
  assert.equal(result.merchant, 'Market Place');
  assert.equal(result.amountCents, null);
});

test('prefers the last explicit total when a receipt has a balance and grand total', () => {
  const result = parseReceiptText('Corner Shop\nBalance due $10.00\nGrand Total $12.50');
  assert.equal(result.amountCents, 1250);
});
