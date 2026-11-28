import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiBaseUrl?: string };

// Live HRMS backend. Override by editing app.json > expo.extra.apiBaseUrl
// (e.g. http://10.0.2.2:5000 for the Android emulator against a local server).
export const API_BASE_URL = (extra.apiBaseUrl || 'https://hrms.shmtechnologies.com').replace(/\/+$/, '');

export const THEME = {
  navy: '#0B1B3A',
  blue: '#246BDE',
  blueDark: '#1A56B7',
  bg: '#F4F7FB',
  card: '#FFFFFF',
  text: '#0F172A',
  textMuted: '#64748B',
  border: '#E2E8F0',
  success: '#16A34A',
  danger: '#DC2626',
  warning: '#D97706',
};
