import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import type { WebViewNavigation } from 'react-native-webview';
import { useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { API_BASE_URL, THEME } from '../lib/config';
import { getPushToken } from '../lib/push';

const APP_HOST = (() => {
  try {
    return new URL(API_BASE_URL).host;
  } catch {
    return 'hrms.shmtechnologies.com';
  }
})();

// react-native-webview 14's prop types don't line up with the React 19 JSX
// typings; the component works fine at runtime, so render through an untyped alias.
const RNWebView = WebView as unknown as React.ComponentType<any>;

export default function AppWebView() {
  const webRef = useRef<WebView>(null);
  const [, requestCamera] = useCameraPermissions();
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [injectedToken, setInjectedToken] = useState<string | null>(null);
  const deviceName = Device.modelName || 'Mobile app';

  // Ask for camera + location up front so face recognition and geofenced
  // attendance work the moment the web app needs them.
  useEffect(() => {
    (async () => {
      try { await requestCamera(); } catch {}
      try { await Location.requestForegroundPermissionsAsync(); } catch {}
      const token = await getPushToken();
      if (token) setInjectedToken(token);
    })();
  }, [requestCamera]);

  // Tapping a notification deep-links the WebView to the relevant page.
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const url = resp.notification.request.content.data?.url as string | undefined;
      const path = url && url.startsWith('/') ? url : '/';
      webRef.current?.injectJavaScript(
        `window.location.href = ${JSON.stringify(API_BASE_URL + path)}; true;`
      );
    });
    return () => sub.remove();
  }, []);

  // Android hardware back navigates WebView history instead of closing the app.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onBack = () => {
      if (canGoBack) {
        webRef.current?.goBack();
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [canGoBack]);

  const beforeLoad = `
    window.__IS_NATIVE_APP__ = true;
    window.__NATIVE_PLATFORM__ = ${JSON.stringify(Platform.OS)};
    window.__NATIVE_DEVICE__ = ${JSON.stringify(deviceName)};
    ${injectedToken ? `window.__NATIVE_PUSH_TOKEN__ = ${JSON.stringify(injectedToken)};` : ''}
    true;
  `;

  const onNav = useCallback((nav: WebViewNavigation) => {
    setCanGoBack(nav.canGoBack);
  }, []);

  // Keep HRMS pages in the WebView; open everything else (tel:, mailto:, other
  // sites) in the system handler.
  const onShouldStart = useCallback((req: WebViewNavigation) => {
    const u = req.url || '';
    if (u.startsWith('about:') || u.startsWith('blob:') || u.startsWith('data:')) return true;
    try {
      const parsed = new URL(u);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (parsed.host === APP_HOST) return true;
        Linking.openURL(u).catch(() => {});
        return false;
      }
      // tel:, mailto:, intent:, etc.
      Linking.openURL(u).catch(() => {});
      return false;
    } catch {
      return true;
    }
  }, []);

  const onMessage = useCallback((e: WebViewMessageEvent) => {
    // Reserved for future web -> native messages.
    void e.nativeEvent.data;
  }, []);

  const reload = () => {
    setFailed(false);
    setLoading(true);
    webRef.current?.reload();
  };

  const onRefresh = () => {
    setRefreshing(true);
    webRef.current?.reload();
    setTimeout(() => setRefreshing(false), 1200);
  };

  if (failed) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.errorWrap}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          <Text style={styles.errorTitle}>Can’t reach SHM HRMS</Text>
          <Text style={styles.errorBody}>
            Check your internet connection and try again.
          </Text>
          <TouchableOpacity style={styles.retryBtn} onPress={reload}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <RNWebView
        ref={webRef}
        source={{ uri: API_BASE_URL }}
        originWhitelist={['https://*', 'http://*', 'about:*', 'blob:*', 'data:*']}
        injectedJavaScriptBeforeContentLoaded={beforeLoad}
        onMessage={onMessage}
        onNavigationStateChange={onNav}
        onShouldStartLoadWithRequest={onShouldStart}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={() => { setLoading(false); setFailed(true); }}
        onHttpError={() => setLoading(false)}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled
        sharedCookiesEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        geolocationEnabled
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        setSupportMultipleWindows={false}
        pullToRefreshEnabled
        style={styles.web}
        keyboardDisplayRequiresUserAction={false}
      />
      {loading && (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator size="large" color={THEME.blue} />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: THEME.navy },
  web: { flex: 1, backgroundColor: THEME.bg },
  loading: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.bg,
  },
  errorWrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: THEME.bg },
  errorTitle: { fontSize: 20, fontWeight: '700', color: THEME.text, marginBottom: 8 },
  errorBody: { fontSize: 15, color: THEME.textMuted, textAlign: 'center', marginBottom: 24 },
  retryBtn: { backgroundColor: THEME.blue, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 10 },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
