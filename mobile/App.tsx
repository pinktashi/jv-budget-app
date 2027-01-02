import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView as SystemSafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as SQLite from 'expo-sqlite';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { confirmSignIn, getCurrentUser, signIn, signOut } from 'aws-amplify/auth';
import { crossedSpendThresholds, thresholdsCrossedByBudgetChange } from './budgetAlerts.mjs';
import { AuthScreen } from './AuthScreen';
import { awsBackend } from './awsBackend';
import { HouseholdSyncConflictError, syncHouseholdData } from './s3Sync';
import { mergeHouseholdData } from './householdSync.mjs';
import { parseReceiptText } from './receiptParser.mjs';
import { allocateDifference, extractReceiptItems, itemKey, suggestItem } from './receiptItems.mjs';
import { ReceiptReview, type ReviewItem } from './ReceiptReview';
import { BudgetDashboard } from './BudgetDashboard';
import { AppTour } from './AppTour';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import {
  AppState,
  Alert,
  Image,
  Modal,
  Switch,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type Screen = 'dashboard' | 'home' | 'budgets' | 'receipt' | 'notifications' | 'settings';
type Category = { id: string; name: string; budgetCents: number; color: string };
type Expense = {
  id: string;
  merchant: string;
  note: string;
  categoryId: string;
  amountCents: number;
  date: string;
  monthKey?: string;
  receiptUri?: string | null;
};
type MonthlyBudget = { id: string; monthKey: string; categoryId: string; budgetCents: number };
type BudgetAlert = {
  id: string;
  categoryId: string;
  kind: 'threshold' | 'overspent';
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};
type AppData = {
  categories: Category[];
  expenses: Expense[];
  alerts: BudgetAlert[];
  monthlyBudgets: MonthlyBudget[];
  appTitle: string;
  householdName: string;
  resetId?: string;
};

const palette = {
  ink: '#182742',
  muted: '#536580',
  canvas: '#F3F6FB',
  card: '#FFFFFF',
  line: '#DCE4EF',
  green: '#087E81',
  greenWash: '#DFF4F1',
  coral: '#C05D42',
  coralWash: '#FFF0E8',
  gold: '#B77A18',
  blue: '#5269BD',
};

type IconName = ComponentProps<typeof Ionicons>['name'];
function categoryIcon(name: string): IconName {
  const text = name.toLowerCase();
  if (/grocer|market|food|shop/.test(text)) return 'basket-outline';
  if (/din|restaurant|coffee|cafe/.test(text)) return 'restaurant-outline';
  if (/transport|car|fuel|travel|gas/.test(text)) return 'car-outline';
  if (/home|rent|bill|utilit/.test(text)) return 'home-outline';
  if (/health|medical|fitness/.test(text)) return 'heart-outline';
  return 'pricetag-outline';
}

const demoData: AppData = {
  appTitle: 'JV BUDGET',
  householdName: 'Oak family household',
  categories: [
    { id: 'groceries', name: 'Groceries', budgetCents: 90000, color: palette.green },
    { id: 'dining', name: 'Dining out', budgetCents: 35000, color: palette.coral },
    { id: 'transport', name: 'Transport', budgetCents: 20000, color: palette.blue },
    { id: 'home', name: 'Home & bills', budgetCents: 145000, color: palette.gold },
  ],
  expenses: [
    { id: 'e1', merchant: 'Fresh Market', note: 'Weekly groceries', categoryId: 'groceries', amountCents: 8640, date: 'Today' },
    { id: 'e2', merchant: 'Green Bowl', note: 'Dinner with family', categoryId: 'dining', amountCents: 7415, date: 'Yesterday' },
    { id: 'e3', merchant: 'City Transit', note: 'Monthly pass', categoryId: 'transport', amountCents: 5600, date: 'Dec 26' },
  ],
  alerts: [
    { id: 'demo-groceries-80', categoryId: 'groceries', kind: 'threshold', title: 'Groceries reached 80%', message: 'You’ve used 82% of this month’s grocery budget.', createdAt: '2026-12-30T09:15:00.000Z', readAt: null },
    { id: 'demo-dining-100', categoryId: 'dining', kind: 'overspent', title: 'Dining out is over budget', message: 'Dining out is $35.40 above its monthly budget.', createdAt: '2026-12-29T18:30:00.000Z', readAt: '2026-12-29T19:00:00.000Z' },
  ],
  monthlyBudgets: [],
};

const demoSpent: Record<string, number> = {
  groceries: 74200,
  dining: 38540,
  transport: 8600,
  home: 98600,
};

const history = [
  { month: 'Oct', spent: 2840, budget: 3600 },
  { month: 'Nov', spent: 2920, budget: 3800 },
  { month: 'Dec', spent: 2199, budget: 2900 },
];

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
function createBudgetAlert(category: Category, budgetCents: number, spentCents: number, threshold: 80 | 100, createdAt: string): BudgetAlert {
  return {
    id: `${currentMonthKey()}-${category.id}-${threshold}`,
    categoryId: category.id,
    kind: threshold === 100 ? 'overspent' : 'threshold',
    title: threshold === 100 ? `${category.name} is over budget` : `${category.name} reached 80%`,
    message: threshold === 100
      ? `${category.name} is ${money(spentCents - budgetCents)} above its monthly budget.`
      : `You’ve used ${Math.floor(spentCents / budgetCents * 100)}% of this month’s ${category.name.toLowerCase()} budget.`,
    createdAt,
    readAt: null,
  };
}
const uid = () => `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const isPreview = Platform.OS === 'web' && new URLSearchParams(window.location.search).get('preview') === '1';
const previewScreen = Platform.OS === 'web'
  ? new URLSearchParams(window.location.search).get('screen')
  : null;
const initialScreen: Screen = previewScreen === 'dashboard' || previewScreen === 'budgets' || previewScreen === 'receipt' || previewScreen === 'notifications' || previewScreen === 'settings' ? previewScreen : 'home';
const emptyData: AppData = { categories: [], expenses: [], alerts: [], monthlyBudgets: [], appTitle: 'JV BUDGET', householdName: 'My household' };
const currentMonthKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
function withCurrentMonthBudgets(data: AppData): AppData {
  const monthKey = currentMonthKey();
  const present = new Set(data.monthlyBudgets.filter((item) => item.monthKey === monthKey).map((item) => item.categoryId));
  const missing = data.categories.filter((category) => !present.has(category.id));
  if (!missing.length) return data;
  return {
    ...data,
    monthlyBudgets: [...data.monthlyBudgets, ...missing.map((category) => ({
      id: `${monthKey}:${category.id}`,
      monthKey,
      categoryId: category.id,
      budgetCents: category.budgetCents,
    }))],
  };
}
function parseSyncBaseline(raw: string | null): AppData | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<AppData>;
    const hasIds = (items: unknown[]): boolean => items.every((item) => item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string');
    if (!Array.isArray(value.categories) || !Array.isArray(value.expenses) || !Array.isArray(value.alerts)) return null;
    if (!hasIds(value.categories) || !hasIds(value.expenses) || !hasIds(value.alerts)) return null;
    if (value.monthlyBudgets !== undefined && (!Array.isArray(value.monthlyBudgets) || !hasIds(value.monthlyBudgets))) return null;
    return {
      ...emptyData,
      ...value,
      categories: value.categories,
      expenses: value.expenses,
      alerts: value.alerts,
      monthlyBudgets: value.monthlyBudgets ?? [],
      appTitle: value.appTitle || emptyData.appTitle,
      householdName: value.householdName || emptyData.householdName,
    };
  } catch {
    return null;
  }
}
const monthDisplay = (preview: boolean, short = false) => {
  const month = preview ? new Date(2026, 11, 1) : new Date();
  return month.toLocaleDateString('en-US', short ? { month: 'short', year: 'numeric' } : { month: 'long', year: 'numeric' }).toUpperCase();
};
const dateText = (value: string) => {
  if (value === 'Today' || value === 'Yesterday' || !value.includes('T')) return value;
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
async function getDatabase() {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync('jv-budget-local.db');
  }
  const db = await databasePromise;
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      budget_cents INTEGER NOT NULL,
      color TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY NOT NULL,
      merchant TEXT NOT NULL,
      note TEXT NOT NULL,
      category_id TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      date TEXT NOT NULL,
      month_key TEXT NOT NULL DEFAULT '',
      receipt_uri TEXT
    );
    CREATE TABLE IF NOT EXISTS budget_alerts (
      id TEXT PRIMARY KEY NOT NULL,
      category_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );
    CREATE TABLE IF NOT EXISTS monthly_budgets (
      id TEXT PRIMARY KEY NOT NULL,
      month_key TEXT NOT NULL,
      category_id TEXT NOT NULL,
      budget_cents INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS household_settings (
      id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
      app_title TEXT NOT NULL,
      household_name TEXT NOT NULL,
      reset_id TEXT NOT NULL DEFAULT ''
    );
  `);
  const settingsColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(household_settings)');
  if (!settingsColumns.some((column) => column.name === 'reset_id')) await db.execAsync("ALTER TABLE household_settings ADD COLUMN reset_id TEXT NOT NULL DEFAULT ''");
  const expenseColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(expenses)');
  if (!expenseColumns.some((column) => column.name === 'month_key')) {
    await db.execAsync("ALTER TABLE expenses ADD COLUMN month_key TEXT NOT NULL DEFAULT ''");
  }
  if (!expenseColumns.some((column) => column.name === 'receipt_uri')) {
    await db.execAsync('ALTER TABLE expenses ADD COLUMN receipt_uri TEXT');
  }
  return db;
}

