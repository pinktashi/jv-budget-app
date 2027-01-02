import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type Category = { id: string; name: string; budgetCents: number; color: string };
type Expense = { categoryId: string; amountCents: number; date: string; monthKey?: string };
type Budget = { monthKey: string; categoryId: string; budgetCents: number };
type Props = { categories: Category[]; expenses: Expense[]; budgets: Budget[]; month: string };
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const monthOf = (expense: Expense) => expense.monthKey || expense.date.slice(0, 7);
const ink = '#182742', muted = '#536580', teal = '#087E81', line = '#DCE4EF';

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return <View style={styles.track}><View style={[styles.fill, { backgroundColor: color, width: (Math.min(1, Math.max(0, value / Math.max(1, max))) * 100 + '%') as '100%' }]} /></View>;
}

export function BudgetDashboard({ categories, expenses, budgets, month }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const current = useMemo(() => expenses.filter((expense) => monthOf(expense) === month), [expenses, month]);
  const rows = categories.map((category) => ({ ...category, spent: current.filter((item) => item.categoryId === category.id).reduce((sum, item) => sum + item.amountCents, 0) }));
  const totalBudget = categories.reduce((sum, item) => sum + item.budgetCents, 0);
  const totalSpent = current.reduce((sum, item) => sum + item.amountCents, 0);
  const category = rows.find((item) => item.id === selected) ?? rows[0];
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(month + '-01T12:00:00');
    date.setMonth(date.getMonth() - (5 - index));
    const key = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
    return { key, label: date.toLocaleDateString('en-US', { month: 'short' }),
      budget: budgets.filter((item) => item.monthKey === key && (!category || item.categoryId === category.id)).reduce((sum, item) => sum + item.budgetCents, 0),
      spent: expenses.filter((item) => monthOf(item) === key && (!category || item.categoryId === category.id)).reduce((sum, item) => sum + item.amountCents, 0) };
  });
  const maxHistory = Math.max(1, ...months.map((item) => Math.max(item.budget, item.spent)));
  const day = new Date().getDate();
  const weeks = Array.from({ length: Math.ceil(day / 7) }, (_, index) => {
    const end = Math.min(day, (index + 1) * 7);
    const start = index * 7 + 1;
    const spent = current.filter((item) => {
      const date = new Date(item.date);
      return date.getDate() >= start && date.getDate() <= end;
    }).reduce((sum, item) => sum + item.amountCents, 0);
    return { label: start + '–' + end, spent };
  });
  const maxWeek = Math.max(1, ...weeks.map((item) => item.spent));
  return <View style={styles.section}>
    <View style={styles.hero}>
      <Text style={styles.heroLabel}>MONTHLY PROGRESS</Text>
      <Text style={styles.heroAmount}>{money(totalSpent)}</Text>
      <Text style={styles.heroSub}>Spent of {money(totalBudget)} planned</Text>
      <View style={styles.heroTrack}><View style={[styles.heroFill, { width: (Math.min(1, totalSpent / Math.max(1, totalBudget)) * 100 + '%') as '100%' }]} /></View>
      <Text style={styles.heroSub}>{money(Math.abs(totalBudget - totalSpent))} {totalSpent > totalBudget ? 'over budget' : 'remaining'}</Text>
    </View>
    <View style={styles.card}>
      <Text style={styles.title}>Spending by category</Text>
      <Text style={styles.caption}>Current month · spent versus budget</Text>
      {!rows.length && <Text style={styles.caption}>Add categories to see your breakdown.</Text>}
      {rows.map((item) => <View key={item.id} style={styles.rowBlock}>
        <View style={styles.between}><Text style={styles.name}>{item.name}</Text><Text style={styles.caption}>{money(item.spent)} / {money(item.budgetCents)}</Text></View>
        <Bar value={item.spent} max={item.budgetCents} color={item.spent > item.budgetCents ? '#C05D42' : item.color} />
        <Text style={styles.caption}>{Math.round(item.spent / Math.max(1, item.budgetCents) * 100)}% used</Text>
      </View>)}
    </View>
    <View style={styles.card}>
      <Text style={styles.title}>Category history</Text>
      <Text style={styles.caption}>Select a category to compare months.</Text>
      <View style={styles.chips}>{categories.map((item) => <Pressable key={item.id} onPress={() => setSelected(item.id)} style={[styles.chip, category?.id === item.id && styles.active]}><Text style={styles.name}>{item.name}</Text></Pressable>)}</View>
      {category && <><View style={styles.legend}><Text style={styles.caption}>● Spent</Text><Text style={[styles.caption, { color: '#AAB9CF' }]}>● Budget</Text></View>
        <View style={styles.columns}>{months.map((item) => <View key={item.key} style={styles.column}>
          <View style={styles.pair}><View style={[styles.columnBar, { height: Math.max(2, item.budget / maxHistory * 105), backgroundColor: '#AAB9CF' }]} /><View style={[styles.columnBar, { height: Math.max(2, item.spent / maxHistory * 105), backgroundColor: teal }]} /></View>
          <Text style={styles.caption}>{item.label}</Text>
        </View>)}</View><Text style={styles.caption}>Months without a saved budget may be incomplete.</Text></>}
    </View>
    <View style={styles.card}>
      <Text style={styles.title}>Spending pace</Text>
      <Text style={styles.caption}>This month by week through today</Text>
      {weeks.map((week) => <View key={week.label} style={styles.rowBlock}><View style={styles.between}><Text style={styles.name}>Days {week.label}</Text><Text style={styles.caption}>{money(week.spent)}</Text></View><Bar value={week.spent} max={maxWeek} color={teal} /></View>)}
      <Ionicons name="trending-up-outline" size={22} color={teal} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 14, marginTop: 8 },
  hero: { backgroundColor: '#20375D', borderRadius: 22, padding: 20, gap: 7 },
  heroLabel: { color: '#C4D5ED', fontSize: 13, fontWeight: '700', letterSpacing: 1 },
  heroAmount: { color: '#fff', fontSize: 34, fontWeight: '700' },
  heroSub: { color: '#D8E5F8', fontSize: 15 },
  heroTrack: { height: 9, backgroundColor: '#486186', borderRadius: 8, overflow: 'hidden', marginVertical: 6 },
  heroFill: { height: 9, backgroundColor: '#65D6C6', borderRadius: 8 },
  card: { backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: line, padding: 16, gap: 9 },
  title: { fontSize: 19, color: ink, fontWeight: '700' },
  name: { fontSize: 15, color: ink, fontWeight: '700' },
  caption: { fontSize: 13, color: muted },
  rowBlock: { gap: 6, marginTop: 8 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  track: { height: 9, borderRadius: 8, backgroundColor: '#E8EEF6', overflow: 'hidden' },
  fill: { height: 9, borderRadius: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { padding: 8, borderWidth: 1, borderColor: line, borderRadius: 10 },
  active: { backgroundColor: '#DFF4F1', borderColor: teal },
  legend: { flexDirection: 'row', gap: 12, marginTop: 7 },
  columns: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end', height: 135 },
  column: { alignItems: 'center', flex: 1, gap: 4 },
  pair: { flexDirection: 'row', gap: 3, alignItems: 'flex-end' },
  columnBar: { width: 12, borderRadius: 4 },
});
