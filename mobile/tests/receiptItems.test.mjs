import test from 'node:test';
import assert from 'node:assert/strict';
import { extractReceiptItems, suggestItem, itemKey, allocateDifference, isValidGtin } from '../receiptItems.mjs';

const categories = [{ id: 'g', name: 'Groceries' }, { id: 't', name: 'Toys' }, { id: 'e', name: 'Entertainment' }];
test('extracts priced items and identifiers, excluding totals and payment', () => {
  assert.deepEqual(extractReceiptItems('WALMART\n012345678901 NERD CLST ST 3.98 N\nLEGO 25.00\nMovie Gift Card 20.00\nSUBTOTAL 48.98\nTAX 2.00\nTOTAL 50.98\nVISA 50.98'), [
    { name: 'NERD CLST ST', productNumber: '012345678901', amountCents: 398 },
    { name: 'LEGO', productNumber: '', amountCents: 2500 },
    { name: 'Movie Gift Card', productNumber: '', amountCents: 2000 },
  ]);
});
test('flags ambiguous labels and scopes remembered choices to merchant and SKU', () => {
  const item = { name: 'NERD CLST ST', productNumber: '123456', amountCents: 398 };
  assert.equal(suggestItem('Walmart', item, categories).uncertain, true);
  assert.equal(suggestItem('Walmart', item, categories).categoryId, 'g');
  assert.equal(suggestItem('Walmart', { ...item, name: 'SITE MERCH' }, categories).categoryId, '');
  const learned = { [itemKey('Walmart', item.name, item.productNumber)]: 't' };
  assert.equal(suggestItem('Walmart', item, categories, learned).categoryId, 't');
  assert.notEqual(suggestItem('Other store', item, categories, learned).categoryId, 't');
});
test('allocates integer cents without losing the receipt total', () => {
  assert.deepEqual(allocateDifference([100, 200], 323), [108, 215]);
  assert.equal(allocateDifference([0], 100), null);
});

test('validates GTIN check digits for UPC-A, EAN-8, EAN-13 and GTIN-14', () => {
  for (const code of ['036000291452', '96385074', '4006381333931', '10012345000017']) {
    assert.equal(isValidGtin(code), true, code);
    const wrong = code.slice(0, -1) + ((Number(code.at(-1)) + 1) % 10);
    assert.equal(isValidGtin(wrong), false, wrong);
  }
  assert.equal(isValidGtin('123456'), false);
});