async function loadLocalData(): Promise<AppData> {
  if (Platform.OS === 'web') {
    const raw = window.localStorage.getItem('jv-budget-local-v1');
    if (!raw) return emptyData;
    const parsed = JSON.parse(raw) as Partial<AppData>;
    return {
      ...emptyData,
      ...parsed,
      categories: parsed.categories ?? [],
      expenses: parsed.expenses ?? [],
      alerts: parsed.alerts ?? [],
      monthlyBudgets: parsed.monthlyBudgets ?? [],
      appTitle: parsed.appTitle || emptyData.appTitle,
      householdName: parsed.householdName || emptyData.householdName,
    };
  }
  const db = await getDatabase();
  const categories = await db.getAllAsync<Category>(
    'SELECT id, name, budget_cents AS budgetCents, color FROM categories ORDER BY name',
  );
  const expenses = await db.getAllAsync<Expense>(
    'SELECT id, merchant, note, category_id AS categoryId, amount_cents AS amountCents, date, month_key AS monthKey, receipt_uri AS receiptUri FROM expenses ORDER BY rowid DESC',
  );
  const alerts = await db.getAllAsync<BudgetAlert>(
    'SELECT id, category_id AS categoryId, kind, title, message, created_at AS createdAt, read_at AS readAt FROM budget_alerts ORDER BY created_at DESC',
  );
  const settings = await db.getFirstAsync<{ appTitle: string; householdName: string; resetId: string }>(
    'SELECT app_title AS appTitle, household_name AS householdName, reset_id AS resetId FROM household_settings WHERE id = 1',
  );
  const monthlyBudgets = await db.getAllAsync<MonthlyBudget>(
    'SELECT id, month_key AS monthKey, category_id AS categoryId, budget_cents AS budgetCents FROM monthly_budgets ORDER BY month_key',
  );
  return { ...emptyData, categories, expenses, alerts, monthlyBudgets, ...settings };
}

async function saveLocalData(data: AppData) {
  if (Platform.OS === 'web') {
    window.localStorage.setItem('jv-budget-local-v1', JSON.stringify(data));
    return;
  }
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM categories; DELETE FROM expenses; DELETE FROM budget_alerts; DELETE FROM monthly_budgets;');
    for (const category of data.categories) {
      await db.runAsync(
        'INSERT OR REPLACE INTO categories (id, name, budget_cents, color) VALUES (?, ?, ?, ?)',
        category.id,
        category.name,
        category.budgetCents,
        category.color,
      );
    }
    for (const expense of data.expenses) {
      await db.runAsync(
        'INSERT OR REPLACE INTO expenses (id, merchant, note, category_id, amount_cents, date, month_key, receipt_uri) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        expense.id,
        expense.merchant,
        expense.note,
        expense.categoryId,
        expense.amountCents,
        expense.date,
        expense.monthKey ?? '',
        expense.receiptUri ?? null,
      );
    }
    for (const alert of data.alerts) {
      await db.runAsync(
        'INSERT OR REPLACE INTO budget_alerts (id, category_id, kind, title, message, created_at, read_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        alert.id,
        alert.categoryId,
        alert.kind,
        alert.title,
        alert.message,
        alert.createdAt,
        alert.readAt,
      );
    }
    for (const budget of data.monthlyBudgets) {
      await db.runAsync(
        'INSERT OR REPLACE INTO monthly_budgets (id, month_key, category_id, budget_cents) VALUES (?, ?, ?, ?)',
        budget.id,
        budget.monthKey,
        budget.categoryId,
        budget.budgetCents,
      );
    }
    await db.runAsync(
      'INSERT OR REPLACE INTO household_settings (id, app_title, household_name, reset_id) VALUES (1, ?, ?, ?)',
      data.appTitle,
      data.householdName,
      data.resetId ?? '',
    );
  });
}

function categorySpent(data: AppData, categoryId: string, preview: boolean) {
  if (preview) return demoSpent[categoryId] ?? 0;
  const month = currentMonthKey();
  return data.expenses
    .filter((expense) => expense.categoryId === categoryId && (expense.monthKey || expense.date.slice(0, 7)) === month)
    .reduce((sum, expense) => sum + expense.amountCents, 0);
}

