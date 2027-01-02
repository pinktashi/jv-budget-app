import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyHouseholdData, mergeHouseholdData } from '../householdSync.mjs';

const category = (id, budgetCents = 10000) => ({ id, name: id, budgetCents, color: '#326B55' });
const expense = (id, amountCents, categoryId = 'food') => ({ id, merchant: 'Market', note: '', categoryId, amountCents, date: '2026-12-30T12:00:00Z', monthKey: '2026-12' });

test('merge keeps independent category and expense additions from both devices', () => {
  const base = emptyHouseholdData();
  const local = { ...base, categories: [category('food')], expenses: [expense('local', 2000)] };
  const remote = { ...base, categories: [category('home', 50000)], expenses: [expense('remote', 3000, 'home')] };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.data.categories.map((item) => item.id).sort(), ['food', 'home']);
  assert.deepEqual(result.data.expenses.map((item) => item.id).sort(), ['local', 'remote']);
});

test('merge reports concurrent edits to the same expense instead of overwriting either silently', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')], expenses: [expense('shared', 1000)] };
  const local = { ...base, expenses: [expense('shared', 2000)] };
  const remote = { ...base, expenses: [expense('shared', 3000)] };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, ['expenses:shared']);
  assert.equal(result.data.expenses[0].amountCents, 3000);
});

test('a read notification wins over an unread copy on another device', () => {
  const alert = { id: 'alert', categoryId: 'food', kind: 'threshold', title: 'Food reached 80%', message: 'Budget used', createdAt: '2026-12-30', readAt: null };
  const base = { ...emptyHouseholdData(), alerts: [alert] };
  const local = { ...base, alerts: [{ ...alert, readAt: '2026-12-30T12:01:00Z' }] };
  const remote = { ...base, alerts: [alert] };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.data.alerts[0].readAt, '2026-12-30T12:01:00Z');
});

test('a deletion on one device is preserved when the other device did not edit the record', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')] };
  const local = { ...base, categories: [] };
  const remote = { ...base };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.data.categories, []);
});

test('merges monthly budget snapshots as household records', () => {
  const base = emptyHouseholdData();
  const local = { ...base, monthlyBudgets: [{ id: '2026-12:food', monthKey: '2026-12', categoryId: 'food', budgetCents: 25000 }] };
  const remote = { ...base, monthlyBudgets: [{ id: '2026-12:home', monthKey: '2026-12', categoryId: 'home', budgetCents: 90000 }] };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.data.monthlyBudgets.map((item) => item.id).sort(), ['2026-12:food', '2026-12:home']);
});

test('a household reset replaces older records and is not treated as empty', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')] };
  const reset = { ...emptyHouseholdData(), resetId: 'reset-1' };
  const result = mergeHouseholdData(base, base, reset);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.data.categories, []);
  assert.equal(result.data.resetId, 'reset-1');
});

test('offline edits from before a reset cannot silently restore old records', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')] };
  const local = { ...base, categories: [...base.categories, category('home')] };
  const remote = { ...emptyHouseholdData(), resetId: 'reset-1' };
  const result = mergeHouseholdData(base, local, remote);
  assert.deepEqual(result.conflicts, ['household:reset']);
  assert.deepEqual(result.data.categories, []);
});

test('a reset detects changes made remotely since the last sync', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')] };
  const local = { ...emptyHouseholdData(), resetId: 'reset-1' };
  const remote = { ...base, categories: [...base.categories, category('home')] };
  assert.deepEqual(mergeHouseholdData(base, local, remote).conflicts, ['household:reset']);
});

test('deleting a category conflicts with a new remote expense in that category', () => {
  const base = { ...emptyHouseholdData(), categories: [category('food')] };
  const local = { ...base, categories: [] };
  const remote = { ...base, expenses: [expense('new', 1200)] };
  assert.ok(mergeHouseholdData(base, local, remote).conflicts.includes('household:category'));
});
