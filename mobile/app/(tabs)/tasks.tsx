import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, ApiError } from '../../lib/api';
import { Card, H1, Muted, Button, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

const statusColor = (s: string) =>
  s === 'Approved' || s === 'Completed' ? THEME.success
    : s === 'Under Review' ? THEME.blue
    : s === 'In Progress' ? THEME.warning
    : THEME.textMuted;

export default function Tasks() {
  const [refreshing, setRefreshing] = useState(false);
  const [list, setList] = useState<any[]>([]);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reportText, setReportText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const v: any = await api('/api/tasks/my');
      setList(Array.isArray(v) ? v : v.tasks || []);
    } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const start = async (id: string) => {
    try { await api(`/api/tasks/${id}/status`, { method: 'PUT', body: { status: 'In Progress' } }); await load(); }
    catch (e) { Alert.alert('Could not start', e instanceof ApiError ? e.message : 'Try again.'); }
  };

  const submitReport = async (id: string) => {
    if (reportText.trim().length < 5) { Alert.alert('Add detail', 'Write a short progress report.'); return; }
    setBusy(true);
    try {
      await api(`/api/tasks/${id}/report`, { method: 'POST', body: { reportText: reportText.trim() } });
      setReportFor(null); setReportText('');
      Alert.alert('Submitted', 'Your report was sent for review.');
      await load();
    } catch (e) { Alert.alert('Could not submit', e instanceof ApiError ? e.message : 'Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <H1>Tasks</H1>
        <Muted style={{ marginBottom: 16 }}>Your assigned work.</Muted>
        {list.length === 0 && <Muted>No tasks assigned.</Muted>}
        {list.map((t, i) => (
          <Card key={t.id || i}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Text style={styles.title}>{t.title}</Text>
              <Pill label={t.status} color={statusColor(t.status)} />
            </View>
            {!!t.description && <Muted style={{ marginTop: 6 }}>{t.description}</Muted>}
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
              {!!(t.due_date || t.dueDate) && <Muted>Due {String(t.due_date || t.dueDate).slice(0, 10)}</Muted>}
              {!!t.priority && <Muted>· {t.priority}</Muted>}
            </View>

            {['Assigned', 'Pending'].includes(t.status) && (
              <Button title="Start task" variant="outline" onPress={() => start(t.id)} style={{ marginTop: 12 }} />
            )}
            {['In Progress', 'Assigned', 'Pending'].includes(t.status) && reportFor !== t.id && (
              <Button title="Submit report for review" onPress={() => { setReportFor(t.id); setReportText(''); }} style={{ marginTop: 10 }} />
            )}
            {reportFor === t.id && (
              <View style={{ marginTop: 10 }}>
                <TextInput style={styles.input} placeholder="What did you complete?" placeholderTextColor={THEME.textMuted} value={reportText} onChangeText={setReportText} multiline />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button title="Send" onPress={() => submitReport(t.id)} loading={busy} style={{ flex: 1 }} />
                  <Button title="Cancel" variant="outline" onPress={() => setReportFor(null)} style={{ flex: 1 }} />
                </View>
              </View>
            )}
          </Card>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  title: { fontWeight: '800', color: THEME.text, fontSize: 15, flex: 1, marginRight: 10 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border, borderRadius: 10, padding: 12, minHeight: 70, fontSize: 14, color: THEME.text, marginBottom: 10 },
});