function BudgetApp({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [data, setData] = useState<AppData>(isPreview ? demoData : emptyData);
  const [ready, setReady] = useState(isPreview);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const dataRef = useRef(data);
  const receiptScanSequence = useRef(0);
  const [retrySync, setRetrySync] = useState(0);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [tourEnabled, setTourEnabled] = useState(true);
  const [tourVisible, setTourVisible] = useState(false);
  const [expenseDraft, setExpenseDraft] = useState({ merchant: '', amount: '', note: '', categoryId: '' });
  const [merchant, setMerchant] = useState(isPreview && initialScreen === 'receipt' ? 'Fresh Market' : '');
  const [amount, setAmount] = useState(isPreview && initialScreen === 'receipt' ? '86.40' : '');
  const [note, setNote] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(isPreview && initialScreen === 'receipt' ? 'groceries' : '');
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [receiptScanMessage, setReceiptScanMessage] = useState('');
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [reviewItems, setReviewItems] = useState<ReviewItem[] | null>(null);
  const learnedItems = useRef<Record<string, string>>({});
  const [newCategory, setNewCategory] = useState('');
  const [newBudget, setNewBudget] = useState('');
  const [editingBudgets, setEditingBudgets] = useState<Record<string, string>>({});
  const [titleDraft, setTitleDraft] = useState(data.appTitle);
  const [householdDraft, setHouseholdDraft] = useState(data.householdName);
  const [syncState, setSyncState] = useState(Platform.OS === 'web' && !isPreview
    ? 'Household sync is available in the iOS and Android app.'
    : 'Syncing household…');
  const syncQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (isPreview) return;
    void AsyncStorage.multiGet(['jv-tour-enabled']).then((pairs) => {
      const values = Object.fromEntries(pairs);
      const enabled = values['jv-tour-enabled'] !== 'false';
      setTourEnabled(enabled);
      if (enabled) setTourVisible(true);
    }).catch(() => undefined);
  }, []);

  function closeTour() {
    setTourVisible(false);
  }

  function changeTourEnabled(enabled: boolean) {
    setTourEnabled(enabled);
    if (!isPreview) void AsyncStorage.setItem('jv-tour-enabled', String(enabled));
  }

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    if (isPreview) return;
    loadLocalData().then((value) => {
      const nextData = withCurrentMonthBudgets(value);
      setData(nextData);
      setTitleDraft(nextData.appTitle);
      setHouseholdDraft(nextData.householdName);
      setReady(true);
    }).catch((error: unknown) => {
      console.error('Could not load local budget data', error);
      setStorageError('Saved budget data could not be opened. Changes will not be saved on this device.');
      setLoadFailed(true);
      setReady(true);
    });
  }, []);

  function queueLocalSave(snapshot: AppData) {
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(async () => {
        if (JSON.stringify(dataRef.current) !== JSON.stringify(snapshot)) return;
        await saveLocalData(snapshot);
      })
      .catch((error: unknown) => {
        console.error('Could not save local budget data', error);
        setStorageError('Changes could not be saved on this device.');
      });
    return saveQueue.current;
  }

  useEffect(() => {
    if (!ready || isPreview || loadFailed) return;
    void queueLocalSave(data);
  }, [data, ready, loadFailed]);

  useEffect(() => {
    if (!ready || isPreview || Platform.OS === 'web' || loadFailed || !awsBackend.isConfigured) return;
    const snapshot: AppData = {
      ...data,
      expenses: data.expenses.map(({ receiptUri: _devicePhoto, ...expense }) => expense),
    };
    const preserveDevicePhotos = (next: AppData, local = data): AppData => ({
      ...next,
      expenses: next.expenses.map((expense) => ({
        ...expense,
        receiptUri: local.expenses.find((item) => item.id === expense.id)?.receiptUri ?? null,
      })),
    });
    const timer = setTimeout(() => {
      syncQueue.current = syncQueue.current.catch(() => undefined).then(async () => {
        setSyncState('Syncing household…');
        const baselineKey = `jv-budget-sync-baseline:${awsBackend.householdId}`;
        const raw = Platform.OS === 'web' ? window.localStorage.getItem(baselineKey) : await AsyncStorage.getItem(baselineKey);
        const baseline = parseSyncBaseline(raw);
        if (raw && !baseline) {
          if (Platform.OS === 'web') window.localStorage.removeItem(baselineKey);
          else await AsyncStorage.removeItem(baselineKey);
        }
        try {
          const result = await syncHouseholdData(snapshot, baseline);
          const latestData = dataRef.current;
          const latestSnapshot: AppData = {
            ...latestData,
            expenses: latestData.expenses.map(({ receiptUri: _devicePhoto, ...expense }) => expense),
          };
          const mergedLatest = JSON.stringify(latestSnapshot) === JSON.stringify(snapshot)
            ? { data: result.data, conflicts: [] as string[] }
            : mergeHouseholdData(snapshot, latestSnapshot, result.data);
          if (mergedLatest.conflicts.length) {
            setSyncState('Your latest edits are saved locally and will sync after conflict review.');
          } else {
            const nextData = preserveDevicePhotos(mergedLatest.data, latestData);
            if (JSON.stringify(nextData) !== JSON.stringify(latestData)) {
              dataRef.current = nextData;
              setData(nextData);
              await queueLocalSave(nextData);
            }
            setSyncState('Household synced');
            setLastSynced(new Date());
          }
          const serialized = JSON.stringify(result.baselineData);
          if (Platform.OS === 'web') window.localStorage.setItem(baselineKey, serialized);
          else await AsyncStorage.setItem(baselineKey, serialized);
        } catch (error) {
          console.error('Household sync failed', error);
          if (error instanceof HouseholdSyncConflictError) {
            setSyncState('Household has simultaneous edits. Review this device before syncing again.');
            const sharedCopy = error.remoteData;
            const baselineKey = `jv-budget-sync-baseline:${awsBackend.householdId}`;
            if (error.conflicts.some((conflict) => conflict.startsWith('household:'))) {
              setSyncState('A household reset or category deletion needs review. Your local copy is preserved.');
            }
            Alert.alert('Household changes need review', `${error.conflicts.length} item(s) changed on more than one device. Choose which copy to keep for the conflicting edits.`, [
              { text: 'Use shared copy', onPress: () => {
                void (async () => {
                  const currentLocal = dataRef.current;
                  const currentSnapshot: AppData = {
                    ...currentLocal,
                    expenses: currentLocal.expenses.map(({ receiptUri: _devicePhoto, ...expense }) => expense),
                  };
                  const merged = mergeHouseholdData(baseline, currentSnapshot, sharedCopy);
                  const nextData = preserveDevicePhotos(error.conflicts.some((conflict) => conflict.startsWith('household:')) ? sharedCopy : merged.data, currentLocal);
                  const serialized = JSON.stringify(sharedCopy);
                  if (Platform.OS === 'web') window.localStorage.setItem(baselineKey, serialized);
                  else await AsyncStorage.setItem(baselineKey, serialized);
                  dataRef.current = nextData;
                  setData(nextData);
                  await queueLocalSave(nextData);
                })().catch(() => setSyncState('Could not apply the shared copy. Your local data is still saved.'));
              } },
              ...(error.conflicts.some((conflict) => conflict.startsWith('household:')) ? [] : [{ text: 'Keep this device copy', onPress: () => {
                void (async () => {
                  const currentLocal = dataRef.current;
                  const currentSnapshot: AppData = {
                    ...currentLocal,
                    expenses: currentLocal.expenses.map(({ receiptUri: _devicePhoto, ...expense }) => expense),
                  };
                  const serialized = JSON.stringify(sharedCopy);
                  if (Platform.OS === 'web') window.localStorage.setItem(baselineKey, serialized);
                  else await AsyncStorage.setItem(baselineKey, serialized);
                  const result = await syncHouseholdData(currentSnapshot, sharedCopy);
                  const nextData = preserveDevicePhotos(result.data, currentLocal);
                  dataRef.current = nextData;
                  setData(nextData);
                  await queueLocalSave(nextData);
                  const nextBaseline = JSON.stringify(result.baselineData);
                  if (Platform.OS === 'web') window.localStorage.setItem(baselineKey, nextBaseline);
                  else await AsyncStorage.setItem(baselineKey, nextBaseline);
                  setSyncState('Household synced');
            setLastSynced(new Date());
                })().catch(() => setSyncState('Could not resolve the conflict. Your local copy is still saved.'));
              } }]),
            ]);
          } else {
            setSyncState(error instanceof Error ? error.message : 'Household sync failed. Your changes remain saved on this device.');
          }
        }
      });
    }, 900);
    return () => clearTimeout(timer);
  }, [data, ready, loadFailed, retrySync]);

  useEffect(() => {
    if (isPreview) return;
    const unsubscribeNetwork = NetInfo.addEventListener((state) => {
      if (state.isConnected) setRetrySync((value) => value + 1);
    });
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') setRetrySync((value) => value + 1);
    }, 120000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setData((current) => withCurrentMonthBudgets(current));
        setRetrySync((value) => value + 1);
      }
    });
    return () => { clearInterval(poll); unsubscribeNetwork(); appState.remove(); };
  }, []);

  const spentByCategory = useMemo(
    () => Object.fromEntries(data.categories.map((category) => [category.id, categorySpent(data, category.id, isPreview)])),
    [data],
  );
  const totalBudget = data.categories.reduce((sum, category) => sum + category.budgetCents, 0);
  const totalSpent = data.categories.reduce((sum, category) => sum + (spentByCategory[category.id] ?? 0), 0);
  const totalLeft = totalBudget - totalSpent;
  const chartHistory = useMemo(() => {
    const monthKeys = Array.from({ length: 6 }, (_, index) => {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - (5 - index));
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    });
    return monthKeys.map((monthKey) => {
      const budget = data.monthlyBudgets.filter((item) => item.monthKey === monthKey).reduce((sum, item) => sum + item.budgetCents, 0);
      const spent = data.expenses.filter((item) => (item.monthKey || item.date.slice(0, 7)) === monthKey).reduce((sum, item) => sum + item.amountCents, 0);
      const date = new Date(`${monthKey}-01T12:00:00`);
      return { monthKey, month: date.toLocaleDateString('en-US', { month: 'short' }), spent, budget };
    }).filter((item) => item.budget > 0);
  }, [data.monthlyBudgets, data.expenses]);
  const unreadAlerts = data.alerts.filter((alert) => !alert.readAt).length;
  const thresholdCategories = data.categories.filter((category) => {
    const budget = category.budgetCents;
    return budget > 0 && (spentByCategory[category.id] ?? 0) / budget >= 0.8;
  });

  async function chooseReceipt() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
    });
    if (result.canceled) return;
    const uri = result.assets[0]?.uri ?? null;
    setReceiptUri(uri);
    setReviewItems(null);
    setMerchant(isPreview ? 'Fresh Market' : '');
    setAmount(isPreview ? '86.40' : '');
    setNote('');
    setSelectedCategory(data.categories[0]?.id ?? '');
    if (uri && !isPreview) void scanReceipt(uri);
  }

  async function takeReceiptPhoto() {
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (result.canceled) return;
    const uri = result.assets[0]?.uri ?? null;
    setReceiptUri(uri);
    setReviewItems(null);
    setMerchant('');
    setAmount('');
    setNote('');
    setSelectedCategory(data.categories[0]?.id ?? '');
    if (uri && !isPreview) void scanReceipt(uri);
  }

  async function scanReceipt(uri: string) {
    if (Platform.OS === 'web') return;
    const scanSequence = ++receiptScanSequence.current;
    setScanningReceipt(true);
    setReceiptScanMessage('Reading receipt on this device…');
    try {
      const result = await TextRecognition.recognize(uri);
      if (scanSequence !== receiptScanSequence.current) return;
      const parsed = parseReceiptText(result.text ?? '');
      const extracted = extractReceiptItems(result.text ?? '');
      let learned: Record<string, string> = {};
      try { learned = JSON.parse((await AsyncStorage.getItem('jv-budget-item-categories-v1')) || '{}') as Record<string, string>; } catch { /* Suggestions work without saved preferences. */ }
      if (scanSequence !== receiptScanSequence.current) return;
      learnedItems.current = learned;
      const store = parsed.merchant || '';
      setReviewItems(extracted.map((item) => {
        const suggestion = suggestItem(store, item, data.categories, learned);
        return { ...item, id: uid(), price: (item.amountCents / 100).toFixed(2), categoryId: suggestion.categoryId, needsReview: suggestion.uncertain };
      }));
      if (parsed.merchant) setMerchant(parsed.merchant);
      if (parsed.amountCents !== null) setAmount((parsed.amountCents / 100).toFixed(2));
      setReceiptScanMessage(parsed.merchant || parsed.amountCents !== null
        ? 'Receipt text was read on this device. Check every field before saving.'
        : 'No merchant or total found. Enter the details manually.');
    } catch {
      if (scanSequence === receiptScanSequence.current) {
        setReceiptScanMessage('Could not read this photo. Enter the details manually.');
      }
    } finally {
      if (scanSequence === receiptScanSequence.current) setScanningReceipt(false);
    }
  }

  async function saveExpense() {
    const amountCents = Math.round(Number(amount.replace(',', '.')) * 100);
    if (!merchant.trim() || !Number.isSafeInteger(amountCents) || amountCents <= 0 || !data.categories.some((category) => category.id === selectedCategory)) {
      Alert.alert('Check the expense', 'Add a merchant, amount, and category before saving.');
      return;
    }
    const createdAt = new Date().toISOString();
    const category = data.categories.find((item) => item.id === selectedCategory);
    const before = category ? categorySpent(data, selectedCategory, false) : 0;
    const after = before + amountCents;
    const existingAlertIds = new Set(data.alerts.map((alert) => alert.id));
    const newAlerts: BudgetAlert[] = category && category.budgetCents > 0
      ? crossedSpendThresholds(before, after, category.budgetCents)
        .map((threshold) => createBudgetAlert(category, category.budgetCents, after, threshold, createdAt))
        .filter((alert) => !existingAlertIds.has(alert.id))
      : [];
    const next: AppData = {
      ...data,
      expenses: [
        {
          id: uid(),
          merchant: merchant.trim(),
          note: note.trim(),
          categoryId: selectedCategory,
          amountCents,
          date: createdAt,
          monthKey: currentMonthKey(),
          receiptUri,
        },
        ...data.expenses,
      ],
      alerts: [...newAlerts, ...data.alerts],
    };
    setData(next);
    setReceiptUri(null);
    setMerchant('');
    setAmount('');
    setNote('');
    setScreen('home');
  }

  function saveReviewedReceipt() {
    const total = Math.round(Number(amount.replace(',', '.')) * 100);
    const rows = (reviewItems ?? []).map((item) => ({ ...item, cents: Math.round(Number(item.price.replace(',', '.')) * 100) }));
    if (!merchant.trim() || !Number.isSafeInteger(total) || total <= 0 || !rows.length
      || rows.some((item) => !item.name.trim() || !Number.isSafeInteger(item.cents) || item.cents <= 0
        || item.needsReview || !data.categories.some((category) => category.id === item.categoryId))) {
      Alert.alert('Check receipt items', 'Enter a merchant, total, item prices and confirm each category.');
      return;
    }
    if (rows.reduce((sum, item) => sum + item.cents, 0) !== total) {
      Alert.alert('Totals do not match', 'Correct the items or distribute the difference before saving.');
      return;
    }
    const createdAt = new Date().toISOString();
    const additions: Expense[] = [];
    const newAlerts: BudgetAlert[] = [];
    for (const category of data.categories) {
      const matching = rows.filter((item) => item.categoryId === category.id);
      if (!matching.length) continue;
      const cents = matching.reduce((sum, item) => sum + item.cents, 0);
      const before = categorySpent(data, category.id, false);
      additions.push({
        id: uid(), merchant: merchant.trim(), categoryId: category.id, amountCents: cents,
        note: matching.map((item) => item.name + (item.productNumber ? ' [' + item.productNumber + ']' : '') + ' $' + (item.cents / 100).toFixed(2)).join('; '),
        date: createdAt, monthKey: currentMonthKey(), receiptUri,
      });
      if (category.budgetCents > 0) {
        newAlerts.push(...crossedSpendThresholds(before, before + cents, category.budgetCents)
          .map((threshold) => createBudgetAlert(category, category.budgetCents, before + cents, threshold, createdAt))
          .filter((alert) => !data.alerts.some((existing) => existing.id === alert.id)));
      }
    }
    const learned = { ...learnedItems.current };
    for (const item of rows) learned[itemKey(merchant, item.name, item.productNumber)] = item.categoryId;
    learnedItems.current = learned;
    if (!isPreview) void AsyncStorage.setItem('jv-budget-item-categories-v1', JSON.stringify(learned)).catch(() => undefined);
    setData({ ...data, expenses: [...additions, ...data.expenses], alerts: [...newAlerts, ...data.alerts] });
    setReviewItems(null); setReceiptUri(null); setMerchant(''); setAmount(''); setNote(''); setScreen('home');
  }

  function distributeReceiptDifference() {
    const total = Math.round(Number(amount.replace(',', '.')) * 100);
    const rows = reviewItems ?? [];
    const allocated = allocateDifference(rows.map((item) => Math.round(Number(item.price.replace(',', '.')) * 100)), total);
    if (!allocated || allocated.some((value) => value <= 0)) {
      Alert.alert('Cannot distribute', 'Enter positive item prices and a valid receipt total.');
      return;
    }
    Alert.alert('Distribute difference?', 'The difference will be spread proportionally across all items. Check the adjusted prices before saving.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Distribute', onPress: () => setReviewItems(rows.map((item, index) => ({ ...item, price: (allocated[index] / 100).toFixed(2) }))) },
    ]);
  }

  function addCategory() {
    const budget = Math.round(Number(newBudget.replace(',', '.')) * 100);
    if (!newCategory.trim() || !Number.isFinite(budget) || budget <= 0) return;
    const colors = [palette.green, palette.coral, palette.blue, palette.gold];
    const id = uid();
    const monthKey = currentMonthKey();
    setData((current) => ({
      ...current,
      categories: [
        ...current.categories,
        { id, name: newCategory.trim(), budgetCents: budget, color: colors[current.categories.length % colors.length] },
      ],
      monthlyBudgets: [...current.monthlyBudgets, { id: `${monthKey}:${id}`, monthKey, categoryId: id, budgetCents: budget }],
    }));
    setNewCategory('');
    setNewBudget('');
  }

  function deleteCategory(category: Category) {
    const count = data.expenses.filter((expense) => expense.categoryId === category.id).length;
    Alert.alert('Delete ' + category.name + '?', 'This removes the category, its ' + count + ' expenses, monthly budgets and alerts from the shared household across all months.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete category', style: 'destructive', onPress: () => {
        setData((current) => ({ ...current,
          categories: current.categories.filter((item) => item.id !== category.id),
          expenses: current.expenses.filter((item) => item.categoryId !== category.id),
          monthlyBudgets: current.monthlyBudgets.filter((item) => item.categoryId !== category.id),
          alerts: current.alerts.filter((item) => item.categoryId !== category.id),
        }));
        setExpandedCategory(null);
      } },
    ]);
  }

  function resetHouseholdBudget() {
    Alert.alert('Clear all budget data?', 'This deletes all categories, budgets, expenses and alerts for every household phone after sync. Your app and household names remain.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear all data', style: 'destructive', onPress: () => {
        setData((current) => ({ ...current, categories: [], expenses: [], monthlyBudgets: [], alerts: [], resetId: uid() }));
        learnedItems.current = {};
        void AsyncStorage.removeItem('jv-budget-item-categories-v1');
        setEditingBudgets({}); setCategoryNames({}); setExpandedCategory(null); setScreen('home');
      } },
    ]);
  }

  function openExpense(expense: Expense) {
    setEditingExpense(expense);
    setExpenseDraft({ merchant: expense.merchant, amount: (expense.amountCents / 100).toFixed(2), note: expense.note, categoryId: expense.categoryId });
  }

  function saveEditedExpense() {
    if (!editingExpense) return;
    const cents = Math.round(Number(expenseDraft.amount.replace(',', '.')) * 100);
    if (!expenseDraft.merchant.trim() || !Number.isSafeInteger(cents) || cents <= 0 || !data.categories.some((item) => item.id === expenseDraft.categoryId)) {
      Alert.alert('Check expense', 'Enter a merchant, positive amount and category.'); return;
    }
    setData((current) => {
      const updated = { ...editingExpense, merchant: expenseDraft.merchant.trim(), note: expenseDraft.note.trim(), amountCents: cents, categoryId: expenseDraft.categoryId };
      const without = { ...current, expenses: current.expenses.filter((item) => item.id !== updated.id) };
      const category = current.categories.find((item) => item.id === updated.categoryId);
      if (!category || !current.expenses.some((item) => item.id === updated.id)) return current;
      const before = categorySpent(without, category.id, false);
      const isCurrent = (updated.monthKey || updated.date.slice(0, 7)) === currentMonthKey();
      const alerts = isCurrent && category.budgetCents > 0
        ? crossedSpendThresholds(before, before + cents, category.budgetCents)
          .map((threshold) => createBudgetAlert(category, category.budgetCents, before + cents, threshold, new Date().toISOString()))
          .filter((alert) => !current.alerts.some((existing) => existing.id === alert.id)) : [];
      return { ...current, expenses: current.expenses.map((item) => item.id === updated.id ? updated : item), alerts: [...alerts, ...current.alerts] };
    });
    setEditingExpense(null);
  }

  function deleteExpense(expense: Expense) {
    Alert.alert('Delete expense?', expense.merchant + ' · ' + money(expense.amountCents) + ' will be removed from the household.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        setData((current) => ({ ...current, expenses: current.expenses.filter((item) => item.id !== expense.id) }));
        setEditingExpense(null);
      } },
    ]);
  }

  function updateBudget(category: Category) {
    const cents = Math.round(Number((editingBudgets[category.id] ?? `${category.budgetCents / 100}`).replace(',', '.')) * 100);
    const name = (categoryNames[category.id] ?? category.name).trim();
    if (!Number.isSafeInteger(cents) || cents <= 0 || !name) { Alert.alert('Check category', 'Enter a name and positive budget.'); return; }
    if (data.categories.some((item) => item.id !== category.id && item.name.toLowerCase() === name.toLowerCase())) {
      Alert.alert('Category already exists', 'Choose a different name.'); return;
    }
    setData((current) => {
      const existingCategory = current.categories.find((item) => item.id === category.id);
      if (!existingCategory) return current;
      const spent = categorySpent(current, category.id, isPreview);
      const crossedThresholds = thresholdsCrossedByBudgetChange(spent, existingCategory.budgetCents, cents);
      const alertIds = new Set(current.alerts.map((alert) => alert.id));
      const createdAt = new Date().toISOString();
      const newAlerts = crossedThresholds
        .map((threshold) => createBudgetAlert({ ...existingCategory, budgetCents: cents }, cents, spent, threshold, createdAt))
        .filter((alert) => !alertIds.has(alert.id));
      return {
        ...current,
        categories: current.categories.map((item) => item.id === category.id ? { ...item, name, budgetCents: cents } : item),
        monthlyBudgets: [
          ...current.monthlyBudgets.filter((item) => item.id !== `${currentMonthKey()}:${category.id}`),
          { id: `${currentMonthKey()}:${category.id}`, monthKey: currentMonthKey(), categoryId: category.id, budgetCents: cents },
        ],
        alerts: [...newAlerts, ...current.alerts],
      };
    });
    setEditingBudgets((current) => ({ ...current, [category.id]: (cents / 100).toFixed(2) }));
  }

  function markAllAlertsRead() {
    const readAt = new Date().toISOString();
    setData((current) => ({
      ...current,
      alerts: current.alerts.map((alert) => alert.readAt ? alert : { ...alert, readAt }),
    }));
  }

  function saveSettings() {
    const appTitle = titleDraft.trim();
    const householdName = householdDraft.trim();
    if (!appTitle || !householdName) {
      Alert.alert('Add both names', 'The app title and household name can’t be blank.');
      return;
    }
    setData((current) => ({ ...current, appTitle, householdName }));
    setTitleDraft(appTitle);
    setHouseholdDraft(householdName);
  }

  if (!ready) {
    return <View style={styles.loading}><Text style={styles.loadingText}>Opening your household budget…</Text></View>;
  }

  const greeting = 'Overview';
  return (
    <View style={styles.safeArea}>
      <View style={styles.phone}>
        <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
          <View style={styles.topline}>
            <View style={styles.headerTitleBlock}>
              <Text style={styles.eyebrow} numberOfLines={1}>{data.appTitle}</Text>
              <Text style={styles.greeting}>{screen === 'dashboard' ? 'Dashboard' : screen === 'receipt' ? 'Add expense' : screen === 'budgets' ? 'Monthly budgets' : screen === 'notifications' ? 'Notifications' : screen === 'settings' ? 'Household settings' : greeting}</Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={`Open notifications, ${unreadAlerts} unread`} onPress={() => setScreen('notifications')} style={styles.bellButton}>
                <Ionicons name="notifications-outline" size={23} color={palette.ink} />
                {unreadAlerts > 0 && <View style={styles.bellBadge}><Text style={styles.bellBadgeText}>{unreadAlerts}</Text></View>}
              </Pressable>
            </View>
          </View>
          <View style={styles.householdLine}>
            <Ionicons name="people-outline" size={17} color={palette.muted} />
            <Text style={styles.householdName}>{data.householdName}</Text>
          </View>
          {storageError && <Text accessibilityRole="alert" style={styles.storageWarning}>{storageError}</Text>}

          {screen === 'home' && (
            <>
              <View style={styles.hero}>
                <View style={styles.heroTop}>
                  <Text style={styles.heroLabel}>{totalLeft >= 0 ? 'Available this month' : 'Over budget'}</Text>
                  <View style={styles.monthPill}><Text style={styles.monthPillText}>{monthDisplay(isPreview, true)}</Text></View>
                </View>
                <Text style={styles.heroAmount}>{totalLeft < 0 ? '−' : ''}{money(Math.abs(totalLeft))}</Text>
                <Text style={styles.heroSub}>of {money(totalBudget)} planned</Text>
                <View style={styles.heroTrack}>
                  <View style={[styles.heroProgress, { width: `${totalBudget ? Math.min(100, totalSpent / totalBudget * 100) : 0}%` }]} />
                </View>
                <View style={styles.heroStats}>
                  <View><Text style={styles.statLabel}>Spent</Text><Text style={styles.statValue}>{money(totalSpent)}</Text></View>
                  <View style={styles.statDivider} />
                  <View><Text style={styles.statLabel}>Budget used</Text><Text style={styles.statValue}>{totalBudget ? `${Math.round(totalSpent / totalBudget * 100)}%` : '0%'}</Text></View>
                  <Ionicons name="wallet-outline" size={28} color="#A9C8E6" style={styles.heroWallet} />
                </View>
              </View>

              {thresholdCategories.length > 0 && (
                <View style={styles.alertCard}>
                  <View style={styles.alertIcon}><Ionicons name="alert-circle-outline" size={23} color="#A64D37" /></View>
                  <View style={styles.alertCopy}>
                    <Text style={styles.alertTitle}>{thresholdCategories[0].name} {((spentByCategory[thresholdCategories[0].id] ?? 0) >= thresholdCategories[0].budgetCents) ? 'is over budget' : `is at ${Math.floor((spentByCategory[thresholdCategories[0].id] ?? 0) / thresholdCategories[0].budgetCents * 100)}% of budget`}</Text>
                    <Text style={styles.alertSub}>You’ve spent {money(spentByCategory[thresholdCategories[0].id] ?? 0)} of {money(thresholdCategories[0].budgetCents)}.</Text>
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel="View all notifications" onPress={() => setScreen('notifications')}><Text style={styles.alertChevron}>›</Text></Pressable>
                </View>
              )}

              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>This month</Text>
                <Pressable onPress={() => setScreen('budgets')}><Text style={styles.linkText}>See budgets</Text></Pressable>
              </View>
              {data.categories.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>Start with a monthly budget</Text>
                  <Text style={styles.emptyText}>Create categories to track this device’s monthly budget and expenses.</Text>
                  <PrimaryButton label="Set up budgets" onPress={() => setScreen('budgets')} />
                </View>
              ) : (
                <View style={styles.categoryCard}>
                  {data.categories.map((category, index) => {
                    const spent = spentByCategory[category.id] ?? 0;
                    const percent = category.budgetCents ? spent / category.budgetCents : 0;
                    const nearLimit = percent >= 0.8;
                    return (
                      <View key={category.id} style={[styles.categoryRow, index === data.categories.length - 1 && styles.noBorder]}>
                        <View style={[styles.categoryIcon, { backgroundColor: `${category.color}19` }]}><Ionicons name={categoryIcon(category.name)} size={24} color={category.color} /></View>
                        <View style={styles.categoryMain}>
                          <View style={styles.categoryTitleRow}><Text style={styles.categoryName}>{category.name}</Text><Text style={[styles.categoryPercent, nearLimit && styles.warningText]}>{Math.round(percent * 100)}%</Text></View>
                          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.min(percent, 1) * 100}%`, backgroundColor: nearLimit ? palette.coral : category.color }]} /></View>
                          <Text style={styles.categoryMeta}>{money(spent)} spent <Text style={styles.metaDot}>·</Text> {category.budgetCents >= spent ? `${money(category.budgetCents - spent)} left` : `${money(spent - category.budgetCents)} over`}</Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {(isPreview || chartHistory.length > 0) && <>
                <View style={styles.sectionHeading}>
                  <Text style={styles.sectionTitle}>Spend over time</Text>
                  <Text style={styles.sectionNote}>{isPreview ? 'sample data' : 'monthly totals'}</Text>
                </View>
                <View style={styles.chartCard}>
                  <View style={styles.chartLegend}><Legend color={palette.green} label="Spent" /><Legend color="#DCE7DE" label="Budget" /></View>
                  <View style={styles.chartBars}>
                    {(isPreview ? history : chartHistory).map((item, index, list) => (
                      <View key={item.month} style={styles.chartColumn}>
                        <View style={styles.barPair}>
                          <View style={[styles.barBudget, { height: Math.max(8, item.budget / Math.max(...(isPreview ? history : chartHistory).map((entry) => Math.max(entry.budget, entry.spent)), 1) * 88) }]} />
                          <View style={[styles.barSpent, { height: Math.max(8, item.spent / Math.max(...(isPreview ? history : chartHistory).map((entry) => Math.max(entry.budget, entry.spent)), 1) * 88) }]} />
                        </View>
                        <Text style={[styles.chartMonth, index === list.length - 1 && styles.chartMonthCurrent]}>{item.month}</Text>
                        <Text style={styles.chartAmount}>{money(isPreview ? item.spent * 100 : item.spent)}</Text>
                      </View>
                    ))}
                  </View>
                  <Text style={styles.chartCaption}>{isPreview ? 'Fictional sample history for this preview.' : 'Budget records begin when this feature is installed; older budgets cannot be reconstructed.'}</Text>
                </View>
              </>}
              {!isPreview && data.categories.length > 0 && chartHistory.length === 0 && <View style={styles.chartCard}><Text style={styles.emptyTitle}>Your monthly history starts here</Text><Text style={styles.chartCaption}>As you set budgets and record expenses, this chart will compare each month. Past budgets can’t be reconstructed from current totals.</Text></View>}

              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>Recent expenses</Text>
                    <Text style={styles.sectionNote}>{isPreview ? 'Sample household' : 'This device'}</Text>
              </View>
              <View style={styles.recentCard}>
                {(isPreview ? demoData.expenses : data.expenses).slice(0, 3).map((expense, index, list) => {
                  const category = data.categories.find((item) => item.id === expense.categoryId);
                  return <View key={expense.id} style={[styles.expenseRow, index === list.length - 1 && styles.noBorder]}>
                    <View style={[styles.expenseIcon, { backgroundColor: `${category?.color ?? palette.green}19` }]}><Ionicons name={categoryIcon(category?.name ?? '')} size={21} color={category?.color ?? palette.green} /></View>
                    <View style={styles.expenseMain}><Text style={styles.expenseMerchant}>{expense.merchant}</Text><Text style={styles.expenseMeta}>{category?.name ?? 'Uncategorized'} · {dateText(expense.date)}</Text></View>
                    <Text style={styles.expenseAmount}>−{money(expense.amountCents)}</Text>
                  </View>;
                })}
                {!data.expenses.length && <Text style={styles.noExpenses}>Your saved expenses will appear here.</Text>}
              </View>
            </>
          )}

          {screen === 'dashboard' && <BudgetDashboard categories={data.categories} expenses={data.expenses}
            budgets={data.monthlyBudgets} month={currentMonthKey()} />}

          {screen === 'budgets' && (
            <>
              <View style={styles.monthSummary}>
                <View><Text style={styles.monthSummaryLabel}>TOTAL MONTHLY PLAN</Text><Text style={styles.monthSummaryAmount}>{money(totalBudget)}</Text></View>
                <View style={styles.monthBadge}><Text style={styles.monthBadgeText}>{monthDisplay(isPreview).split(' ')[0]}</Text></View>
              </View>
              <Text style={styles.formSectionTitle}>Categories</Text>
              {data.categories.map((category) => {
                const spent = spentByCategory[category.id] ?? 0;
                return <View key={category.id} style={styles.budgetEditCard}>
                  <View style={styles.budgetEditHeader}>
                    <View style={[styles.budgetCategoryIcon, { backgroundColor: `${category.color}19` }]}><Ionicons name={categoryIcon(category.name)} size={22} color={category.color} /></View>
                    <View style={styles.budgetEditMain}>
                      <Text style={styles.budgetEditName}>{category.name}</Text>
                      <Text style={styles.budgetEditSpent}>{money(spent)} spent this month</Text>
                    </View>
                  </View>
                  <Field label="CATEGORY NAME" value={categoryNames[category.id] ?? category.name} placeholder="Category name"
                    onChangeText={(name) => setCategoryNames((current) => ({ ...current, [category.id]: name }))} />
                  <View style={styles.budgetControls}>
                    <View style={styles.budgetInputWrap}><Text style={styles.currencySymbol}>$</Text><TextInput
                      accessibilityLabel={`${category.name} monthly budget`}
                      keyboardType="decimal-pad"
                      value={editingBudgets[category.id] ?? (category.budgetCents / 100).toFixed(2)}
                      onChangeText={(value) => setEditingBudgets((current) => ({ ...current, [category.id]: value }))}
                      style={styles.budgetInput}
                    /></View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Save ${category.name} budget`} style={styles.saveBudgetButton} onPress={() => updateBudget(category)}><Text style={styles.saveBudgetText}>Save</Text></Pressable>
                  </View>
                  <View style={styles.manageActions}>
                    <Pressable onPress={() => setExpandedCategory(expandedCategory === category.id ? null : category.id)}><Text style={styles.linkText}>{expandedCategory === category.id ? 'Hide expenses' : 'Manage expenses'}</Text></Pressable>
                    <Pressable onPress={() => deleteCategory(category)}><Text style={styles.dangerText}>Delete category</Text></Pressable>
                  </View>
                  {expandedCategory === category.id && <View>
                    {data.expenses.filter((expense) => expense.categoryId === category.id).map((expense) => <Pressable key={expense.id} style={styles.expenseManageRow} onPress={() => openExpense(expense)}>
                      <View style={styles.expenseMain}><Text style={styles.expenseMerchant}>{expense.merchant}</Text><Text style={styles.expenseMeta}>{dateText(expense.date)} · {money(expense.amountCents)}</Text></View>
                      <Ionicons name="create-outline" size={21} color={palette.green} />
                    </Pressable>)}
                    {!data.expenses.some((expense) => expense.categoryId === category.id) && <Text style={styles.chartCaption}>No expenses in this category.</Text>}
                  </View>}
                </View>;
              })}
              <Text style={styles.formSectionTitle}>Add a category</Text>
              <View style={styles.addCategoryCard}>
                <TextInput placeholder="Category name" placeholderTextColor="#9AA69F" value={newCategory} onChangeText={setNewCategory} style={styles.textField} />
                <View style={styles.addBudgetRow}>
                  <View style={[styles.textField, styles.amountField]}><Text style={styles.currencySymbol}>$</Text><TextInput placeholder="Monthly amount" placeholderTextColor="#9AA69F" keyboardType="decimal-pad" value={newBudget} onChangeText={setNewBudget} style={styles.amountEntry} /></View>
                  <PrimaryButton label="Add" onPress={addCategory} compact />
                </View>
              </View>
              <View style={styles.tipCard}><Text style={styles.tipIcon}>✦</Text><Text style={styles.tipCopy}>Edit a category name or budget and tap Save. Manage expenses to edit or delete individual entries.</Text></View>
            </>
          )}

          {screen === 'notifications' && (
            <>
              <View style={styles.inboxSummary}>
                <View style={styles.inboxCountCircle}><Text style={styles.inboxCountText}>{unreadAlerts}</Text></View>
                <View style={styles.inboxSummaryCopy}><Text style={styles.inboxSummaryTitle}>{unreadAlerts === 1 ? '1 unread update' : `${unreadAlerts} unread updates`}</Text><Text style={styles.inboxSummarySub}>Budget alerts for the household</Text></View>
                {unreadAlerts > 0 && <Pressable accessibilityRole="button" onPress={markAllAlertsRead}><Text style={styles.linkText}>Mark read</Text></Pressable>}
              </View>
              <Text style={styles.formSectionTitle}>Recent notifications</Text>
              {data.alerts.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>You’re all caught up</Text>
                  <Text style={styles.emptyText}>When a category reaches 80% or goes over budget, the update will appear here.</Text>
                </View>
              ) : (
                <View style={styles.notificationList}>
                  {[...data.alerts].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((alert, index, alerts) => {
                    const category = data.categories.find((item) => item.id === alert.categoryId);
                    const isUnread = !alert.readAt;
                    return <View key={alert.id} style={[styles.notificationRow, index === alerts.length - 1 && styles.noBorder]}>
                      <View style={[styles.notificationIcon, alert.kind === 'overspent' && styles.notificationIconOver]}><Ionicons name={alert.kind === 'overspent' ? 'alert-circle-outline' : 'trending-up-outline'} size={22} color={alert.kind === 'overspent' ? '#A64D37' : palette.green} /></View>
                      <View style={styles.notificationMain}>
                        <View style={styles.notificationTitleLine}><Text style={styles.notificationTitle}>{alert.title}</Text>{isUnread && <View style={styles.unreadDot} />}</View>
                        <Text style={styles.notificationMessage}>{alert.message}</Text>
                        <Text style={styles.notificationMeta}>{category?.name ?? 'Household budget'} · {dateText(alert.createdAt)}</Text>
                      </View>
                    </View>;
                  })}
                </View>
              )}
            </>
          )}

          {screen === 'settings' && (
            <>
              <View style={styles.formCard}>
                <Field label="APP TITLE" value={titleDraft} placeholder="JV Budget" onChangeText={setTitleDraft} />
                <Field label="HOUSEHOLD NAME" value={householdDraft} placeholder="My household" onChangeText={setHouseholdDraft} />
              </View>
              <PrimaryButton label="Save settings" onPress={saveSettings} />
              <View style={styles.formCard}>
                <View style={styles.manageActions}><Text style={styles.budgetEditName}>Show tour on launch</Text><Switch value={tourEnabled} onValueChange={changeTourEnabled} /></View>
                <Pressable onPress={() => setTourVisible(true)}><Text style={styles.linkText}>Replay app tour</Text></Pressable>
              </View>
              <View style={styles.formCard}>
                <Text style={styles.budgetEditName}>Household sync</Text>
                <Text style={styles.chartCaption}>{syncState}</Text>
                <Text style={styles.chartCaption}>{lastSynced ? 'Last checked ' + lastSynced.toLocaleTimeString() : 'No successful sync in this session yet.'}</Text>
                <Text style={styles.chartCaption}>Changes sync after saving, on foreground and reconnect, and every 2 minutes while open.</Text>
                <Pressable onPress={() => setRetrySync((value) => value + 1)}><Text style={styles.linkText}>Sync now</Text></Pressable>
              </View>
              <View style={styles.formCard}>
                <Text style={styles.budgetEditName}>Start over</Text>
                <Text style={styles.chartCaption}>Clear shared categories, budgets, expenses and alerts for all months.</Text>
                <Pressable onPress={resetHouseholdBudget}><Text style={styles.dangerText}>Clear all budget data</Text></Pressable>
              </View>
              <Text style={styles.privacyFootnote}>{isPreview ? 'Preview changes reset when the page reloads.' : syncState}</Text>
              {!isPreview && <Pressable accessibilityRole="button" onPress={() => { void onSignOut(); }} style={styles.signOutButton}><Text style={styles.linkText}>Sign out</Text></Pressable>}
            </>
          )}

          {screen === 'receipt' && (
            <>
              <View style={styles.scanCard}>
                {receiptUri ? <Image source={{ uri: receiptUri }} style={styles.receiptImage} resizeMode="cover" /> : <View style={styles.cameraCircle}><Ionicons name="scan-outline" size={36} color={palette.green} /></View>}
                <Text style={styles.scanTitle}>{receiptUri ? 'Receipt photo selected' : 'Scan or choose receipt photo'}</Text>
                <Text style={styles.scanSub}>Your photo stays on this device.</Text>
                {(scanningReceipt || receiptScanMessage) && <Text accessibilityLiveRegion="polite" style={styles.chartCaption}>{scanningReceipt ? 'Reading receipt on this device…' : receiptScanMessage}</Text>}
                <View style={styles.photoActions}>
                  <Pressable accessibilityRole="button" onPress={takeReceiptPhoto} style={styles.chooseButton}><Text style={styles.chooseButtonText}>TAKE PHOTO</Text></Pressable>
                  <Pressable accessibilityRole="button" onPress={chooseReceipt} style={[styles.chooseButton, styles.chooseButtonFilled]}><Text style={[styles.chooseButtonText, styles.chooseButtonFilledText]}>CHOOSE PHOTO</Text></Pressable>
                </View>
              </View>
              <View style={styles.reviewHeader}><Text style={styles.formSectionTitle}>Expense details</Text><View style={styles.reviewBadge}><Text style={styles.reviewBadgeText}>CHECK BEFORE SAVING</Text></View></View>
              <View style={styles.formCard}>
                <Field label="STORE OR MERCHANT" value={merchant} placeholder="e.g. Fresh Market" onChangeText={(value) => {
                  setMerchant(value);
                  if (reviewItems) setReviewItems(reviewItems.map((item) => ({ ...item, needsReview: true })));
                }} />
                <Field label="TOTAL" value={amount} placeholder="0.00" keyboardType="decimal-pad" onChangeText={setAmount} money />
                {reviewItems === null && <View style={styles.fieldBlock}>
                  <Text style={styles.fieldLabel}>CATEGORY</Text>
                  <View style={styles.categoryChoices}>{data.categories.map((category) => <Pressable key={category.id} onPress={() => setSelectedCategory(category.id)} style={[styles.categoryChoice, selectedCategory === category.id && styles.categoryChoiceActive]}><View style={[styles.choiceMark, { backgroundColor: category.color }]} /><Text style={[styles.categoryChoiceText, selectedCategory === category.id && styles.categoryChoiceTextActive]}>{category.name}</Text></Pressable>)}</View>
                </View>}
                {reviewItems === null && <Field label="NOTE (OPTIONAL)" value={note} placeholder="What was this for?" onChangeText={setNote} />}
              </View>
              {reviewItems !== null ? <ReceiptReview merchant={merchant} items={reviewItems} categories={data.categories}
                onChange={setReviewItems} onSuggest={(item) => {
                  const suggestion = suggestItem(merchant, item, data.categories, learnedItems.current);
                  return { categoryId: suggestion.categoryId, needsReview: suggestion.uncertain };
                }} onAdd={() => setReviewItems([...reviewItems, { id: uid(), name: '', productNumber: '', amountCents: 0, price: '', categoryId: '', needsReview: true }])}
                onSingle={() => setReviewItems(null)} onAllocate={distributeReceiptDifference} onSave={saveReviewedReceipt}
                totalCents={Math.round(Number(amount.replace(',', '.')) * 100) || 0} />
                : <PrimaryButton label="Save expense" onPress={saveExpense} />}
              <Text style={styles.privacyFootnote}>Budget data is stored on this device.</Text>
            </>
          )}
        </ScrollView>
        <View style={styles.bottomNav}>
          <NavItem label="Overview" icon="grid-outline" active={screen === 'home'} onPress={() => setScreen('home')} />
          <NavItem label="Budgets" icon="pie-chart-outline" active={screen === 'budgets'} onPress={() => setScreen('budgets')} />
          <Pressable accessibilityRole="button" accessibilityLabel="Add receipt" style={styles.addTab} onPress={() => setScreen('receipt')}><Ionicons name="add" size={30} color="#FFFFFF" /></Pressable>
          <NavItem label="Dashboard" icon="bar-chart-outline" active={screen === 'dashboard'} onPress={() => setScreen('dashboard')} />
          <NavItem label="Settings" icon="settings-outline" active={screen === 'settings'} onPress={() => setScreen('settings')} />
        </View>
        <AppTour visible={tourVisible} enabled={tourEnabled} onEnabled={changeTourEnabled} onClose={closeTour} />
        <Modal visible={editingExpense !== null} animationType="slide" onRequestClose={() => setEditingExpense(null)}>
          <SystemSafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
            <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
              <Text style={styles.greeting}>Edit expense</Text>
              <View style={styles.formCard}>
                <Field label="MERCHANT" value={expenseDraft.merchant} placeholder="Merchant" onChangeText={(merchant) => setExpenseDraft((current) => ({ ...current, merchant }))} />
                <Field label="AMOUNT" value={expenseDraft.amount} placeholder="0.00" keyboardType="decimal-pad" money onChangeText={(amount) => setExpenseDraft((current) => ({ ...current, amount }))} />
                <Field label="NOTE" value={expenseDraft.note} placeholder="Description" onChangeText={(note) => setExpenseDraft((current) => ({ ...current, note }))} />
                <View style={styles.fieldBlock}><Text style={styles.fieldLabel}>CATEGORY</Text>
                  <View style={styles.categoryChoices}>{data.categories.map((category) => <Pressable key={category.id} onPress={() => setExpenseDraft((current) => ({ ...current, categoryId: category.id }))}
                    style={[styles.categoryChoice, expenseDraft.categoryId === category.id && styles.categoryChoiceActive]}><Text style={styles.categoryChoiceText}>{category.name}</Text></Pressable>)}</View>
                </View>
              </View>
              <PrimaryButton label="Save expense" onPress={saveEditedExpense} />
              <View style={styles.manageActions}><Pressable onPress={() => setEditingExpense(null)}><Text style={styles.linkText}>Cancel</Text></Pressable>
                <Pressable onPress={() => { if (editingExpense) deleteExpense(editingExpense); }}><Text style={styles.dangerText}>Delete expense</Text></Pressable></View>
            </ScrollView>
          </SystemSafeAreaView>
        </Modal>
      </View>
    </View>
  );
}

