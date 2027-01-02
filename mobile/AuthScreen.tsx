import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { awsBackend } from './awsBackend';

type Props = {
  onSignIn: (email: string, password: string) => Promise<void>;
  onConfirmPassword: (password: string) => Promise<void>;
  needsNewPassword: boolean;
  busy: boolean;
  error: string | null;
  preview?: boolean;
};

export function AuthScreen({ onSignIn, onConfirmPassword, needsNewPassword, busy, error, preview = false }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  return (
    <View style={styles.safe}>
      <View style={styles.card}>
        <View style={styles.icon}><Ionicons name="wallet-outline" size={30} color="#FFFFFF" /></View>
        <Text style={styles.kicker}>PRIVATE HOUSEHOLD BUDGET</Text>
        <Text style={styles.title}>Welcome to JV Budget</Text>
        <Text style={styles.copy}>{needsNewPassword
          ? 'Set a permanent password for the invite sent to your email.'
          : 'Sign in with the invitation from your household administrator.'}</Text>
        {!preview && !awsBackend.isConfigured ? (
          <View style={styles.notice}><Text style={styles.noticeText}>This app build needs its Cognito and household storage settings before anyone can sign in. Ask the app administrator to configure the mobile build.</Text></View>
        ) : needsNewPassword ? (
          <TextInput accessibilityLabel="New password" autoCapitalize="none" secureTextEntry value={newPassword} onChangeText={setNewPassword} placeholder="Choose a permanent password" style={styles.input} />
        ) : <>
          <TextInput accessibilityLabel="Email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} placeholder="Email address" style={styles.input} />
          <TextInput accessibilityLabel="Password" autoCapitalize="none" secureTextEntry value={password} onChangeText={setPassword} placeholder="Temporary or current password" style={styles.input} />
        </>}
        {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {(preview || awsBackend.isConfigured) && <Pressable disabled={busy} onPress={() => needsNewPassword ? onConfirmPassword(newPassword) : onSignIn(email.trim(), password)} style={styles.button}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{needsNewPassword ? 'Save password' : 'Sign in'}</Text>}
        </Pressable>}
        <Text style={styles.footnote}>{preview ? 'Preview with fictional account details. Membership is invitation only.' : 'Membership is invitation only. Your budget stays available offline on this device and syncs to the household when connected.'}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: 'center', backgroundColor: '#F3F6FB', padding: 22 },
  card: { width: '100%', maxWidth: 460, alignSelf: 'center', backgroundColor: '#fff', borderRadius: 26, padding: 24, borderWidth: 1, borderColor: '#DCE4EF' },
  icon: { width: 52, height: 52, borderRadius: 17, backgroundColor: '#20375D', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  kicker: { color: '#087E81', letterSpacing: 1.2, fontWeight: '700', fontSize: 12 },
  title: { color: '#182742', fontSize: 30, fontWeight: '700', marginTop: 8 },
  copy: { color: '#536580', fontSize: 16, lineHeight: 23, marginTop: 9, marginBottom: 22 },
  input: { backgroundColor: '#F8FAF7', borderColor: '#E7ECE6', borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, height: 50, marginBottom: 12, color: '#1F352E' },
  button: { height: 52, backgroundColor: '#087E81', borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  error: { color: '#A94E3E', fontSize: 13, lineHeight: 18, marginBottom: 10 },
  notice: { padding: 14, backgroundColor: '#FFF0EB', borderRadius: 12, marginBottom: 14 },
  noticeText: { color: '#874939', fontSize: 13, lineHeight: 19 },
  footnote: { color: '#78867F', fontSize: 12, lineHeight: 18, marginTop: 18 },
});
