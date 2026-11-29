import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Image,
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
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const spinOuter = useRef(new Animated.Value(0)).current;
  const spinInner = useRef(new Animated.Value(0)).current;

  // Two minimal rings spinning in opposite directions (matches the web loader).
  useEffect(() => {
    const mk = (v: Animated.Value, dur: number) =>
      Animated.loop(Animated.timing(v, { toValue: 1, duration: dur, easing: Easing.linear, useNativeDriver: true }));
    const a = mk(spinOuter, 1150);
    const b = mk(spinInner, 1500);
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, [spinOuter, spinInner]);

  const rotateCW = spinOuter.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const rotateCCW = spinInner.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-360deg'] });

  const hideLoader = useCallback(() => {
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null; }
    setLoading(false);
  }, []);

  // Safety net: never let the native overlay trap the user. Once the page has
  // had time to start painting (and the web app shows its own branded loader),
  // drop the native overlay regardless of whether onLoadEnd fired.
  const armLoaderTimeout = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setLoading(false), 9000);
  }, []);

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
    // Forward web console + uncaught errors to native so launch issues are
    // visible in logcat (ReactNativeJS tag).
    (function () {
      function post(kind, args) {
        try {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            __log: true, kind: kind,
            msg: Array.prototype.map.call(args, function (a) {
              try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { return String(a); }
            }).join(' ')
          }));
        } catch (e) {}
      }
      ['log', 'warn', 'error'].forEach(function (k) {
        var orig = console[k];
        console[k] = function () { post(k, arguments); orig && orig.apply(console, arguments); };
      });
      window.addEventListener('error', function (e) {
        post('error', ['window.onerror: ' + (e.message || '') + ' @ ' + (e.filename || '') + ':' + (e.lineno || '')]);
      });
      window.addEventListener('unhandledrejection', function (e) {
        post('error', ['unhandledrejection: ' + ((e.reason && (e.reason.message || e.reason)) || '')]);
      });
    })();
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
    const raw = e.nativeEvent.data;
    try {
      const d = JSON.parse(raw);
      if (d && d.__log) {
        // Surfaces in logcat under the ReactNativeJS tag.
        console.warn(`[WEB:${d.kind}] ${d.msg}`);
      }
    } catch {
      /* non-JSON message; ignore */
    }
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
        onLoadStart={() => { setLoading(true); armLoaderTimeout(); }}
        onLoadProgress={({ nativeEvent }: any) => { if (nativeEvent.progress >= 0.7) hideLoader(); }}
        onLoadEnd={hideLoader}
        onError={() => { hideLoader(); setFailed(true); }}
        onHttpError={hideLoader}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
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
        webviewDebuggingEnabled
        style={styles.web}
        keyboardDisplayRequiresUserAction={false}
      />
      {loading && (
        <View style={styles.loading} pointerEvents="none">
          <View style={styles.ringStage}>
            <Animated.View style={[styles.ringOuter, { transform: [{ rotate: rotateCW }] }]} />
            <Animated.View style={[styles.ringInner, { transform: [{ rotate: rotateCCW }] }]} />
            <Image source={require('../assets/icon.png')} style={styles.badge} />
          </View>
          <Text style={styles.loadingLabel}>SHM HRMS</Text>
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
    backgroundColor: THEME.navy,
  },
  ringStage: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringOuter: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 3,
    borderColor: 'transparent',
    borderTopColor: '#2E7BF6',
    borderRightColor: '#2E7BF6',
  },
  ringInner: {
    position: 'absolute',
    width: 100,
    height: 100,
    borderRadius: 50,
    borderWidth: 3,
    borderColor: 'transparent',
    borderBottomColor: '#22D3EE',
    borderLeftColor: '#22D3EE',
  },
  badge: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#fff',
    resizeMode: 'contain',
  },
  loadingLabel: {
    marginTop: 30,
    color: '#9FB4D6',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 3,
  },
  errorWrap: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: THEME.bg },
  errorTitle: { fontSize: 20, fontWeight: '700', color: THEME.text, marginBottom: 8 },
  errorBody: { fontSize: 15, color: THEME.textMuted, textAlign: 'center', marginBottom: 24 },
  retryBtn: { backgroundColor: THEME.blue, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 10 },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
