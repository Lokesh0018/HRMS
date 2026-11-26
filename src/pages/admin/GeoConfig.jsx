import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin, Navigation, ShieldCheck, Save, Loader2,
  AlertCircle, CheckCircle, RefreshCw, Compass, Globe, Clock, RotateCcw, Edit3, History,
  CheckCircle2, Radar, Sparkles, User, Calendar
} from 'lucide-react';
import { api } from '../../api/client';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

export default function GeoConfig() {
  const { themeConfig } = useTheme();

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
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-cyan-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Radar size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Office Geofence & Radar Center
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Geofence & Coordinate Settings
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Configure authorized office coordinates, perimeter radius bounds, and review historical configuration audits.
          </p>
        </div>

        <div className="flex items-center gap-3 relative z-10">
          {!isEditing && activeConfig && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="px-5 py-2.5 rounded-2xl text-white font-black text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer hover:scale-102 active:scale-98"
              style={{ background: themeConfig.gradient }}
            >
              <Edit3 size={14} />
              <span>Modify Geofence</span>
            </button>
          )}

          <button
            type="button"
            onClick={fetchConfig}
            className="p-3 rounded-2xl bg-white hover:bg-slate-50 text-slate-700 transition-colors border border-slate-200 shadow-2xs cursor-pointer"
            title="Reload Config"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin text-cyan-600' : ''} />
          </button>
        </div>
      </div>

      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {message.type === 'error' ? <AlertCircle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

        {/* Left Column: Active Config / Edit Form (7 Cols) */}
        <div className="lg:col-span-7 space-y-6">

          {/* Active Configured Pod */}
          {!isEditing && activeConfig ? (
            <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={20} className="text-emerald-600" />
                  <h2 className="text-base font-black text-slate-950">Active Office Geofence Perimeter</h2>
                </div>
                <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-[10px] font-black rounded-full uppercase tracking-wider border border-emerald-200 shadow-2xs">
                  Active & Enforcing
                </span>
              </div>

              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs space-y-2">
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Office Name</span>
                  <p className="text-lg font-black text-slate-950">{activeConfig.name}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Latitude Coordinate</span>
                    <p className="text-base font-mono font-black text-slate-950 mt-1">{activeConfig.latitude}° N</p>
                  </div>
                  <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Longitude Coordinate</span>
                    <p className="text-base font-mono font-black text-slate-950 mt-1">{activeConfig.longitude}° E</p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Permitted Radius Boundary</span>
                    <p className="text-base font-mono font-black text-cyan-600 mt-0.5">{activeConfig.radiusMeters} Meters</p>
                  </div>
                  <Compass size={24} className="text-cyan-500" />
                </div>
              </div>
            </div>
          ) : (
            /* Edit / Setup Form */
            <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <MapPin size={20} style={{ color: themeConfig.primary }} />
                  <h2 className="text-base font-black text-slate-950">Update Geofence Parameters</h2>
                </div>
                {activeConfig && (
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="text-xs text-slate-500 font-bold hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>

              <form onSubmit={handleSave} className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Office Zone Label *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Shm Technologies Global HQ"
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-900 shadow-2xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Latitude Coordinate *</label>
                    <input
                      type="text"
                      required
                      value={form.latitude}
                      onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                      placeholder="e.g. 17.81514200"
                      className="w-full p-3 bg-white border border-slate-200 rounded-2xl outline-none font-bold font-mono text-slate-900 shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Longitude Coordinate *</label>
                    <input
                      type="text"
                      required
                      value={form.longitude}
                      onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                      placeholder="e.g. 83.35707400"
                      className="w-full p-3 bg-white border border-slate-200 rounded-2xl outline-none font-bold font-mono text-slate-900 shadow-2xs"
                    />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCaptureCurrent}
                    disabled={capturing}
                    className="w-full py-2.5 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-bold rounded-2xl flex items-center justify-center gap-2 cursor-pointer shadow-2xs transition-colors"
                  >
                    {capturing ? <Loader2 size={14} className="animate-spin text-cyan-600" /> : <Navigation size={14} className="text-cyan-600" />}
                    <span>Capture Current Browser Location</span>
                  </button>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Allowed Radius: <strong className="text-slate-950 font-mono font-black">{form.radiusMeters}m</strong>
                  </label>
                  <input
                    type="range"
                    min={50}
                    max={2000}
                    step={25}
                    value={form.radiusMeters}
                    onChange={(e) => setForm({ ...form, radiusMeters: parseInt(e.target.value) })}
                    className="w-full cursor-pointer accent-cyan-600"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono font-bold mt-1">
                    <span>50m (Strict)</span>
                    <span>500m (Standard)</span>
                    <span>2000m (Wide Campus)</span>
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-3.5 rounded-2xl text-white font-black shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 transition-all hover:scale-101 active:scale-98"
                    style={{ background: themeConfig.gradient }}
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                    <span>Save & Deploy Geofence Policy</span>
                  </button>
                </div>
              </form>
            </div>
          )}

        </div>

        {/* Right Column: Live Radar Simulator (5 Cols) */}
        <div className="lg:col-span-5 space-y-6">

          {/* Live Geofence Distance Tester */}
          <div className="bg-slate-950 text-white rounded-3xl p-6 sm:p-8 border border-slate-800 shadow-xl space-y-4 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-40 h-40 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div className="flex items-center gap-2 relative z-10">
              <Radar size={20} className="text-cyan-400 animate-pulse" />
              <h3 className="text-sm font-black text-white">Live Geofence Radar Simulator</h3>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed relative z-10 font-medium">
              Simulate employee attendance check from your current browser coordinates against the active geofence perimeter.
            </p>

            <button
              type="button"
              onClick={handleTestGeofence}
              disabled={testing}
              className="w-full py-3 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98 shadow-sm relative z-10"
            >
              {testing ? <Loader2 size={15} className="animate-spin" /> : <Navigation size={15} />}
              <span>{testing ? (refiningStatus || 'Testing Current Distance...') : 'Test Current Distance'}</span>
            </button>

            {testing && refiningStatus && (
              <div className="p-3 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 text-xs flex items-center gap-2 animate-pulse relative z-10">
                <Loader2 size={14} className="animate-spin text-cyan-400 shrink-0" />
                <span className="font-mono text-[11px] font-bold">{refiningStatus}</span>
              </div>
            )}

            {testResult && (
              <div className={`p-4 rounded-2xl border text-xs relative z-10 animate-in fade-in space-y-2.5 ${testResult.isInside
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                }`}>
                <div className="flex items-center justify-between font-black border-b border-white/10 pb-2">
                  <span>Measured Distance:</span>
                  <span className="font-mono text-sm">{testResult.dist} meters</span>
                </div>

                <div className="space-y-1 text-[11px] font-mono text-slate-300">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Sample Coordinates:</span>
                    <span className="font-bold text-white">[{Number(testResult.userLat).toFixed(5)}, {Number(testResult.userLng).toFixed(5)}]</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">GPS Accuracy:</span>
                    <span className="font-bold text-cyan-300">±{Math.round(testResult.accuracy)}m</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Target Office:</span>
                    <span className="font-bold text-slate-200">[{Number(testResult.officeLat).toFixed(5)}, {Number(testResult.officeLng).toFixed(5)}] ({testResult.officeRadius}m)</span>
                  </div>
                </div>

                <p className="text-[11px] font-semibold leading-relaxed pt-1 border-t border-white/10">
                  {testResult.isInside
                    ? `✅ Within perimeter bounds (${testResult.dist}m ≤ ${testResult.officeRadius}m). Check-in would succeed.`
                    : `⚠️ Out of range (${testResult.dist}m > ${testResult.officeRadius}m). Check-in would be blocked.`}
                </p>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* ========================================================================= */}
      {/* PREVIOUS CONFIGURATIONS CONSOLE (PERSISTENT AUDIT HISTORY) */}
      {/* ========================================================================= */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <History size={18} style={{ color: themeConfig.primary }} />
            <h2 className="text-base font-black text-slate-950">Previous Configurations History</h2>
          </div>
          <span className="text-xs font-mono font-bold text-slate-400">{historyList.length} Archived Entries</span>
        </div>

        <p className="text-xs text-slate-500 font-medium">
          Complete audit trail of previous geofence boundary coordinates, radius changes, and administrative author.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100/60 border-b border-slate-200 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                <th className="py-3.5 px-4 rounded-l-xl">Configuration Type & Name</th>
                <th className="py-3.5 px-4">Coordinates</th>
                <th className="py-3.5 px-4">Radius Bound</th>
                <th className="py-3.5 px-4">Changed By</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4 rounded-r-xl">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {historyList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400 font-bold">
                    No previous configuration changes recorded yet. Future updates will be logged here.
                  </td>
                </tr>
              ) : (
                historyList.map((h) => {
                  const entryDate = new Date(h.created_at);
                  return (
                    <tr key={h.id} className="hover:bg-white/60 transition-colors">
                      <td className="py-3.5 px-4">
                        <strong className="font-bold text-slate-950 block">{h.name}</strong>
                        <span className="text-[10px] text-slate-400">Office Perimeter</span>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-700">
                        [{h.latitude}° N, {h.longitude}° E]
                      </td>

                      <td className="py-3.5 px-4 font-mono font-bold text-cyan-600">
                        {h.radius_meters}m
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-800 block">{h.changed_by_name || 'Administrator'}</span>
                        <span className="text-[10px] text-slate-400">{h.changed_by_role || 'Admin'}</span>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-600">
                        {entryDate.toLocaleDateString()}
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-400">
                        {entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
