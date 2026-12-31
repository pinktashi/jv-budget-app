import { useState } from 'react';
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, TextInput, Pressable, View } from 'react-native';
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
    <SafeAreaView style={styles.safe}>
      <View style={styles.card}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: 'center', backgroundColor: '#F5F7F2', padding: 22 },
  card: { width: '100%', maxWidth: 460, alignSelf: 'center', backgroundColor: '#fff', borderRadius: 24, padding: 24, borderWidth: 1, borderColor: '#E7ECE6' },
  kicker: { color: '#78867F', letterSpacing: 1.2, fontWeight: '700', fontSize: 10 },
  title: { color: '#1F352E', fontSize: 27, fontWeight: '700', marginTop: 12 },
  copy: { color: '#78867F', fontSize: 14, lineHeight: 21, marginTop: 9, marginBottom: 22 },
  input: { backgroundColor: '#F8FAF7', borderColor: '#E7ECE6', borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, height: 50, marginBottom: 12, color: '#1F352E' },
  button: { height: 52, backgroundColor: '#326B55', borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  error: { color: '#A94E3E', fontSize: 13, lineHeight: 18, marginBottom: 10 },
  notice: { padding: 14, backgroundColor: '#FFF0EB', borderRadius: 12, marginBottom: 14 },
  noticeText: { color: '#874939', fontSize: 13, lineHeight: 19 },
  footnote: { color: '#78867F', fontSize: 12, lineHeight: 18, marginTop: 18 },
});
