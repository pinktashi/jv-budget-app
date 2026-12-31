export type BudgetAlertThreshold = 80 | 100;

export function crossedSpendThresholds(
  beforeCents: number,
  afterCents: number,
  budgetCents: number,
): BudgetAlertThreshold[];

export function thresholdsCrossedByBudgetChange(
  spentCents: number,
  previousBudgetCents: number,
  nextBudgetCents: number,
): BudgetAlertThreshold[];
