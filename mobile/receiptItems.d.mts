export type ReceiptItem = { name: string; productNumber: string; amountCents: number };
export function itemKey(merchant: string, name: string, productNumber?: string): string;
export function suggestItem(merchant: string, item: ReceiptItem, categories: Array<{id: string; name: string}>, learned?: Record<string, string>): {categoryId: string; uncertain: boolean; info: string};
export function extractReceiptItems(rawText: string): ReceiptItem[];
export function allocateDifference(amounts: number[], total: number): number[] | null;
export function isValidGtin(value: string): boolean;
