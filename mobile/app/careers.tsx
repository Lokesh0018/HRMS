import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TextInput, Alert, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Stack } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../lib/api';
import { Card, Muted, Pill, Button } from '../components/ui';
import { THEME } from '../lib/config';

const RELATIONSHIPS = ['Friend', 'Former colleague', 'Family', 'Classmate', 'Professional network', 'Other'];
const statusColor = (s: string) =>
  s === 'Hired' ? THEME.success : s === 'Rejected' ? THEME.danger : s === 'Shortlisted' ? THEME.blue : THEME.warning;

export default function Careers() {
  const [refreshing, setRefreshing] = useState(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [openJob, setOpenJob] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [j, r] = await Promise.all([
      api('/api/careers/public').catch(() => null),
      api('/api/careers/my-referrals').catch(() => null),
    ]);
    setJobs((j as any)?.jobs || []);
    setReferrals((r as any)?.referrals || []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  return (
    <>
      <Stack.Screen options={{ title: 'Careers & referrals' }} />
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <Text style={styles.h}>Open positions</Text>
        {jobs.length === 0 && <Muted style={{ marginBottom: 14 }}>No open positions right now.</Muted>}
        {jobs.map((job) => (
          <Card key={job.id} style={{ marginBottom: 10 }}>
            <TouchableOpacity onPress={() => setOpenJob(openJob === job.id ? null : job.id)} activeOpacity={0.8}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={styles.jobTitle}>{job.title}</Text>
                <Ionicons name={openJob === job.id ? 'chevron-up' : 'chevron-down'} size={18} color={THEME.textMuted} />
              </View>
              <Muted style={{ marginTop: 2 }}>
                {[job.department, job.location, job.work_mode, job.type].filter(Boolean).join(' · ')}
              </Muted>
            </TouchableOpacity>
            {openJob === job.id && (
              <View style={{ marginTop: 10 }}>
                {!!job.experience && <Muted>Experience: {job.experience}</Muted>}
                {!!job.salary_range && <Muted>Salary: {job.salary_range}</Muted>}
                {!!job.description && <Text style={styles.jobDesc}>{job.description}</Text>}
                <ReferForm jobId={job.id} onDone={load} />
              </View>
            )}
          </Card>
        ))}

        <Text style={[styles.h, { marginTop: 10 }]}>My referrals</Text>
        {referrals.length === 0 && <Muted>You haven't referred anyone yet.</Muted>}
        {referrals.map((r, i) => (
          <Card key={r.id || i} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={styles.jobTitle}>{r.candidate_name || r.candidateName}</Text>
              <Pill label={r.status || 'New'} color={statusColor(r.status)} />
            </View>
            <Muted style={{ marginTop: 2 }}>{r.title || r.job_title || 'Position'}</Muted>
          </Card>
        ))}
      </ScrollView>
    </>
  );
}

function ReferForm({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [exp, setExp] = useState('');
  const [rel, setRel] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], copyToCacheDirectory: true });
    if (!res.canceled && res.assets?.[0]) setFile(res.assets[0]);
  };

  const submit = async () => {
    if (!name.trim() || !email.trim() || !phone.trim()) return Alert.alert('Incomplete', 'Name, email and phone are required.');
    if (!rel) return Alert.alert('Relationship', 'Choose how you know the candidate.');
    if (note.trim().length < 20) return Alert.alert('Add detail', 'Write at least 20 characters on why you recommend them.');
    if (!file) return Alert.alert('Resume', 'Attach the candidate\'s resume (PDF/DOC).');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('candidateName', name.trim());
      fd.append('email', email.trim());
      fd.append('phone', phone.trim());
      fd.append('experienceYears', exp.trim() || '0');
      fd.append('relationship', rel);
      fd.append('referralNote', note.trim());
      fd.append('resume', { uri: file.uri, name: file.name, type: file.mimeType || 'application/pdf' } as any);
      await api(`/api/careers/refer/${jobId}`, { method: 'POST', form: fd });
      Alert.alert('Referral sent', 'Thanks! HR will review your referral.');
      setName(''); setEmail(''); setPhone(''); setExp(''); setRel(''); setNote(''); setFile(null);
      onDone();
    } catch (e) {
      Alert.alert('Could not submit', e instanceof ApiError ? e.message : 'Try again.');
    } finally { setBusy(false); }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.formTitle}>Refer a candidate</Text>
      <TextInput style={styles.input} placeholder="Candidate name" placeholderTextColor={THEME.textMuted} value={name} onChangeText={setName} />
      <TextInput style={styles.input} placeholder="Email" placeholderTextColor={THEME.textMuted} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <TextInput style={styles.input} placeholder="Phone" placeholderTextColor={THEME.textMuted} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <TextInput style={styles.input} placeholder="Experience (years, e.g. 3)" placeholderTextColor={THEME.textMuted} value={exp} onChangeText={setExp} keyboardType="numeric" />
      <Text style={styles.label}>How do you know them?</Text>
      <View style={styles.chips}>
        {RELATIONSHIPS.map((r) => (
          <Text key={r} onPress={() => setRel(r)} style={[styles.chip, rel === r && styles.chipActive]}>{r}</Text>
        ))}
      </View>
      <TextInput style={[styles.input, { height: 70 }]} placeholder="Why do you recommend them? (min 20 chars)" placeholderTextColor={THEME.textMuted} value={note} onChangeText={setNote} multiline />
      <TouchableOpacity style={styles.fileBtn} onPress={pick}>
        <Ionicons name="document-attach" size={18} color={THEME.blue} />
        <Text style={{ color: THEME.blue, fontWeight: '700', flex: 1 }} numberOfLines={1}>{file ? file.name : 'Attach resume (PDF/DOC)'}</Text>
      </TouchableOpacity>
      {busy ? <ActivityIndicator color={THEME.blue} style={{ marginTop: 10 }} /> : <Button title="Submit referral" onPress={submit} style={{ marginTop: 6 }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 16 },
  h: { fontSize: 16, fontWeight: '800', color: THEME.text, marginBottom: 10 },
  jobTitle: { fontWeight: '800', color: THEME.text, fontSize: 15, flex: 1, marginRight: 8 },
  jobDesc: { color: THEME.text, fontSize: 13, marginTop: 8, lineHeight: 19 },
  form: { marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.border },
  formTitle: { fontWeight: '800', color: THEME.text, marginBottom: 10 },
  input: { backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: THEME.border, borderRadius: 10, paddingHorizontal: 12, height: 44, fontSize: 14, color: THEME.text, marginBottom: 8 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.text, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#EEF2F7', color: THEME.textMuted, fontWeight: '700', fontSize: 11, overflow: 'hidden' },
  chipActive: { backgroundColor: THEME.blue, color: '#fff' },
  fileBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: THEME.blue, borderStyle: 'dashed', borderRadius: 10, padding: 12, marginBottom: 4 },
});
