const canonical = (value) => {
  if (Array.isArray(value)) return value.map(canonical).sort((a, b) => String(a?.id ?? '').localeCompare(String(b?.id ?? '')));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort()
    .filter((key) => value[key] !== undefined && !(key === 'resetId' && !value[key]))
    .map((key) => [key, canonical(value[key])]));
  return value;
};
const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
const byId = (items) => new Map(items.map((item) => [item.id, item]));

function mergeCollection(name, baseItems, localItems, remoteItems, conflicts) {
  const base = byId(baseItems ?? []);
  const local = byId(localItems ?? []);
  const remote = byId(remoteItems ?? []);
  const ids = new Set([...base.keys(), ...local.keys(), ...remote.keys()]);
  const merged = [];

  for (const id of ids) {
    const baseValue = base.get(id);
    const localValue = local.get(id);
    const remoteValue = remote.get(id);
    const localChanged = !same(baseValue, localValue);
    const remoteChanged = !same(baseValue, remoteValue);

    if (localChanged && remoteChanged && !same(localValue, remoteValue)) {
      if (name === 'alerts') {
        const localRead = localValue?.readAt;
        const remoteRead = remoteValue?.readAt;
        if (localValue && remoteValue && (localRead || remoteRead)) {
          merged.push({ ...remoteValue, readAt: localRead || remoteRead });
          continue;
        }
      }
      conflicts.push(`${name}:${id}`);
      if (remoteValue) merged.push(remoteValue);
      continue;
    }

    const value = localChanged ? localValue : remoteChanged ? remoteValue : baseValue;
    if (value) merged.push(value);
  }

  return merged.sort((left, right) => left.id.localeCompare(right.id));
}

export function emptyHouseholdData() {
  return {
    categories: [],
    expenses: [],
    alerts: [],
    monthlyBudgets: [],
    appTitle: 'JV BUDGET',
    householdName: 'My household',
  };
}

export function mergeHouseholdData(baseData, localData, remoteData) {
  const base = baseData ?? emptyHouseholdData();
  const local = localData ?? emptyHouseholdData();
  const remote = remoteData ?? emptyHouseholdData();
  const conflicts = [];
  const baseReset = base.resetId ?? '';
  const localReset = local.resetId ?? '';
  const remoteReset = remote.resetId ?? '';
  if (remoteReset !== baseReset && localReset !== remoteReset) {
    // A reset is a household boundary. Never merge older records back into it.
    if (!same(local, base)) conflicts.push('household:reset');
    return { data: remote, conflicts };
  }
  if (localReset !== baseReset && remoteReset === baseReset) {
    if (!same(remote, base)) conflicts.push('household:reset');
    return { data: local, conflicts };
  }
  const merged = {
    categories: mergeCollection('categories', base.categories, local.categories, remote.categories, conflicts),
    expenses: mergeCollection('expenses', base.expenses, local.expenses, remote.expenses, conflicts),
    alerts: mergeCollection('alerts', base.alerts, local.alerts, remote.alerts, conflicts),
    monthlyBudgets: mergeCollection('monthlyBudgets', base.monthlyBudgets, local.monthlyBudgets, remote.monthlyBudgets, conflicts),
    appTitle: remote.appTitle,
    householdName: remote.householdName,
    ...(remoteReset ? { resetId: remoteReset } : {}),
  };

  const categoryIds = new Set(merged.categories.map((category) => category.id));
  const knownCategories = new Set([...(base.categories ?? []), ...(local.categories ?? []), ...(remote.categories ?? [])].map((item) => item.id));
  if ([...merged.expenses, ...merged.monthlyBudgets, ...merged.alerts].some((item) => knownCategories.has(item.categoryId) && !categoryIds.has(item.categoryId))) {
    conflicts.push('household:category');
  }

  for (const field of ['appTitle', 'householdName']) {
    const localChanged = local[field] !== base[field];
    const remoteChanged = remote[field] !== base[field];
    if (localChanged && remoteChanged && local[field] !== remote[field]) {
      conflicts.push(`settings:${field}`);
    } else if (localChanged) {
      merged[field] = local[field];
    }
  }

  return { data: merged, conflicts };
}

export function hasHouseholdData(data) {
  return Boolean(data.resetId || data.categories.length || data.expenses.length || data.alerts.length || data.monthlyBudgets.length
    || data.appTitle !== 'JV BUDGET' || data.householdName !== 'My household');
}