function PrimaryButton({ label, onPress, compact = false }: { label: string; onPress: () => void; compact?: boolean }) {
  return <Pressable accessibilityRole="button" style={[styles.primaryButton, compact && styles.primaryButtonCompact]} onPress={onPress}><Text style={styles.primaryButtonText}>{label}</Text>{!compact && <Text style={styles.primaryButtonArrow}>→</Text>}</Pressable>;
}

function NavItem({ label, icon, active, onPress }: { label: string; icon: IconName; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={styles.navItem}><Ionicons name={icon} size={23} color={active ? palette.green : palette.muted} /><Text style={[styles.navLabel, active && styles.navActive]}>{label}</Text></Pressable>;
}

function Legend({ color, label }: { color: string; label: string }) {
  return <View style={styles.legendItem}><View style={[styles.legendSwatch, { backgroundColor: color }]} /><Text style={styles.legendText}>{label}</Text></View>;
}

function Field({ label, value, placeholder, onChangeText, keyboardType, money: isMoney = false }: { label: string; value: string; placeholder: string; onChangeText: (value: string) => void; keyboardType?: 'default' | 'decimal-pad'; money?: boolean }) {
  return <View style={styles.fieldBlock}><Text style={styles.fieldLabel}>{label}</Text><View style={styles.inputLine}>{isMoney && <Text style={styles.inputCurrency}>$</Text>}<TextInput value={value} placeholder={placeholder} placeholderTextColor="#9AA69F" onChangeText={onChangeText} keyboardType={keyboardType} style={[styles.fieldInput, isMoney && styles.moneyInput]} /></View></View>;
}

const styles = StyleSheet.create({
  heroWallet: { marginLeft: 'auto' },
  heroProgress: { height: 7, backgroundColor: '#61D7C5', borderRadius: 6 },
  heroTrack: { height: 7, backgroundColor: '#405779', borderRadius: 6, overflow: 'hidden', marginTop: 20, marginBottom: 16 },
  headerTitleBlock: { flex: 1, marginRight: 12 },
  safeArea: { flex: 1, backgroundColor: palette.canvas },
  phone: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: palette.canvas },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.canvas },
  loadingText: { color: palette.muted, fontSize: 15 },
  page: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 28 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  eyebrow: { color: palette.green, fontSize: 13, letterSpacing: 1.4, fontWeight: '700' },
  greeting: { color: palette.ink, fontSize: 32, fontWeight: '700', marginTop: 3, letterSpacing: -1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DCE9DF', borderWidth: 1, borderColor: '#C8D9CC' },
  avatarText: { fontWeight: '700', fontSize: 15, color: palette.green },
  bellButton: { width: 46, height: 46, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: palette.line, alignItems: 'center', justifyContent: 'center' },
  bellGlyph: { color: palette.green, fontSize: 17, fontWeight: '700' },
  bellBadge: { position: 'absolute', top: -5, right: -5, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderWidth: 1, borderColor: '#FFFFFF' },
  bellBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '700' },
  householdLine: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 6, marginBottom: 21 },
  storageWarning: { color: '#8B4438', backgroundColor: palette.coralWash, borderRadius: 10, padding: 11, marginBottom: 14, fontSize: 12, lineHeight: 17 },
  householdDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.green, marginRight: 8 },
  householdName: { color: palette.muted, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  memberText: { color: '#A1AAA4', fontSize: 11, marginLeft: 8 },
  hero: { backgroundColor: '#20375D', borderRadius: 26, padding: 22, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroLabel: { color: '#DAE8FB', fontSize: 16, fontWeight: '600', flexShrink: 1 },
  monthPill: { backgroundColor: '#354E73', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  monthPillText: { color: '#E5EFFF', fontSize: 12, fontWeight: '700' },
  heroAmount: { color: '#FFFFFF', fontSize: 42, fontWeight: '700', letterSpacing: -1.8, marginTop: 9 },
  heroSub: { color: '#C4D5ED', fontSize: 15, marginTop: 1 },
  heroRule: { height: 1, backgroundColor: '#5A866F', marginTop: 18, marginBottom: 14 },
  heroStats: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  statLabel: { color: '#C4D5ED', fontSize: 13, fontWeight: '500' },
  statValue: { color: '#FFFFFF', fontSize: 19, fontWeight: '700', marginTop: 3 },
  statDivider: { height: 32, width: 1, backgroundColor: '#516788' },
  statIcon: { marginLeft: 'auto', height: 30, width: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: '#477963' },
  statIconText: { color: '#E7F2E9', fontSize: 18 },
  alertCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: palette.coralWash, borderRadius: 16, padding: 14, marginTop: 14 },
  alertIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#FFE0D0', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  alertIconText: { color: '#A64D37', fontWeight: '700', fontSize: 16 },
  alertCopy: { flex: 1 },
  alertTitle: { color: '#793F31', fontWeight: '700', fontSize: 15 },
  alertSub: { color: '#875142', fontSize: 13, marginTop: 3 },
  alertChevron: { color: '#A86E60', fontSize: 20, marginLeft: 8 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 12 },
  sectionTitle: { color: palette.ink, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  linkText: { color: palette.green, fontSize: 14, fontWeight: '700' },
  sectionNote: { color: palette.muted, fontSize: 13 },
  categoryCard: { borderRadius: 21, backgroundColor: palette.card, paddingHorizontal: 16, borderWidth: 1, borderColor: palette.line },
  categoryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: palette.line },
  noBorder: { borderBottomWidth: 0 },
  categoryIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginRight: 13 },
  categoryMark: { width: 9, height: 9, borderRadius: 5 },
  categoryMain: { flex: 1 },
  categoryTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  categoryName: { color: palette.ink, fontSize: 17, fontWeight: '700', flexShrink: 1 },
  categoryPercent: { color: palette.muted, fontSize: 14, fontWeight: '700' },
  warningText: { color: '#C65F46' },
  progressTrack: { height: 7, borderRadius: 5, backgroundColor: '#E7EDF5', overflow: 'hidden', marginTop: 8 },
  progressFill: { height: 7, borderRadius: 5 },
  categoryMeta: { color: palette.muted, fontSize: 13, marginTop: 6 },
  metaDot: { color: '#B2BBB5' },
  chartCard: { backgroundColor: palette.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#EDF0EC' },
  chartLegend: { flexDirection: 'row', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendSwatch: { width: 7, height: 7, borderRadius: 3 },
  legendText: { color: palette.muted, fontSize: 13 },
  chartBars: { height: 132, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end', paddingTop: 15 },
  chartColumn: { alignItems: 'center', flex: 1 },
  barPair: { height: 88, width: 41, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4 },
  barBudget: { width: 15, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: '#DCE7DE', minHeight: 8 },
  barSpent: { width: 15, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: palette.green, minHeight: 8 },
  chartMonth: { color: palette.muted, fontSize: 13, marginTop: 8 },
  chartMonthCurrent: { color: palette.green, fontWeight: '700' },
  chartAmount: { color: palette.ink, fontSize: 12, marginTop: 3, fontWeight: '600' },
  chartCaption: { color: palette.muted, fontSize: 13, marginTop: 10, textAlign: 'center' },
  recentCard: { backgroundColor: palette.card, borderRadius: 21, paddingHorizontal: 16, borderWidth: 1, borderColor: palette.line },
  expenseRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: palette.line },
  expenseIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  expenseIconText: { fontSize: 12, color: palette.green, fontWeight: '700' },
  expenseMain: { flex: 1 },
  expenseMerchant: { color: palette.ink, fontSize: 16, fontWeight: '700' },
  expenseMeta: { color: palette.muted, fontSize: 13, marginTop: 3 },
  expenseAmount: { color: palette.ink, fontSize: 15, fontWeight: '700' },
  noExpenses: { color: palette.muted, fontSize: 12, paddingVertical: 18 },
  emptyCard: { backgroundColor: palette.card, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: palette.line },
  emptyTitle: { color: palette.ink, fontSize: 18, fontWeight: '700' },
  emptyText: { color: palette.muted, fontSize: 15, lineHeight: 22, marginTop: 6, marginBottom: 15 },
  bottomNav: { minHeight: 68, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: palette.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 6 },
  navItem: { alignItems: 'center', justifyContent: 'center', minWidth: 52, minHeight: 56, gap: 3 },
  navIcon: { color: '#9BA69F', fontSize: 18, height: 22 },
  navLabel: { color: palette.muted, fontSize: 12, fontWeight: '500' },
  navActive: { color: palette.green, fontWeight: '700' },
  addTab: { width: 48, height: 48, borderRadius: 17, backgroundColor: palette.green, alignItems: 'center', justifyContent: 'center' },
  addTabPlus: { color: '#FFFFFF', fontSize: 28, fontWeight: '300', lineHeight: 31 },
  introBlock: { marginBottom: 20 },
  introTitle: { color: palette.ink, fontSize: 24, letterSpacing: -0.6, fontWeight: '700' },
  introText: { color: palette.muted, fontSize: 16, lineHeight: 23, marginTop: 6 },
  monthSummary: { backgroundColor: '#20375D', borderRadius: 22, padding: 21, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 23 },
  monthSummaryLabel: { color: '#C4D5ED', fontSize: 14, fontWeight: '600' },
  monthSummaryAmount: { color: '#FFFFFF', fontSize: 30, fontWeight: '700', marginTop: 5 },
  monthBadge: { backgroundColor: '#354E73', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 6 },
  monthBadgeText: { color: '#E5EFFF', fontWeight: '700', fontSize: 12 },
  formSectionTitle: { color: palette.ink, fontSize: 18, fontWeight: '700' },
  manageActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, gap: 8 },
  dangerText: { color: '#A33F32', fontSize: 14, fontWeight: '700', paddingVertical: 6 },
  expenseManageRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: palette.line, paddingVertical: 12 },
  budgetEditCard: { backgroundColor: palette.card, borderRadius: 14, borderWidth: 1, borderColor: '#EDF0EC', padding: 12, marginTop: 9 },
  budgetEditHeader: { flexDirection: 'row', alignItems: 'center' },
  budgetCategoryIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  budgetEditMark: { width: 9, height: 9, borderRadius: 5, marginRight: 9 },
  budgetEditMain: { flex: 1 },
  budgetEditName: { color: palette.ink, fontSize: 16, fontWeight: '700' },
  budgetEditSpent: { color: palette.muted, fontSize: 14, marginTop: 4 },
  budgetControls: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 8 },
  budgetInputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.line, borderRadius: 10, paddingHorizontal: 10, height: 44, width: 120 },
  currencySymbol: { color: '#75847B', fontSize: 11, fontWeight: '600' },
  budgetInput: { color: palette.ink, fontSize: 16, fontWeight: '600', padding: 0, flex: 1, marginLeft: 3 },
  saveBudgetButton: { flex: 1, alignItems: 'center', paddingHorizontal: 6, paddingVertical: 7, backgroundColor: '#F0F5F0', borderRadius: 8 },
  saveBudgetText: { color: palette.green, fontSize: 13, fontWeight: '700' },
  addCategoryCard: { backgroundColor: palette.card, borderRadius: 14, borderWidth: 1, borderColor: '#EDF0EC', padding: 12, marginTop: 9 },
  textField: { borderColor: palette.line, borderWidth: 1, borderRadius: 12, height: 48, paddingHorizontal: 12, color: palette.ink, fontSize: 16 },
  addBudgetRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  amountField: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  amountEntry: { flex: 1, color: palette.ink, fontSize: 12, marginLeft: 4 },
  primaryButton: { minHeight: 48, backgroundColor: palette.green, borderRadius: 13, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 },
  primaryButtonCompact: { minHeight: 42, marginTop: 0, paddingHorizontal: 14, justifyContent: 'center' },
  primaryButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  primaryButtonArrow: { color: '#DDEAE0', fontSize: 18 },
  tipCard: { marginTop: 14, backgroundColor: '#F0F4EF', borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'flex-start' },
  tipIcon: { color: palette.green, fontSize: 15, marginRight: 8 },
  tipCopy: { color: '#75867A', fontSize: 10, lineHeight: 15, flex: 1 },
  inboxSummary: { backgroundColor: '#EAF2EB', borderRadius: 14, padding: 13, flexDirection: 'row', alignItems: 'center', marginBottom: 21 },
  inboxCountCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.green, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  inboxCountText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  inboxSummaryCopy: { flex: 1 },
  inboxSummaryTitle: { color: palette.ink, fontSize: 11, fontWeight: '700' },
  inboxSummarySub: { color: '#7E8D82', fontSize: 9, marginTop: 3 },
  notificationList: { backgroundColor: palette.card, borderRadius: 16, borderWidth: 1, borderColor: '#EDF0EC', paddingHorizontal: 13, marginTop: 9 },
  notificationRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: '#EEF1ED' },
  notificationIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#EAF2EB', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  notificationIconOver: { backgroundColor: palette.coralWash },
  notificationIconText: { color: palette.green, fontSize: 15, fontWeight: '700' },
  notificationIconTextOver: { color: '#B9563E' },
  notificationMain: { flex: 1 },
  notificationTitleLine: { flexDirection: 'row', alignItems: 'center' },
  notificationTitle: { color: palette.ink, fontSize: 16, fontWeight: '700', flex: 1 },
  unreadDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: palette.green, marginLeft: 7 },
  notificationMessage: { color: palette.muted, fontSize: 14, lineHeight: 21, marginTop: 5 },
  notificationMeta: { color: palette.muted, fontSize: 12, marginTop: 7 },
  receiptIntro: { marginBottom: 15 },
  scanCard: { borderWidth: 1, borderColor: '#B9CADA', borderStyle: 'dashed', borderRadius: 22, backgroundColor: '#FFFFFF', minHeight: 194, alignItems: 'center', justifyContent: 'center', padding: 18, marginTop: 4 },
  cameraCircle: { width: 60, height: 60, borderRadius: 20, backgroundColor: palette.greenWash, alignItems: 'center', justifyContent: 'center' },
  cameraGlyph: { color: palette.green, fontSize: 27, lineHeight: 30 },
  scanTitle: { color: palette.ink, fontSize: 17, fontWeight: '700', marginTop: 10 },
  scanSub: { color: palette.muted, fontSize: 14, marginTop: 4, textAlign: 'center' },
  photoActions: { flexDirection: 'row', gap: 8 },
  chooseButton: { borderWidth: 1, borderColor: '#D8E2D9', borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8, marginTop: 12 },
  chooseButtonText: { color: palette.green, fontSize: 13, fontWeight: '700' },
  chooseButtonFilled: { backgroundColor: palette.green, borderColor: palette.green },
  chooseButtonFilledText: { color: '#FFFFFF' },
  receiptImage: { width: 84, height: 67, borderRadius: 7, backgroundColor: '#E8EDE8' },
  sampleReceipt: { width: 134, height: 84, backgroundColor: '#FFFFFF', borderColor: '#E2E5E0', borderWidth: 1, padding: 8, alignItems: 'center', justifyContent: 'center' },
  sampleReceiptTitle: { color: '#49534C', fontSize: 7, letterSpacing: 0.8, fontWeight: '700' },
  sampleReceiptRule: { height: 1, backgroundColor: '#DDE2DC', width: '100%', marginVertical: 5 },
  sampleReceiptText: { color: '#7A827B', fontSize: 6, marginTop: 2 },
  sampleReceiptTotal: { color: '#424B44', fontSize: 7, fontWeight: '700', marginTop: 2 },
  reviewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 9 },
  reviewBadge: { backgroundColor: '#F1F4EF', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7 },
  reviewBadgeText: { color: palette.muted, fontSize: 11, fontWeight: '700' },
  formCard: { backgroundColor: palette.card, borderWidth: 1, borderColor: '#EDF0EC', borderRadius: 15, paddingHorizontal: 13, paddingVertical: 2 },
  fieldBlock: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EEF1ED' },
  fieldLabel: { color: palette.muted, fontSize: 13, fontWeight: '700', marginBottom: 7 },
  inputLine: { flexDirection: 'row', alignItems: 'center' },
  inputCurrency: { color: palette.ink, fontSize: 17, fontWeight: '600', marginRight: 3 },
  fieldInput: { color: palette.ink, fontSize: 17, padding: 0, minHeight: 28, flex: 1 },
  moneyInput: { fontSize: 22, fontWeight: '700' },
  categoryChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  categoryChoice: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: palette.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  categoryChoiceActive: { backgroundColor: '#EDF4EE', borderColor: '#B7CFBE' },
  choiceMark: { width: 6, height: 6, borderRadius: 3 },
  categoryChoiceText: { color: palette.muted, fontSize: 14 },
  categoryChoiceTextActive: { color: palette.green, fontWeight: '700' },
  privacyFootnote: { color: '#97A198', fontSize: 9, textAlign: 'center', marginTop: 13, marginBottom: 8 },
  signOutButton: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 14 },
});

