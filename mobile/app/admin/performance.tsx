import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Alert, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../lib/api';
import { Card, Muted, Button, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const MAX_POINTS = 1000;

export default function Performance() {
  const [all, setAll] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<any | null>(null);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [badge, setBadge] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data: any = await api('/api/employees');
      const list = data?.employees || data?.users || [];
      setAll(list.filter((e: any) => e.role !== 'Admin')); // can't award admins
    } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? all.filter((e) => [e.full_name, e.employee_id].filter(Boolean).some((v: string) => String(v).toLowerCase().includes(t))) : all).slice(0, 25);
  }, [all, q]);

  const award = async () => {
    const pts = parseInt(points, 10);
    if (!sel) return;
    if (!pts || pts < 1 || pts > MAX_POINTS) return Alert.alert('Points', `Enter a number from 1 to ${MAX_POINTS}.`);
    if (reason.trim().length < 3) return Alert.alert('Reason', 'Add a short reason.');
    setBusy(true);
    try {
      await api('/api/rewards/award', { method: 'POST', body: { userId: sel.id, points: pts, reason: reason.trim(), badgeName: badge.trim() || undefined } });
      Alert.alert('Awarded', `${pts} points awarded to ${sel.full_name}.`);
      setSel(null); setPoints(''); setReason(''); setBadge(''); setQ('');
    } catch (e) {
      Alert.alert('Could not award', e instanceof ApiError ? e.message : 'Try again.');
    } finally { setBusy(false); }
  };

  if (sel) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={styles.name}>{sel.full_name}</Text>
              <Muted>{sel.employee_id} · {sel.role}</Muted>
            </View>
            <TouchableOpacity onPress={() => setSel(null)}><Ionicons name="close-circle" size={24} color={THEME.textMuted} /></TouchableOpacity>
          </View>
        </Card>
        <Card>
          <Text style={styles.label}>Points (1–{MAX_POINTS})</Text>
          <TextInput style={styles.input} value={points} onChangeText={setPoints} keyboardType="numeric" placeholder="e.g. 50" placeholderTextColor={THEME.textMuted} />
          <Text style={styles.label}>Badge (optional)</Text>
          <TextInput style={styles.input} value={badge} onChangeText={setBadge} placeholder="e.g. Star Performer" placeholderTextColor={THEME.textMuted} />
          <Text style={styles.label}>Reason</Text>
          <TextInput style={[styles.input, { height: 70 }]} value={reason} onChangeText={setReason} placeholder="Why are you awarding these points?" placeholderTextColor={THEME.textMuted} multiline />
          <Button title="Award points" onPress={award} loading={busy} style={{ marginTop: 6 }} />
        </Card>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={THEME.textMuted} />
        <TextInput style={styles.search} placeholder="Find an employee to award…" placeholderTextColor={THEME.textMuted} value={q} onChangeText={setQ} autoCapitalize="none" />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4 }}>
        {list.map((e) => (
          <TouchableOpacity key={e.id} style={styles.row} onPress={() => setSel(e)} activeOpacity={0.8}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{e.full_name}</Text>
              <Muted>{e.employee_id} · {e.reward_points ?? 0} pts</Muted>
            </View>
            <Pill label={e.role} />
            <Ionicons name="chevron-forward" size={18} color={THEME.textMuted} />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.card, margin: 16, marginBottom: 4, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: THEME.border },
  search: { flex: 1, height: 46, fontSize: 14, color: THEME.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: THEME.card, borderRadius: 12, borderWidth: 1, borderColor: THEME.border, padding: 12, marginBottom: 8 },
  name: { fontWeight: '800', color: THEME.text, fontSize: 14 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.text, marginBottom: 6, marginTop: 8 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border, borderRadius: 10, paddingHorizontal: 12, height: 44, fontSize: 14, color: THEME.text },
});
