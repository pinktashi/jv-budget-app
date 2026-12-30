export function crossedSpendThresholds(beforeCents, afterCents, budgetCents) {
  if (![beforeCents, afterCents, budgetCents].every(Number.isFinite) || budgetCents <= 0) return [];

  const crossed = [];
  if (beforeCents < budgetCents * 0.8 && afterCents >= budgetCents * 0.8) crossed.push(80);
  if (beforeCents <= budgetCents && afterCents > budgetCents) crossed.push(100);
  return crossed;
}

export function thresholdsCrossedByBudgetChange(spentCents, previousBudgetCents, nextBudgetCents) {
  if (![spentCents, previousBudgetCents, nextBudgetCents].every(Number.isFinite)
    || previousBudgetCents <= 0
    || nextBudgetCents <= 0
    || previousBudgetCents === nextBudgetCents) return [];

  const crossed = [];
  if (spentCents >= nextBudgetCents * 0.8 && spentCents < previousBudgetCents * 0.8) crossed.push(80);
  if (spentCents > nextBudgetCents && spentCents <= previousBudgetCents) crossed.push(100);
  return crossed;
}
