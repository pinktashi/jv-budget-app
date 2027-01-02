import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

type Icon = ComponentProps<typeof Ionicons>['name'];
const steps: { icon: Icon; title: string; body: string; color: string }[] = [
  { icon: 'wallet-outline', title: 'Plan your month', body: 'Set a monthly amount for each category in Budgets. Adjust it whenever your plans change.', color: '#087E81' },
  { icon: 'scan-outline', title: 'Scan a receipt', body: 'Tap + to photograph a receipt. Review suggested items and categories before saving.', color: '#5269BD' },
  { icon: 'bar-chart-outline', title: 'Explore your dashboard', body: 'Compare spending with your plan, explore category history, and see your spending pace.', color: '#B77A18' },
  { icon: 'people-outline', title: 'Stay in sync', body: 'Household changes sync to your private shared storage when online. Check Alerts for budget milestones.', color: '#087E81' },
];

export function AppTour({ visible, enabled, onEnabled, onClose }: { visible: boolean; enabled: boolean; onEnabled: (enabled: boolean) => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [motion] = useState(() => new Animated.Value(1));
  const [reduced, setReduced] = useState(false);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduced); }, []);
  useEffect(() => {
    if (!visible) return;
    motion.setValue(0);
    if (reduced) { motion.setValue(1); return; }
    const animation = Animated.timing(motion, { toValue: 1, duration: 320, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [step, visible, reduced, motion]);
  const close = () => { setStep(0); onClose(); };
  const current = steps[step];
  return <Modal visible={visible} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
    <View style={styles.overlay}><View style={styles.panel}>
      <View style={styles.top}><Text style={styles.kicker}>QUICK TOUR · {step + 1} OF {steps.length}</Text><Pressable onPress={close}><Text style={styles.link}>Skip</Text></Pressable></View>
      <Animated.View style={{ opacity: motion, transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }}>
        <View style={[styles.art, { backgroundColor: current.color + '15' }]}>
          <View style={[styles.halo, { borderColor: current.color + '35' }]}><View style={[styles.icon, { backgroundColor: current.color }]}><Ionicons name={current.icon} size={38} color="#fff" /></View></View>
        </View>
        <Text style={styles.title}>{current.title}</Text><Text style={styles.body}>{current.body}</Text>
      </Animated.View>
      <View style={styles.progress}>{steps.map((_, index) => <View key={index} style={[styles.dot, index === step && styles.dotActive]} />)}</View>
      <Pressable style={styles.next} onPress={() => step === steps.length - 1 ? close() : setStep(step + 1)}><Text style={styles.nextText}>{step === steps.length - 1 ? 'Get started' : 'Next'}  →</Text></Pressable>
      <View style={styles.toggle}><Text style={styles.body}>Show tour on launch</Text><Switch value={enabled} onValueChange={onEnabled} /></View>
    </View></View>
  </Modal>;
}
const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#18274280', justifyContent: 'center', padding: 20 },
  panel: { backgroundColor: '#fff', borderRadius: 25, padding: 22, gap: 13, maxWidth: 460, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: '#536580', fontSize: 12, letterSpacing: 1, fontWeight: '700' },
  link: { color: '#087E81', fontSize: 15, fontWeight: '700' },
  art: { height: 145, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  halo: { width: 110, height: 110, borderRadius: 55, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 74, height: 74, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#182742', fontSize: 26, fontWeight: '700' },
  body: { color: '#536580', fontSize: 16, lineHeight: 23 },
  progress: { flexDirection: 'row', gap: 6 },
  dot: { flex: 1, height: 4, borderRadius: 4, backgroundColor: '#DCE4EF' },
  dotActive: { backgroundColor: '#087E81' },
  next: { backgroundColor: '#087E81', padding: 14, borderRadius: 13, alignItems: 'center' },
  nextText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
