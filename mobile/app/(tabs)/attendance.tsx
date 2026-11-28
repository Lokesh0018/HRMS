import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, Alert, Modal, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../../lib/api';
import { getDeviceFingerprint } from '../../lib/device';
import { Card, H1, Muted, Button, Row, Pill } from '../../components/ui';
import { THEME } from '../../lib/config';

export default function Attendance() {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [today, setToday] = useState<any>(null);
  const [perm, requestPerm] = useCameraPermissions();
  const [camOpen, setCamOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const mode = useRef<'in' | 'out'>('in');
  const camRef = useRef<CameraView>(null);

  const load = useCallback(async () => {
    try { setToday(await api('/api/attendance/today')); } catch { /* ignore */ }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const checkedIn = today?.checkInTime || today?.check_in_time;
  const checkedOut = today?.checkOutTime || today?.check_out_time;

  const startPunch = async (m: 'in' | 'out') => {
    mode.current = m;
    if (!perm?.granted) {
      const r = await requestPerm();
      if (!r.granted) { Alert.alert('Camera needed', 'Face verification requires camera access.'); return; }
    }
    const loc = await Location.getForegroundPermissionsAsync();
    if (loc.status !== 'granted') {
      const r = await Location.requestForegroundPermissionsAsync();
      if (r.status !== 'granted') { Alert.alert('Location needed', 'Punching in/out requires your location for the office geofence.'); return; }
    }
    setCamOpen(true);
  };

  const capture = async () => {
    if (!camRef.current || busy) return;
    setBusy(true);
    try {
      const photo = await camRef.current.takePictureAsync({ base64: true, quality: 0.6, skipProcessing: true });
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const fp = await getDeviceFingerprint();
      const body = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        deviceFingerprint: fp,
        image: `data:image/jpeg;base64,${photo.base64}`,
      };
      const path = mode.current === 'in' ? '/api/attendance/check-in' : '/api/attendance/check-out';
      await api(path, { method: 'POST', body });
      setCamOpen(false);
      Alert.alert('Success', mode.current === 'in' ? 'You are punched in.' : 'You are punched out.');
      await load();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Could not complete. Try again.';
      const gpsRetry = e instanceof ApiError && e.data?.gpsRetry;
      const enroll = e instanceof ApiError && e.data?.requiresEnrollment;
      if (enroll) {
        setCamOpen(false);
        Alert.alert('Face not enrolled', 'Enroll your face once, then you can punch in and out.', [
          { text: 'Later', style: 'cancel' },
          { text: 'Enroll now', onPress: () => router.push('/enroll') },
        ]);
      } else {
        Alert.alert(gpsRetry ? 'GPS not precise' : 'Could not punch', msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <H1>Attendance</H1>
        <Muted style={{ marginBottom: 16 }}>Face-verified, geofenced punch in and out.</Muted>

        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={styles.cardTitle}>Today</Text>
            <Pill
              label={checkedOut ? 'Completed' : checkedIn ? 'Checked in' : 'Pending'}
              color={checkedOut ? THEME.success : checkedIn ? THEME.warning : THEME.textMuted}
            />
          </View>
          <Row label="Check-in" value={checkedIn ? fmtTime(checkedIn) : '—'} />
          <Row label="Check-out" value={checkedOut ? fmtTime(checkedOut) : '—'} />
          <Row label="Status" value={today?.status || '—'} />
        </Card>

        {!checkedIn && <Button title="📷 Punch In" onPress={() => startPunch('in')} />}
        {checkedIn && !checkedOut && <Button title="📷 Punch Out" variant="danger" onPress={() => startPunch('out')} />}
        {checkedOut && <Muted style={{ textAlign: 'center', marginTop: 10 }}>You've completed attendance for today.</Muted>}
      </ScrollView>

      <Modal visible={camOpen} animationType="slide" onRequestClose={() => setCamOpen(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView ref={camRef} style={{ flex: 1 }} facing="front" />
          <View style={styles.camOverlay}>
            <Text style={styles.camHint}>Center your face, then capture to {mode.current === 'in' ? 'punch in' : 'punch out'}.</Text>
            <View style={styles.camBtns}>
              <TouchableOpacity style={styles.camCancel} onPress={() => setCamOpen(false)}>
                <Text style={{ color: '#fff', fontWeight: '700' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.shutter} onPress={capture} disabled={busy}>
                <Ionicons name={busy ? 'hourglass' : 'camera'} size={28} color={THEME.navy} />
              </TouchableOpacity>
              <View style={{ width: 80 }} />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function fmtTime(v: string) {
  try { return new Date(v).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }); }
  catch { return v; }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.bg },
  scroll: { padding: 16 },
  cardTitle: { fontWeight: '800', color: THEME.text, fontSize: 15 },
  camOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: 24, paddingBottom: 40 },
  camHint: { color: '#fff', textAlign: 'center', marginBottom: 18, fontSize: 14 },
  camBtns: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  camCancel: { width: 80, height: 44, alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 72, height: 72, borderRadius: 36, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
});
