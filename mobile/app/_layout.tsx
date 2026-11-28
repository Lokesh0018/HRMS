import React, { useEffect, useRef } from 'react';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '../lib/auth';

export default function RootLayout() {
  const router = useRouter();
  const responder = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    // Tapping a push notification opens the linked screen.
    responder.current = Notifications.addNotificationResponseReceivedListener((resp) => {
      const url = resp.notification.request.content.data?.url as string | undefined;
      if (url && typeof url === 'string') {
        if (url.includes('attendance')) router.push('/(tabs)/attendance');
        else if (url.includes('leave') || url.includes('request')) router.push('/(tabs)/leave');
        else if (url.includes('task')) router.push('/(tabs)/tasks');
        else if (url.includes('pay') || url.includes('payslip')) router.push('/(tabs)/pay');
        else router.push('/(tabs)');
      }
    });
    return () => responder.current?.remove();
  }, [router]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Screen name="login" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="enroll" options={{ presentation: 'modal' }} />
            <Stack.Screen name="careers" options={{ headerShown: true, title: 'Careers', headerStyle: { backgroundColor: '#0B1B3A' }, headerTintColor: '#fff' }} />
            <Stack.Screen name="rewards" options={{ headerShown: true, title: 'Rewards', headerStyle: { backgroundColor: '#0B1B3A' }, headerTintColor: '#fff' }} />
            <Stack.Screen name="admin" />
          </Stack>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
