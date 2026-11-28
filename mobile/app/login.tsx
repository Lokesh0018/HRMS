import React, { useState } from 'react';
import {
  View, Text, TextInput, StyleSheet, KeyboardAvoidingView, Platform,
  ScrollView, TouchableOpacity, Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../lib/auth';
import { Button, ErrorText } from '../components/ui';
import { THEME } from '../lib/config';

export default function Login() {
  const { login } = useAuth();
  const router = useRouter();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async () => {
    if (!identifier.trim() || !password) {
      setError('Enter your email / employee ID and password.');
      return;
    }
    setLoading(true);
    setError('');
    const res = await login(identifier.trim(), password);
    setLoading(false);
    if (res.ok) {
      router.replace('/(tabs)');
    } else if (res.status === 423) {
      setError(res.data?.error || 'This device needs to be verified. Please contact your Admin/HR.');
    } else if (res.status === 403 && res.data?.requiresActivation) {
      setError('Your account needs activation. Please set your password on the web portal first.');
    } else {
      setError(res.error || 'Login failed.');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.logoWrap}>
            <View style={styles.logoCard}>
              <Image source={require('../assets/logo.png')} style={styles.logoImg} resizeMode="contain" accessibilityLabel="SHM HRMS logo" />
            </View>
            <Text style={styles.tagline}>Your people. Your operations. One platform.</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.welcome}>Welcome back</Text>
            <Text style={styles.sub}>Sign in to continue to your workspace.</Text>

            <Text style={styles.label}>Email, username or employee ID</Text>
            <TextInput
              style={styles.input}
              value={identifier}
              onChangeText={setIdentifier}
              placeholder="you@shmtechnologies.com"
              placeholderTextColor={THEME.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />

            <Text style={styles.label}>Password</Text>
            <View style={styles.pwWrap}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0, borderWidth: 0 }]}
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor={THEME.textMuted}
                secureTextEntry={!show}
                autoCapitalize="none"
              />
              <TouchableOpacity onPress={() => setShow((s) => !s)} style={{ padding: 10 }}>
                <Ionicons name={show ? 'eye-off' : 'eye'} size={20} color={THEME.textMuted} />
              </TouchableOpacity>
            </View>

            {!!error && <ErrorText>{error}</ErrorText>}

            <Button title="Sign in" onPress={onSubmit} loading={loading} style={{ marginTop: 18 }} />
            <Text style={styles.footerNote}>All authorized roles sign in here.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.navy },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  logoWrap: { alignItems: 'center', marginBottom: 28 },
  logoCard: { backgroundColor: '#fff', borderRadius: 18, paddingVertical: 14, paddingHorizontal: 20, marginBottom: 14 },
  logoImg: { width: 200, height: 78 },
  tagline: { color: '#9FB2D4', fontSize: 13, marginTop: 6, textAlign: 'center' },
  form: { backgroundColor: '#fff', borderRadius: 20, padding: 22 },
  welcome: { fontSize: 22, fontWeight: '800', color: THEME.text },
  sub: { color: THEME.textMuted, fontSize: 13, marginTop: 4, marginBottom: 16 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.text, marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border,
    borderRadius: 12, paddingHorizontal: 14, height: 50, fontSize: 15, color: THEME.text, marginBottom: 2,
  },
  pwWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border, borderRadius: 12 },
  footerNote: { textAlign: 'center', color: THEME.textMuted, fontSize: 12, marginTop: 14 },
});
