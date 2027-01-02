import { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isValidGtin, suggestItem, type ReceiptItem } from './receiptItems.mjs';

export type ReviewItem = ReceiptItem & { id: string; categoryId: string; price: string; needsReview: boolean; lookupInfo?: string };
type Category = { id: string; name: string };
type Props = {
  merchant: string; items: ReviewItem[]; categories: Category[];
  onChange: (items: ReviewItem[]) => void; onAdd: () => void; onSingle: () => void;
  onAllocate: () => void; onSave: () => void; totalCents: number;
  onSuggest: (item: ReviewItem) => Partial<ReviewItem>;
};


export function ReceiptReview({ merchant, items, categories, onChange, onAdd, onSingle, onAllocate, onSave, totalCents, onSuggest }: Props) {
  const [lookingUp, setLookingUp] = useState<string | null>(null);
  const [lookupResults, setLookupResults] = useState<Record<string, string>>({});
  const sum = items.reduce((n, item) => n + (Number.isFinite(Number(item.price.replace(',', '.'))) ? Math.round(Number(item.price.replace(',', '.')) * 100) : 0), 0);
  const update = (id: string, patch: Partial<ReviewItem>) => onChange(items.map((item) => item.id === id ? { ...item, ...patch } : item));
  const search = (item: ReviewItem) => {
    const query = [merchant, item.name, item.productNumber].filter(Boolean).join(' ');
    Alert.alert('Search product information?', 'This opens your browser and shares the store, item description and product number with Google Search.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Search', onPress: () => { void Linking.openURL('https://www.google.com/search?q=' + encodeURIComponent(query)).catch(() => Alert.alert('Could not open browser')); } },
    ]);
  };
  const lookup = (item: ReviewItem) => Alert.alert('Look up barcode?', 'This sends only the barcode to Open Food Facts. Results may be incomplete or incorrect.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Look up', onPress: () => { void (async () => {
      setLookingUp(item.id);
      try {
        const response = await fetch('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(item.productNumber) + '.json?fields=product_name,brands,categories');
        if (!response.ok) throw new Error('lookup failed');
        const result = await response.json() as { status?: number; product?: { product_name?: string; brands?: string; categories?: string } };
        const product = result.product;
        const info = result.status === 1 && product?.product_name
          ? [product.product_name, product.brands, product.categories].filter(Boolean).join(' · ')
          : 'No matching food product found. Try the store search.';
        setLookupResults((previous) => ({ ...previous, [JSON.stringify([item.id, item.name, item.productNumber])]: info }));
      } catch { setLookupResults((previous) => ({ ...previous, [JSON.stringify([item.id, item.name, item.productNumber])]: 'Lookup unavailable. Try again or use store search.' })); }
      finally { setLookingUp(null); }
    })(); } },
  ]);
  const findFoodMatches = (item: ReviewItem) => Alert.alert('Find possible food matches?', 'This shares the item description with Open Food Facts. Results are suggestions and may not match your purchase.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Search', onPress: () => { void (async () => {
      setLookingUp(item.id);
      try {
        const response = await fetch('https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&action=process&json=1&page_size=3&fields=product_name,brands,categories&search_terms=' + encodeURIComponent(item.name));
        if (!response.ok) throw new Error('lookup failed');
        const result = await response.json() as { products?: { product_name?: string; brands?: string; categories?: string }[] };
        const matches = (result.products ?? []).filter((product) => product.product_name).map((product) => [product.product_name, product.brands, product.categories].filter(Boolean).join(' · '));
        setLookupResults((previous) => ({ ...previous, [JSON.stringify([item.id, item.name, item.productNumber])]: matches.length ? 'Possible matches, unverified:\n' + matches.join('\n') : 'No food matches found. Try the store search.' }));
      } catch { setLookupResults((previous) => ({ ...previous, [JSON.stringify([item.id, item.name, item.productNumber])]: 'Lookup unavailable. Try the store search.' })); }
      finally { setLookingUp(null); }
    })(); } },
  ]);
  return <View style={styles.section}>
    <Text style={styles.heading}>Review receipt items</Text>
    <Text style={styles.caption}>Check descriptions, prices and categories before saving. Unclear items need a category.</Text>
    {items.map((item, index) => {
      const info = suggestItem(merchant, item, categories).info;
      return <View key={item.id} style={styles.card}>
        <View style={styles.row}><Text style={styles.heading}>Item {index + 1}</Text>
          <Pressable accessibilityRole="button" onPress={() => onChange(items.filter((entry) => entry.id !== item.id))}><Text style={styles.link}>Remove</Text></Pressable></View>
        <Text style={styles.label}>DESCRIPTION</Text>
        <TextInput style={styles.input} value={item.name} onChangeText={(name) => update(item.id, { name, lookupInfo: undefined, categoryId: '', needsReview: true })} placeholder="Item name" />
        <Text style={styles.label}>PRODUCT NUMBER (OPTIONAL)</Text>
        <TextInput style={styles.input} value={item.productNumber} onChangeText={(productNumber) => update(item.id, { productNumber, lookupInfo: undefined, categoryId: '', needsReview: true })} placeholder="SKU or barcode" />
        <Text style={styles.label}>PRICE</Text>
        <TextInput style={styles.input} value={item.price} onChangeText={(price) => update(item.id, { price })} keyboardType="decimal-pad" />
        <Text style={styles.label}>ITEM INFORMATION</Text>
        <Text style={styles.caption}>{lookupResults[JSON.stringify([item.id, item.name, item.productNumber])] || item.lookupInfo || info}</Text>
        <View style={styles.wrap}>
          <Pressable onPress={() => search(item)}><Text style={styles.link}>Search store and item</Text></Pressable>
          <Pressable disabled={!item.name.trim() || lookingUp !== null} onPress={() => findFoodMatches(item)}><Text style={styles.link}>Find food matches</Text></Pressable>
          {item.needsReview && <Pressable onPress={() => update(item.id, onSuggest(item))}><Text style={styles.link}>Suggest category</Text></Pressable>}
          {isValidGtin(item.productNumber) && <Pressable disabled={lookingUp !== null} onPress={() => lookup(item)}><Text style={styles.link}>{lookingUp === item.id ? 'Looking up…' : 'Look up barcode'}</Text></Pressable>}
        </View>
        <Text style={styles.label}>{item.needsReview ? 'NEEDS REVIEW · CONFIRM CATEGORY' : 'CATEGORY · VERIFY'}</Text>
        <View style={styles.wrap}>{categories.map((category) => <Pressable key={category.id} accessibilityRole="button" accessibilityState={{ selected: item.categoryId === category.id }} onPress={() => update(item.id, { categoryId: category.id, needsReview: false })} style={[styles.chip, item.categoryId === category.id && styles.active]}><Text style={styles.link}>{category.name}</Text></Pressable>)}</View>
      </View>;
    })}
    <Pressable onPress={onAdd}><Text style={styles.link}>+ Add missing item</Text></Pressable>
    <Text style={styles.caption}>Items total {(sum / 100).toFixed(2)} · Receipt total {(totalCents / 100).toFixed(2)}</Text>
    {sum !== totalCents && <View><Text style={styles.caption}>Check tax, discounts and missing items. You can distribute the difference proportionally.</Text>
      <Pressable onPress={onAllocate}><Text style={styles.link}>Distribute difference</Text></Pressable></View>}
    <Pressable style={styles.save} onPress={onSave}><Text style={styles.saveText}>Save reviewed expenses</Text></Pressable>
    <Pressable onPress={onSingle}><Text style={styles.link}>Use one category for entire receipt</Text></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 12, marginTop: 16 },
  heading: { fontSize: 19, fontWeight: '700', color: '#182742' },
  caption: { fontSize: 15, color: '#536580', lineHeight: 21 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 15, gap: 9, borderWidth: 1, borderColor: '#DCE4EF' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { color: '#536580', fontSize: 12, fontWeight: '700', marginTop: 5 },
  input: { borderWidth: 1, borderColor: '#DCE4EF', borderRadius: 9, padding: 10, fontSize: 16, color: '#182742' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  chip: { borderWidth: 1, borderColor: '#DCE4EF', borderRadius: 10, padding: 8 },
  active: { backgroundColor: '#DFF4F1', borderColor: '#087E81' },
  link: { fontSize: 15, fontWeight: '700', color: '#087E81', paddingVertical: 4 },
  save: { backgroundColor: '#087E81', borderRadius: 12, padding: 15, alignItems: 'center' },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
