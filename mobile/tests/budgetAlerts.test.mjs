import assert from 'node:assert/strict';
import test from 'node:test';
import { crossedSpendThresholds, thresholdsCrossedByBudgetChange } from '../budgetAlerts.mjs';

test('alerts when spending crosses 80 percent', () => {
  assert.deepEqual(crossedSpendThresholds(7900, 8000, 10000), [80]);
});

test('does not report overspending when spending reaches exactly budget', () => {
  assert.deepEqual(crossedSpendThresholds(9900, 10000, 10000), []);
});

test('reports both thresholds when one expense crosses 80 percent and overspends', () => {
  assert.deepEqual(crossedSpendThresholds(7500, 11000, 10000), [80, 100]);
});

test('reports only overspending when 80 percent was crossed earlier', () => {
  assert.deepEqual(crossedSpendThresholds(8500, 10100, 10000), [100]);
});

test('alerts when lowering a budget moves existing spending across 80 percent', () => {
  assert.deepEqual(thresholdsCrossedByBudgetChange(850, 10000, 1000), [80]);
});

test('alerts when lowering a budget makes existing spending overspent', () => {
  assert.deepEqual(thresholdsCrossedByBudgetChange(850, 1000, 800), [100]);
});

test('does not report new thresholds when a budget is raised or unchanged', () => {
  assert.deepEqual(thresholdsCrossedByBudgetChange(850, 800, 1000), []);
  assert.deepEqual(thresholdsCrossedByBudgetChange(850, 1000, 1000), []);
});
