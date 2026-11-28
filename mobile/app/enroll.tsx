import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Button, Muted } from '../components/ui';
import { THEME } from '../lib/config';

export default function Enroll() {
  const router = useRouter();
  const { refresh } = useAuth();
  const [perm, requestPerm] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('Look straight at the camera in good light, then capture.');
  const camRef = useRef<CameraView>(null);

  if (!perm) return <SafeAreaView style={styles.safe} />;
  if (!perm.granted) {
    return (
      <SafeAreaView style={[styles.safe, styles.center]}>
        <Ionicons name="camera" size={48} color="#fff" />
        <Text style={styles.title}>Camera access needed</Text>
        <Muted style={{ color: '#9FB2D4', textAlign: 'center', marginVertical: 12 }}>
          Face enrollment uses the front camera to register your face for attendance.
        </Muted>
        <Button title="Grant camera access" onPress={requestPerm} />
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: '#9FB2D4' }}>Cancel</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const capture = async () => {
    if (!camRef.current || busy) return;
    setBusy(true);
    setHint('Processing your face…');
    try {
      const photo = await camRef.current.takePictureAsync({ base64: true, quality: 0.7, skipProcessing: true });
      await api('/api/biometrics/enroll', { method: 'POST', body: { image: `data:image/jpeg;base64,${photo.base64}` } });
      await refresh();
      Alert.alert('Enrolled', 'Your face is enrolled. You can now punch in and out from the app.', [
        { text: 'Done', onPress: () => router.back() },
      ]);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'Could not enroll. Try again.';
      setHint(msg + ' — reposition and capture again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => router.back()}><Ionicons name="close" size={26} color="#fff" /></TouchableOpacity>
        <Text style={styles.title}>Enroll your face</Text>
        <View style={{ width: 26 }} />
      </View>
      <View style={styles.cameraWrap}>
        <CameraView ref={camRef} style={styles.camera} facing="front" />
        <View style={styles.oval} pointerEvents="none" />
      </View>
      <Text style={styles.hint}>{hint}</Text>
      <View style={{ padding: 20 }}>
        <Button title={busy ? 'Please wait…' : '📷 Capture & enroll'} onPress={capture} loading={busy} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.navy },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  title: { color: '#fff', fontSize: 18, fontWeight: '800' },
  cameraWrap: { flex: 1, margin: 16, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  camera: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  oval: { width: 220, height: 290, borderRadius: 150, borderWidth: 3, borderColor: 'rgba(255,255,255,0.7)' },
  hint: { color: '#CBD5E1', textAlign: 'center', paddingHorizontal: 24, fontSize: 13 },
});
