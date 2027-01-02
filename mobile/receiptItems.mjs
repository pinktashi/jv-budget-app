const groups = [
  { category: 'groceries', aliases: ['grocery', 'groceries', 'food', 'supermarket'], terms: /\b(milk|bread|eggs?|bananas?|apples?|rice|cheese|yogurt|chicken|cereal|coffee|tea|pasta|candy|nerds|coke|juice|butter|flour)\b/i },
  { category: 'toys', aliases: ['toy', 'toys', 'games', 'play'], terms: /\b(lego|doll|toy|toys|nerf|puzzle|play doh|hot wheels)\b/i },
  { category: 'entertainment', aliases: ['entertainment', 'movies', 'recreation'], terms: /\b(movie|cinema|theater|theatre|netflix|spotify|concert|xbox|playstation)\b/i },
  { category: 'household', aliases: ['household', 'home', 'supplies'], terms: /\b(detergent|paper towels?|dish soap|trash bags?|tissue|cleaner)\b/i },
  { category: 'transport', aliases: ['transport', 'transportation', 'fuel', 'gas'], terms: /\b(gasoline|diesel|fuel|parking|transit)\b/i },
];
const descriptions = [
  { match: /\bNERD(?:S)?\s+CLST\s+ST\b/i, info: 'Possibly Nerds candy clusters, strawberry flavor. This abbreviation is not a verified product match.' },
  { match: /\bNERDS?\s+CL(?:UST|ST)/i, info: 'May refer to Nerds candy clusters. Check the package or product number to confirm.' },
  { match: /\bSITE\s+MERCH\b/i, info: 'Generic merchandise label. The description alone does not identify the product.' },
  { match: /\bKJ\s+VARIETY\b/i, info: 'A variety item or assortment may be indicated. The exact product is unclear.' },
];

export function itemKey(merchant, name, productNumber = '') {
  const clean = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return JSON.stringify([clean(merchant), productNumber ? 'sku:' + clean(productNumber) : 'name:' + clean(name)]);
}

export function suggestItem(merchant, item, categories, learned = {}) {
  const key = itemKey(merchant, item.name, item.productNumber);
  const remembered = categories.find((category) => category.id === learned[key]);
  const info = descriptions.find((entry) => entry.match.test(item.name))?.info
    ?? (item.productNumber ? 'Product number found on the receipt. It may be a store-specific number.' : 'Receipt description only; exact product details have not been verified.');
  if (remembered) return { categoryId: remembered.id, uncertain: false, info: info + ' Previously assigned by your household on this device.' };
  const abbreviatedCandy = /\bNERDS?\s+CLST\b/i.test(item.name);
  const exact = categories.find((entry) => entry.name.trim().length >= 3 && item.name.toLowerCase().split(/[^a-z0-9]+/).includes(entry.name.trim().toLowerCase()));
  if (exact) return { categoryId: exact.id, uncertain: true, info };
  const group = groups.find((entry) => entry.terms.test(item.name) || (abbreviatedCandy && entry.category === 'groceries'));
  const category = group && categories.find((entry) => group.aliases.includes(entry.name.trim().toLowerCase()));
  return { categoryId: category?.id ?? '', uncertain: !category || abbreviatedCandy, info };
}

export function extractReceiptItems(rawText) {
  const lines = String(rawText ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const items = [];
  for (const line of lines) {
    if (/\b(sub\s*total|grand\s*total|total|tax|change|cash|visa|mastercard|debit|credit|payment|balance|savings|discount|receipt|authorization|approved|tender)\b/i.test(line)) continue;
    const match = line.match(/(?:\$\s*)?(\d{1,5}(?:,\d{3})*\.\d{2})\s*[A-Z]?\s*$/i);
    if (!match) continue;
    const amountCents = Math.round(Number(match[1].replaceAll(',', '')) * 100);
    let name = line.slice(0, match.index).trim().replace(/\s+[A-Z]$/i, '').trim();
    const number = name.match(/(?:^|\s)(\d{6,14})(?=\s|$)/);
    const productNumber = number?.[1] ?? '';
    if (number) name = (name.slice(0, number.index) + ' ' + name.slice(number.index + number[0].length)).trim();
    if (!/[a-z]{2}/i.test(name) || amountCents <= 0) continue;
    items.push({ name, productNumber, amountCents });
  }
  return items;
}

export function allocateDifference(amounts, total) {
  if (!amounts.length || !amounts.every((n) => Number.isSafeInteger(n) && n > 0) || !Number.isSafeInteger(total) || total <= 0) return null;
  const sum = amounts.reduce((a, b) => a + b, 0);
  let previous = 0;
  let cumulative = 0;
  return amounts.map((amount) => {
    cumulative += amount;
    const allocated = Math.round(cumulative * total / sum);
    const value = allocated - previous;
    previous = allocated;
    return value;
  });
}

// GTIN check digits use alternating weights of 3 and 1 from the right
// of the payload, independent of the total barcode length.
export function isValidGtin(value) {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(value)) return false;
  const payload = value.slice(0, -1);
  let sum = 0;
  for (let index = payload.length - 1, position = 0; index >= 0; index -= 1, position += 1) {
    sum += Number(payload[index]) * (position % 2 === 0 ? 3 : 1);
  }
  return (10 - sum % 10) % 10 === Number(value.at(-1));
}
