import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin, Navigation, ShieldCheck, Save, Loader2,
  AlertCircle, RefreshCw, Compass, Globe, Clock, Edit3, History,
  CheckCircle2, Radar, User, Calendar, Building2
} from 'lucide-react';
import { api } from '../../api/client';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { useRealtimeEvent } from '../../context/WebSocketContext';

/* ---------------- Presentation constants (no behaviour) ---------------- */
const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FIELD = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const PRIMARY_BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';
const GHOST_BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';

export default function GeoConfig() {

  const [form, setForm] = useState({
    name: 'SHM Technologies LLP',
    latitude: 12.9716,
    longitude: 77.5946,
    radiusMeters: 500,
    isActive: true
  });

  const [activeConfig, setActiveConfig] = useState(null);
  const [isEditing, setIsEditing] = useState(false);
  const [historyList, setHistoryList] = useState([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  // Live Location Tester
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [refiningStatus, setRefiningStatus] = useState('');
  const testRequestIdRef = useRef(0);

  useEffect(() => {
    fetchConfig();
  }, []);

  // Real-time synchronization for concurrent Admin/HR views
  useRealtimeEvent('GEOFENCE_CONFIG_UPDATED', (data) => {
    if (data?.geoConfig) {
      const configData = {
        name: data.geoConfig.name || 'Shm Technologies HQ',
        latitude: String(data.geoConfig.latitude || ''),
        longitude: String(data.geoConfig.longitude || ''),
        radiusMeters: parseInt(data.geoConfig.radius_meters) || 200,
        isActive: Boolean(data.geoConfig.is_active),
        updatedAt: data.geoConfig.updated_at || new Date().toISOString()
      };
      setActiveConfig(configData);
      if (!isEditing) {
        setForm(configData);
      }
    }
  });

  const fetchConfig = async () => {
    setLoading(true);
    try {
      const [geoRes, historyRes] = await Promise.all([
        api.get('/geo'),
        api.get('/geo/history')
      ]);

      if (geoRes.geoConfig) {
        const configData = {
          name: geoRes.geoConfig.name || 'Shm Technologies HQ',
          latitude: String(geoRes.geoConfig.latitude || ''),
          longitude: String(geoRes.geoConfig.longitude || ''),
          radiusMeters: parseInt(geoRes.geoConfig.radius_meters) || 200,
          isActive: Boolean(geoRes.geoConfig.is_active),
          updatedAt: geoRes.geoConfig.updated_at || new Date().toISOString()
        };

        setActiveConfig(configData);
        setForm(configData);
        setIsEditing(false);
      } else {
        setIsEditing(true);
      }

      setHistoryList(historyRes.history || []);
    } catch (err) {
      console.error('Error fetching geo config:', err);
    } finally {
      setLoading(false);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  // Capture Current GPS Coordinates (Exact Full Precision with Bounded Refinement)
  const handleCaptureCurrent = async () => {
    setCapturing(true);
    setMessage({ type: '', text: '' });
    try {
      const pos = await getCurrentPosition({
        onProgress: (p) => {
          showMsg('info', `Refining GPS accuracy: ±${Math.round(p.accuracy)}m...`);
        }
      });
      setForm(prev => ({
        ...prev,
        latitude: String(pos.latitude),
        longitude: String(pos.longitude)
      }));
      showMsg('info', `Captured current GPS coordinates: [${pos.latitude}, ${pos.longitude}] (±${Math.round(pos.accuracy)}m accuracy)`);
    } catch (err) {
      showMsg('error', err.message || 'Failed to capture GPS coordinates. Please allow location permissions.');
    } finally {
      setCapturing(false);
    }
  };

  // Save Config
  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        latitude: parseFloat(form.latitude),
        longitude: parseFloat(form.longitude),
        radiusMeters: parseInt(form.radiusMeters, 10),
        isActive: Boolean(form.isActive)
      };
      const res = await api.put('/geo', payload);
      showMsg('success', res.message || 'Geofence location updated and recorded in history!');
      await fetchConfig();
      setIsEditing(false);
    } catch (err) {
      showMsg('error', err.message || 'Failed to save geo config');
    } finally {
      setSaving(false);
    }
  };

  // Live Test Geofence (Fresh acquisition, authoritative office coordinates, atomic snapshot)
  const handleTestGeofence = async () => {
    const currentReqId = ++testRequestIdRef.current;
    setTesting(true);
    setTestResult(null);
    setRefiningStatus('Acquiring high-accuracy GPS position...');
    try {
      const pos = await getCurrentPosition({
        onProgress: (p) => {
          if (currentReqId === testRequestIdRef.current) {
            setRefiningStatus(`Refining GPS accuracy: ±${Math.round(p.accuracy)}m...`);
          }
        }
      });

      if (currentReqId !== testRequestIdRef.current) {
        // Discard stale result from superseded test request
        return;
      }

      // Office target coordinates MUST come from the authoritative active configuration
      const officeLat = parseFloat(activeConfig?.latitude ?? form.latitude);
      const officeLng = parseFloat(activeConfig?.longitude ?? form.longitude);
      const officeRadius = parseInt(activeConfig?.radiusMeters ?? form.radiusMeters, 10) || 200;
      const officeName = activeConfig?.name || form.name || 'Office Geofence';

      const dist = calculateDistance(pos.latitude, pos.longitude, officeLat, officeLng);
      const isInside = dist <= officeRadius;

      const snapshot = {
        dist,
        isInside,
        userLat: pos.latitude,
        userLng: pos.longitude,
        accuracy: pos.accuracy,
        officeLat,
        officeLng,
        officeRadius,
        officeName,
        timestamp: pos.timestamp || Date.now()
      };

      setTestResult(snapshot);
      setRefiningStatus('');
    } catch (err) {
      if (currentReqId === testRequestIdRef.current) {
        setRefiningStatus('');
        showMsg('error', err.message || 'Failed to get current location for testing');
      }
    } finally {
      if (currentReqId === testRequestIdRef.current) {
        setTesting(false);
      }
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Radar size={12} className="text-blue-300" aria-hidden="true" /> Office geofence
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Geofence settings</h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              Set the office coordinates and allowed check-in radius, and review past changes.
            </p>
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            {!isEditing && activeConfig && (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className={`${PRIMARY_BTN} flex-1 sm:flex-none`}
              >
                <Edit3 size={15} aria-hidden="true" />
                Edit geofence
              </button>
            )}
            <button
              type="button"
              onClick={fetchConfig}
              aria-label="Reload configuration"
              title="Reload config"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {message.text && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${
            message.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : message.type === 'info'
                ? 'border-blue-200 bg-blue-50 text-blue-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {message.type === 'error'
            ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
            : message.type === 'info'
              ? <Navigation size={16} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
              : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span className="min-w-0 break-words">{message.text}</span>
        </div>
      )}

      {/* ================= Main grid ================= */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Left: active config / edit form */}
        <div className="lg:col-span-7">
          {loading && !activeConfig && !isEditing ? (
            <div className={`${CARD} space-y-4 p-5`} aria-hidden="true">
              <div className="h-6 w-56 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              </div>
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
            </div>
          ) : !isEditing && activeConfig ? (
            <section className={CARD}>
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ShieldCheck size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                  <div className="min-w-0">
                    <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Active office geofence</h2>
                    <p className="text-xs text-slate-500">Check-ins are only allowed inside this perimeter.</p>
                  </div>
                </div>
                {activeConfig.isActive ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />Active & enforcing
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />Disabled (location recorded only)
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-4 py-3 sm:col-span-2">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Building2 size={13} aria-hidden="true" />Office name</dt>
                  <dd className="mt-1 font-display text-lg font-bold text-[#0B1B3A]">{activeConfig.name}</dd>
                </div>
                <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-4 py-3">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Globe size={13} aria-hidden="true" />Latitude</dt>
                  <dd className="mt-1 break-all font-mono text-[15px] font-semibold tabular-nums text-[#0F172A]">{activeConfig.latitude}° N</dd>
                </div>
                <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-4 py-3">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Globe size={13} aria-hidden="true" />Longitude</dt>
                  <dd className="mt-1 break-all font-mono text-[15px] font-semibold tabular-nums text-[#0F172A]">{activeConfig.longitude}° E</dd>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 sm:col-span-2">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-[#1A56B7]">Permitted radius</dt>
                    <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-[#0B1B3A]">{activeConfig.radiusMeters} meters</dd>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-blue-100 bg-white text-[#246BDE]" aria-hidden="true">
                    <Compass size={20} />
                  </span>
                </div>
              </dl>
            </section>
          ) : (
            /* Edit / setup form */
            <section className={CARD}>
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <MapPin size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                  <div className="min-w-0">
                    <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Update geofence</h2>
                    <p className="text-xs text-slate-500">Saving records the change in history.</p>
                  </div>
                </div>
                {activeConfig && (
                  <button type="button" onClick={() => setIsEditing(false)} className={`${GHOST_BTN} h-9 px-3`}>
                    Cancel
                  </button>
                )}
              </div>

              <form onSubmit={handleSave} className="space-y-4 p-5">
                <div>
                  <label htmlFor="geo-name" className="mb-1.5 block text-xs font-medium text-slate-700">Office name <span className="text-rose-500" aria-hidden="true">*</span></label>
                  <input
                    id="geo-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Shm Technologies Global HQ"
                    className={FIELD}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="geo-lat" className="mb-1.5 block text-xs font-medium text-slate-700">Latitude <span className="text-rose-500" aria-hidden="true">*</span></label>
                    <input
                      id="geo-lat"
                      type="text"
                      required
                      inputMode="decimal"
                      value={form.latitude}
                      onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                      placeholder="e.g. 17.81514200"
                      className={`${FIELD} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label htmlFor="geo-lng" className="mb-1.5 block text-xs font-medium text-slate-700">Longitude <span className="text-rose-500" aria-hidden="true">*</span></label>
                    <input
                      id="geo-lng"
                      type="text"
                      required
                      inputMode="decimal"
                      value={form.longitude}
                      onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                      placeholder="e.g. 83.35707400"
                      className={`${FIELD} font-mono tabular-nums`}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCaptureCurrent}
                  disabled={capturing}
                  className={`${GHOST_BTN} w-full`}
                >
                  {capturing ? <Loader2 size={15} className="animate-spin text-[#246BDE]" aria-hidden="true" /> : <Navigation size={15} className="text-[#246BDE]" aria-hidden="true" />}
                  Use my current location
                </button>

                <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="geo-radius" className="text-xs font-medium text-slate-700">Allowed radius</label>
                    <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#0B1B3A] ring-1 ring-slate-200">{form.radiusMeters}m</span>
                  </div>
                  <input
                    id="geo-radius"
                    type="range"
                    min={50}
                    max={2000}
                    step={25}
                    value={form.radiusMeters}
                    onChange={(e) => setForm({ ...form, radiusMeters: parseInt(e.target.value) })}
                    className="mt-3 w-full cursor-pointer accent-[#246BDE]"
                  />
                  <div className="mt-1 flex justify-between font-mono text-[10.5px] text-slate-500">
                    <span>50m (Strict)</span>
                    <span>500m (Standard)</span>
                    <span>2000m (Wide campus)</span>
                  </div>
                </div>

                <label htmlFor="geo-active" className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] px-4 py-3">
                  <input
                    id="geo-active"
                    type="checkbox"
                    checked={Boolean(form.isActive)}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="mt-0.5 h-4 w-4 cursor-pointer accent-[#246BDE]"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-slate-700">Enforce geofence on punch-in / punch-out</span>
                    <span className="block text-[11px] text-slate-500">When off, employees can punch from anywhere; their location is still recorded.</span>
                  </span>
                </label>

                <button type="submit" disabled={saving} className={`${PRIMARY_BTN} w-full`}>
                  {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                  Save geofence
                </button>
              </form>
            </section>
          )}
        </div>

        {/* Right: live distance tester */}
        <div className="lg:col-span-5">
          <section className={CARD}>
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
              <Radar size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Test your distance</h2>
                <p className="text-xs text-slate-500">Simulate a check-in from this browser's location against the active geofence.</p>
              </div>
            </div>

            <div className="space-y-3 p-5">
              <button
                type="button"
                onClick={handleTestGeofence}
                disabled={testing}
                className={`${PRIMARY_BTN} w-full`}
              >
                {testing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Navigation size={15} aria-hidden="true" />}
                <span className="truncate">{testing ? (refiningStatus || 'Testing current distance...') : 'Test current distance'}</span>
              </button>

              {testing && refiningStatus && (
                <div role="status" className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-800">
                  <Loader2 size={14} className="shrink-0 animate-spin text-[#246BDE]" aria-hidden="true" />
                  <span className="font-mono text-[11px] font-medium">{refiningStatus}</span>
                </div>
              )}

              {testResult && (
                <div
                  role="status"
                  className={`overflow-hidden rounded-lg border text-xs ${testResult.isInside ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}
                >
                  <div className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${testResult.isInside ? 'border-emerald-200 text-emerald-800' : 'border-rose-200 text-rose-800'}`}>
                    <span className="flex items-center gap-2 font-semibold">
                      {testResult.isInside ? <CheckCircle2 size={16} className="text-emerald-600" aria-hidden="true" /> : <AlertCircle size={16} className="text-rose-600" aria-hidden="true" />}
                      Measured distance
                    </span>
                    <span className="font-display text-base font-bold tabular-nums">{testResult.dist} meters</span>
                  </div>

                  <dl className="space-y-1.5 bg-white px-4 py-3 text-[11px]">
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-slate-500">Sample coordinates</dt>
                      <dd className="text-right font-mono font-medium text-[#0F172A]">[{Number(testResult.userLat).toFixed(5)}, {Number(testResult.userLng).toFixed(5)}]</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-slate-500">GPS accuracy</dt>
                      <dd className="font-mono font-medium text-[#1A56B7]">±{Math.round(testResult.accuracy)}m</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <dt className="text-slate-500">Target office</dt>
                      <dd className="text-right font-mono font-medium text-[#0F172A]">[{Number(testResult.officeLat).toFixed(5)}, {Number(testResult.officeLng).toFixed(5)}] ({testResult.officeRadius}m)</dd>
                    </div>
                  </dl>

                  <p className={`border-t px-4 py-2.5 text-[11.5px] font-medium leading-relaxed ${testResult.isInside ? 'border-emerald-200 text-emerald-800' : 'border-rose-200 text-rose-800'}`}>
                    {testResult.isInside
                      ? `✅ Within perimeter bounds (${testResult.dist}m ≤ ${testResult.officeRadius}m). Check-in would succeed.`
                      : `⚠️ Out of range (${testResult.dist}m > ${testResult.officeRadius}m). Check-in would be blocked.`}
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* ================= History ================= */}
      <section className={CARD}>
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <History size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Configuration history</h2>
              <p className="text-xs text-slate-500">Previous coordinates, radius changes and who made them.</p>
            </div>
          </div>
          <span className="text-xs text-slate-500">{historyList.length} archived entries</span>
        </div>

        {historyList.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><History size={20} aria-hidden="true" /></span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No previous configuration changes recorded yet.</p>
            <p className="mt-1 text-xs text-slate-500">Future updates will be logged here.</p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th scope="col" className="px-5 py-3">Name</th>
                    <th scope="col" className="px-5 py-3">Coordinates</th>
                    <th scope="col" className="px-5 py-3">Radius</th>
                    <th scope="col" className="px-5 py-3">Changed by</th>
                    <th scope="col" className="px-5 py-3">Date</th>
                    <th scope="col" className="px-5 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyList.map((h) => {
                    const entryDate = new Date(h.created_at);
                    return (
                      <tr key={h.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <p className="font-semibold text-[#0F172A]">{h.name}</p>
                          <p className="text-[11px] text-slate-500">Office perimeter</p>
                        </td>
                        <td className="px-5 py-3 font-mono text-[11.5px] text-slate-700">[{h.latitude}° N, {h.longitude}° E]</td>
                        <td className="px-5 py-3">
                          <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1A56B7] ring-1 ring-blue-100">{h.radius_meters}m</span>
                        </td>
                        <td className="px-5 py-3">
                          <p className="font-medium text-slate-800">{h.changed_by_name || 'Administrator'}</p>
                          <p className="text-[11px] text-slate-500">{h.changed_by_role || 'Admin'}</p>
                        </td>
                        <td className="px-5 py-3 tabular-nums text-slate-600">{entryDate.toLocaleDateString()}</td>
                        <td className="px-5 py-3 tabular-nums text-slate-500">{entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile list */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {historyList.map((h) => {
                const entryDate = new Date(h.created_at);
                return (
                  <li key={h.id} className="space-y-2 px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{h.name}</p>
                        <p className="text-[11px] text-slate-500">Office perimeter</p>
                      </div>
                      <span className="shrink-0 rounded-md bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1A56B7] ring-1 ring-blue-100">{h.radius_meters}m</span>
                    </div>
                    <p className="break-all font-mono text-[11.5px] text-slate-700">[{h.latitude}° N, {h.longitude}° E]</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1"><User size={12} aria-hidden="true" />{h.changed_by_name || 'Administrator'} · {h.changed_by_role || 'Admin'}</span>
                      <span className="inline-flex items-center gap-1"><Calendar size={12} aria-hidden="true" />{entryDate.toLocaleDateString()}</span>
                      <span className="inline-flex items-center gap-1 tabular-nums"><Clock size={12} aria-hidden="true" />{entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

    </div>
  );
}
