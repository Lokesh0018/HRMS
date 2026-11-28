import React, { useEffect } from 'react';
import { Tabs, Redirect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../lib/auth';
import { Loading } from '../../components/ui';
import { registerForPush } from '../../lib/push';
import { THEME } from '../../lib/config';

export default function TabsLayout() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (user) registerForPush(); // enable device notifications once signed in
  }, [user]);

  if (loading) return <Loading />;
  if (!user) return <Redirect href="/login" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: THEME.blue,
        tabBarInactiveTintColor: THEME.textMuted,
        tabBarStyle: { height: 60, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Ionicons name="home" size={size} color={color as string} /> }} />
      <Tabs.Screen name="attendance" options={{ title: 'Attendance', tabBarIcon: ({ color, size }) => <Ionicons name="finger-print" size={size} color={color as string} /> }} />
      <Tabs.Screen name="leave" options={{ title: 'Leave', tabBarIcon: ({ color, size }) => <Ionicons name="calendar" size={size} color={color as string} /> }} />
      <Tabs.Screen name="tasks" options={{ title: 'Tasks', tabBarIcon: ({ color, size }) => <Ionicons name="checkbox" size={size} color={color as string} /> }} />
      <Tabs.Screen name="pay" options={{ title: 'Pay', tabBarIcon: ({ color, size }) => <Ionicons name="cash" size={size} color={color as string} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color, size }) => <Ionicons name="person" size={size} color={color as string} /> }} />
    </Tabs>
  );
}
