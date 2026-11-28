import React from 'react';
import { Stack, Redirect } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { Loading } from '../../components/ui';
import { THEME } from '../../lib/config';

export default function AdminLayout() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  const isAdminHr = user?.role === 'Admin' || user?.role === 'HR';
  if (!isAdminHr) return <Redirect href="/(tabs)" />;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: THEME.navy },
        headerTintColor: '#fff',
        headerTitleStyle: { fontWeight: '800' },
        contentStyle: { backgroundColor: THEME.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Admin tools' }} />
      <Stack.Screen name="approvals" options={{ title: 'Approvals' }} />
      <Stack.Screen name="directory" options={{ title: 'Employees' }} />
      <Stack.Screen name="applications" options={{ title: 'Job applications' }} />
      <Stack.Screen name="performance" options={{ title: 'Performance points' }} />
      <Stack.Screen name="payroll" options={{ title: 'Payroll' }} />
      <Stack.Screen name="alerts" options={{ title: 'Security alerts' }} />
    </Stack>
  );
}
