import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert, Switch, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth';
import { Card, H1, Muted, Button, Row, Pill } from '../../components/ui';
import { registerForPush, unregisterPush } from '../../lib/push';
import { THEME, API_BASE_URL } from '../../lib/config';

function LinkRow({ icon, label, onPress, last }: { icon: any; label: string; onPress: () => void; last?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: THEME.border }}
    >
      <Ionicons name={icon} size={20} color={THEME.blue} />
      <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: THEME.text }}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={THEME.textMuted} />
    </TouchableOpacity>
  );
}

export default function Profile() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [notif, setNotif] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const name = user?.full_name || user?.fullName || '';

  const toggleNotif = async (on: boolean) => {
    setNotif(on);
    if (on) {
      const t = await registerForPush();
      setToken(t);
      if (!t) { setNotif(false); Alert.alert('Notifications off', 'Permission was not granted, or this is a simulator.'); }
    } else {
      await unregisterPush(token);
    }
  };

  const onLogout = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: async () => { await logout(); router.replace('/login'); } },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <H1>Profile</H1>
        <Muted style={{ marginBottom: 16 }}>Your account.</Muted>

        <Card>
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text></View>
            <Text style={styles.name}>{name}</Text>
            <Pill label={user?.role || ''} />
          </View>
          <Row label="Employee ID" value={user?.employee_id} />
          <Row label="Email" value={user?.email} />
          <Row label="Designation" value={user?.designation} />
          <Row label="Reward points" value={user?.reward_points ?? 0} />
          <Row label="Face enrolled" value={user?.is_face_enrolled ? 'Yes' : 'No'} />
          {!user?.is_face_enrolled && (
            <Button title="Enroll my face" variant="outline" onPress={() => router.push('/enroll')} style={{ marginTop: 12 }} />
          )}
        </Card>

        <Card style={{ paddingVertical: 4 }}>
          <LinkRow icon="trophy" label="Rewards & leaderboard" onPress={() => router.push('/rewards')} />
          <LinkRow icon="briefcase" label="Careers & referrals" onPress={() => router.push('/careers')} last />
        </Card>

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.cardTitle}>Push notifications</Text>
              <Muted>Get HRMS alerts delivered to this device.</Muted>
            </View>
            <Switch value={notif} onValueChange={toggleNotif} trackColor={{ true: THEME.blue }} />
          </View>
        </Card>

        <Button title="Sign out" variant="danger" onPress={onLogout} />
        <Muted style={{ textAlign: 'center', marginTop: 16, fontSize: 11 }}>SHM HRMS · {API_BASE_URL.replace('https://', '')}</Muted>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: THEME.navy, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 28 },
  name: { fontSize: 18, fontWeight: '800', color: THEME.text, marginBottom: 6 },
  cardTitle: { fontWeight: '800', color: THEME.text, fontSize: 15, marginBottom: 2 },
});
