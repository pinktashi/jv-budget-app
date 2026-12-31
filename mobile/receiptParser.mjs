const amountPattern = /(?:\$\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2}))/g;
const totalWords = /\b(grand\s+total|total|amount\s+due|balance\s+due|order\s+total)\b/i;
const excludedAmountLine = /\b(subtotal|tax|tip|discount|change|cash|visa|mastercard|debit|credit|auth|approval|card)\b/i;
const hasAmount = (line) => /(?:\$\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2}))/i.test(line);

function parseMoney(line) {
  const matches = [...line.matchAll(amountPattern)];
  const amount = matches.at(-1)?.[1]?.replaceAll(',', '');
  if (!amount) return null;
  const cents = Math.round(Number(amount) * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function parseReceiptText(rawText) {
  const lines = rawText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const merchant = lines.find((line) => {
    const letters = line.replace(/[^a-z]/gi, '');
    return letters.length >= 3 && !totalWords.test(line) && !excludedAmountLine.test(line) && !hasAmount(line);
  })?.replaceAll(amountPattern, '').trim() ?? '';

  let amountCents = null;
  for (const line of lines) {
    if (totalWords.test(line)) {
      const amount = parseMoney(line);
      if (amount !== null) amountCents = amount;
    }
  }
  if (amountCents === null) {
    for (const line of lines) {
      if (excludedAmountLine.test(line) || totalWords.test(line)) continue;
      const amount = parseMoney(line);
      if (amount !== null) amountCents = amount;
    }
  }

  return { merchant, amountCents };
}