function App() {
  const [authenticated, setAuthenticated] = useState(isPreview);
  const [authReady, setAuthReady] = useState(isPreview || !awsBackend.isConfigured);
  const [newPasswordRequired, setNewPasswordRequired] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (isPreview) return;
    if (!awsBackend.isConfigured) return;
    getCurrentUser().then(() => setAuthenticated(true)).catch(() => setAuthenticated(false)).finally(() => setAuthReady(true));
  }, []);

  if (isPreview && previewScreen === 'signin') {
    return <AuthScreen onSignIn={async () => undefined} onConfirmPassword={async () => undefined} needsNewPassword={false} busy={false} error={null} preview />;
  }

  async function handleSignIn(email: string, password: string) {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const result = await signIn({ username: email, password });
      if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        setNewPasswordRequired(true);
      } else if (result.isSignedIn) {
        setAuthenticated(true);
      } else {
        setAuthError(`Additional sign-in step required: ${result.nextStep.signInStep}. Contact the household administrator.`);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign-in failed. Check your invitation details and try again.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleConfirmPassword(password: string) {
    if (password.length < 12) {
      setAuthError('Choose a password with at least 12 characters.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const result = await confirmSignIn({ challengeResponse: password });
      if (result.isSignedIn) {
        setNewPasswordRequired(false);
        setAuthenticated(true);
      } else {
        setAuthError('Cognito requires another sign-in step. Contact the household administrator.');
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Could not set the permanent password.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    try { await signOut(); } finally { setAuthenticated(false); }
  }

  if (!authReady && !isPreview) {
    return <View style={styles.loading}><Text style={styles.loadingText}>Checking your household invitation…</Text></View>;
  }
  if (!authenticated && !isPreview) {
    return <AuthScreen onSignIn={handleSignIn} onConfirmPassword={handleConfirmPassword} needsNewPassword={newPasswordRequired} busy={authBusy} error={authError} />;
  }
  return <BudgetApp onSignOut={handleSignOut} />;
}

export default function RootApp() {
  return <SafeAreaProvider><SystemSafeAreaView style={styles.safeArea} edges={['top', 'right', 'bottom', 'left']}>
    <StatusBar style="dark" />
    <App />
  </SystemSafeAreaView></SafeAreaProvider>;
}
