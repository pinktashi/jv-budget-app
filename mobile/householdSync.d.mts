export type HouseholdSyncData = {
  categories: Array<{ id: string; name: string; budgetCents: number; color: string; [key: string]: unknown }>;
  expenses: Array<{ id: string; merchant: string; note: string; categoryId: string; amountCents: number; date: string; monthKey?: string; [key: string]: unknown }>;
  alerts: Array<{ id: string; categoryId: string; kind: 'threshold' | 'overspent'; title: string; message: string; createdAt: string; readAt: string | null; [key: string]: unknown }>;
  monthlyBudgets: Array<{ id: string; monthKey: string; categoryId: string; budgetCents: number; [key: string]: unknown }>;
  resetId?: string;
  appTitle: string;
  householdName: string;
};

export function emptyHouseholdData(): HouseholdSyncData;
export function mergeHouseholdData(
  baseData: HouseholdSyncData | null | undefined,
  localData: HouseholdSyncData,
  remoteData: HouseholdSyncData,
): { data: HouseholdSyncData; conflicts: string[] };
export function hasHouseholdData(data: HouseholdSyncData): boolean;
