import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin, Navigation, ShieldCheck, Save, Loader2,
  AlertCircle, RefreshCw, Compass, Globe, Clock, Edit3, History,
  CheckCircle2, Radar, User, Calendar, Building2
} from 'lucide-react';
import { api } from '../../api/client';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, CardHeader, CardBody, Button, IconButton, Badge, Callout,
  EmptyState, Skeleton, Field, Input, Table, THead, TH, TR, TD, FormSection, cn, notify
} from '../../components/ui';

/* ---------------- Presentation helpers (no behaviour) ---------------- */
function ConfigTile({ icon, label, children, className }) {
  const Icon = icon;
  return (
    <div className={cn('rounded-lg border border-line bg-subtle px-4 py-3', className)}>
      <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-3">
        {Icon && <Icon size={13} aria-hidden="true" />}{label}
      </dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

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
      notify.success('Geofence saved', payload.name);
      await fetchConfig();
      setIsEditing(false);
    } catch (err) {
      showMsg('error', err.message || 'Failed to save geo config');
      notify.error('Couldn’t save the geofence', err.message);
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
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Office geofence"
        title="Geofence settings"
        description="Set the office coordinates and allowed check-in radius, and review past changes."
        meta={activeConfig ? (
          activeConfig.isActive
            ? <Badge tone="success" dot>Active &amp; enforcing</Badge>
            : <Badge tone="warning" dot>Disabled (location recorded only)</Badge>
        ) : null}
        actions={
          <>
            <IconButton
              icon={RefreshCw}
              label="Reload configuration"
              variant="secondary"
              onClick={fetchConfig}
              className={cn('max-sm:h-11 max-sm:w-11', loading && '[&>svg]:animate-spin')}
            />
            {!isEditing && activeConfig && (
              <Button icon={Edit3} onClick={() => setIsEditing(true)} className="flex-1 max-sm:h-11 sm:flex-none">
                Edit geofence
              </Button>
            )}
          </>
        }
      />

      {message.text && (
        <Callout
          tone={message.type === 'error' ? 'danger' : message.type === 'info' ? 'info' : 'success'}
          icon={message.type === 'error' ? AlertCircle : message.type === 'info' ? Navigation : CheckCircle2}
        >
          <span className="break-words">{message.text}</span>
        </Callout>
      )}

      {/* ================= Main grid ================= */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Left: active config / edit form */}
        <div className="lg:col-span-7">
          {loading && !activeConfig && !isEditing ? (
            <Card className="space-y-4 p-5" aria-hidden="true">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-16" />
              <div className="grid grid-cols-2 gap-4">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
              <Skeleton className="h-16" />
            </Card>
          ) : !isEditing && activeConfig ? (
            <Card>
              <CardHeader
                icon={ShieldCheck}
                title="Active office geofence"
                description="Check-ins are only allowed inside this perimeter."
              />
              <CardBody>
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <ConfigTile icon={Building2} label="Office name" className="sm:col-span-2">
                    <span className="break-words text-base font-medium text-ink">{activeConfig.name}</span>
                  </ConfigTile>
                  <ConfigTile icon={Globe} label="Latitude">
                    <span className="break-all font-mono text-[15px] font-semibold tabular-nums text-ink">{activeConfig.latitude}° N</span>
                  </ConfigTile>
                  <ConfigTile icon={Globe} label="Longitude">
                    <span className="break-all font-mono text-[15px] font-semibold tabular-nums text-ink">{activeConfig.longitude}° E</span>
                  </ConfigTile>
                  <div className="flex items-center justify-between rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 sm:col-span-2">
                    <div>
                      <dt className="text-xs font-medium text-brand-600">Permitted radius</dt>
                      <dd className="mt-0.5 font-serif text-[26px] font-normal leading-tight tabular-nums text-ink">{activeConfig.radiusMeters}<span className="ml-1 font-sans text-sm text-ink-3">meters</span></dd>
                    </div>
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-brand-100 bg-surface text-brand-500" aria-hidden="true">
                      <Compass size={20} />
                    </span>
                  </div>
                </dl>
              </CardBody>
            </Card>
          ) : (
            /* Edit / setup form */
            <Card>
              <CardHeader
                icon={MapPin}
                title="Update geofence"
                description="Saving records the change in history."
              />

              <form onSubmit={handleSave}>
                <div className="p-4 sm:p-5">
                  <FormSection title="Office" description="Shown to employees when they check in." icon={Building2} columns={1} className="lg:grid-cols-1! lg:gap-5!">
                    <Field label="Office name" required htmlFor="geo-name">
                      <Input
                        id="geo-name"
                        type="text"
                        required
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                        placeholder="e.g. Shm Technologies Global HQ"
                        className="max-sm:h-11"
                      />
                    </Field>
                  </FormSection>

                  <FormSection title="Location" description="Centre point of the allowed area." icon={Globe} columns={2} className="lg:grid-cols-1! lg:gap-5!">
                    <Field label="Latitude" required htmlFor="geo-lat">
                      <Input
                        id="geo-lat"
                        type="text"
                        required
                        inputMode="decimal"
                        value={form.latitude}
                        onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                        placeholder="e.g. 17.81514200"
                        className="font-mono tabular-nums max-sm:h-11"
                      />
                    </Field>
                    <Field label="Longitude" required htmlFor="geo-lng">
                      <Input
                        id="geo-lng"
                        type="text"
                        required
                        inputMode="decimal"
                        value={form.longitude}
                        onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                        placeholder="e.g. 83.35707400"
                        className="font-mono tabular-nums max-sm:h-11"
                      />
                    </Field>
                    <Button
                      variant="secondary"
                      icon={Navigation}
                      onClick={handleCaptureCurrent}
                      disabled={capturing}
                      loading={capturing}
                      className="w-full max-sm:h-11 sm:col-span-2"
                    >
                      Use my current location
                    </Button>
                  </FormSection>

                  <FormSection title="Check-in rules" description="How far from the office people can punch in." icon={Compass} columns={1} className="lg:grid-cols-1! lg:gap-5!">
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <label htmlFor="geo-radius" className="text-[13px] font-medium text-ink-2">Allowed radius</label>
                        <span className="font-serif text-lg tabular-nums text-ink">{form.radiusMeters}<span className="ml-0.5 font-sans text-xs text-ink-3">m</span></span>
                      </div>
                      <input
                        id="geo-radius"
                        type="range"
                        min={50}
                        max={2000}
                        step={25}
                        value={form.radiusMeters}
                        onChange={(e) => setForm({ ...form, radiusMeters: parseInt(e.target.value) })}
                        className="mt-3 h-6 w-full cursor-pointer accent-brand-500"
                      />
                      <div className="mt-1 flex justify-between gap-2 text-[11px] text-ink-3">
                        <span>50m (Strict)</span>
                        <span className="text-center">500m (Standard)</span>
                        <span className="text-right">2000m (Wide campus)</span>
                      </div>
                    </div>

                    <label htmlFor="geo-active" className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line bg-subtle px-4 py-3 transition-colors hover:bg-muted">
                      <input
                        id="geo-active"
                        type="checkbox"
                        checked={Boolean(form.isActive)}
                        onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                        className="mt-0.5 h-4 w-4 cursor-pointer accent-brand-500"
                      />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium text-ink">Enforce geofence on punch-in / punch-out</span>
                        <span className="mt-0.5 block text-xs text-ink-3">When off, employees can punch from anywhere; their location is still recorded.</span>
                      </span>
                    </label>
                  </FormSection>
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-4 py-3 sm:px-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">
                  {activeConfig && (
                    <Button variant="secondary" onClick={() => setIsEditing(false)}>Cancel</Button>
                  )}
                  <Button type="submit" icon={Save} disabled={saving} loading={saving}>
                    Save geofence
                  </Button>
                </div>
              </form>
            </Card>
          )}
        </div>

        {/* Right: live distance tester */}
        <div className="lg:col-span-5">
          <Card>
            <CardHeader
              icon={Radar}
              title="Test your distance"
              description="Simulate a check-in from this browser's location against the active geofence."
            />

            <CardBody className="space-y-3">
              <Button
                variant="secondary"
                icon={Navigation}
                onClick={handleTestGeofence}
                disabled={testing}
                loading={testing}
                className="w-full max-sm:h-11"
              >
                <span className="truncate">{testing ? (refiningStatus || 'Testing current distance...') : 'Test current distance'}</span>
              </Button>

              {testing && refiningStatus && (
                <div role="status" className="flex items-center gap-2 rounded-lg border border-info-200 bg-info-50 px-3.5 py-2.5 text-xs text-info-700">
                  <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden="true" />
                  <span className="font-mono font-medium">{refiningStatus}</span>
                </div>
              )}

              {testResult && (
                <div role="status" className="overflow-hidden rounded-lg border border-line">
                  <div className="flex items-center justify-between gap-3 border-b border-line bg-subtle px-4 py-3">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
                      Measured distance
                      <Badge tone={testResult.isInside ? 'success' : 'danger'} dot>
                        {testResult.isInside ? 'Inside' : 'Outside'}
                      </Badge>
                    </span>
                    <span className="shrink-0 font-serif text-xl tabular-nums text-ink">{testResult.dist}<span className="ml-1 font-sans text-xs text-ink-3">m</span></span>
                  </div>

                  <dl className="divide-y divide-line text-[13px]">
                    <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <dt className="text-ink-3">Sample coordinates</dt>
                      <dd className="text-right font-mono text-xs font-medium text-ink">[{Number(testResult.userLat).toFixed(5)}, {Number(testResult.userLng).toFixed(5)}]</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <dt className="text-ink-3">GPS accuracy</dt>
                      <dd className="font-mono text-xs font-medium tabular-nums text-ink">±{Math.round(testResult.accuracy)}m</dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <dt className="text-ink-3">Target office</dt>
                      <dd className="text-right font-mono text-xs font-medium text-ink">[{Number(testResult.officeLat).toFixed(5)}, {Number(testResult.officeLng).toFixed(5)}] ({testResult.officeRadius}m)</dd>
                    </div>
                  </dl>

                  <p className={cn('border-t px-4 py-2.5 text-[13px] font-medium leading-5', testResult.isInside ? 'border-success-200 bg-success-50 text-success-700' : 'border-danger-200 bg-danger-50 text-danger-700')}>
                    {testResult.isInside
                      ? `Within perimeter bounds (${testResult.dist}m ≤ ${testResult.officeRadius}m). Check-in would succeed.`
                      : `Out of range (${testResult.dist}m > ${testResult.officeRadius}m). Check-in would be blocked.`}
                  </p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {/* ================= History ================= */}
      <Card>
        <CardHeader
          icon={History}
          title="Configuration history"
          description="Previous coordinates, radius changes and who made them."
          actions={<span className="text-[13px] tabular-nums text-ink-4">{historyList.length} archived {historyList.length === 1 ? 'entry' : 'entries'}</span>}
        />

        {historyList.length === 0 ? (
          <EmptyState
            icon={History}
            title="No previous configuration changes recorded yet."
            description="Future updates will be logged here."
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table caption="Geofence configuration history" scroll>
                <THead>
                  <tr>
                    <TH>Name</TH>
                    <TH>Coordinates</TH>
                    <TH numeric>Radius</TH>
                    <TH>Changed by</TH>
                    <TH numeric>Date</TH>
                    <TH numeric>Time</TH>
                  </tr>
                </THead>
                <tbody>
                  {historyList.map((h) => {
                    const entryDate = new Date(h.created_at);
                    return (
                      <TR key={h.id}>
                        <TD>
                          <p className="font-medium text-ink">{h.name}</p>
                          <p className="text-xs text-ink-3">Office perimeter</p>
                        </TD>
                        <TD className="font-mono text-xs tabular-nums">[{h.latitude}° N, {h.longitude}° E]</TD>
                        <TD numeric className="font-medium text-ink">{h.radius_meters} m</TD>
                        <TD>
                          <p className="font-medium text-ink">{h.changed_by_name || 'Administrator'}</p>
                          <p className="text-xs text-ink-3">{h.changed_by_role || 'Admin'}</p>
                        </TD>
                        <TD numeric className="whitespace-nowrap">{entryDate.toLocaleDateString()}</TD>
                        <TD numeric className="whitespace-nowrap text-ink-3">{entryDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </div>

            {/* Mobile list */}
            <ul className="divide-y divide-line md:hidden">
              {historyList.map((h) => {
                const entryDate = new Date(h.created_at);
                return (
                  <li key={h.id} className="space-y-2 px-5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{h.name}</p>
                        <p className="text-xs text-ink-3">Office perimeter</p>
                      </div>
                      <span className="shrink-0 font-serif text-base tabular-nums text-ink">{h.radius_meters}<span className="ml-0.5 font-sans text-xs text-ink-3">m</span></span>
                    </div>
                    <p className="break-all font-mono text-xs text-ink-2">[{h.latitude}° N, {h.longitude}° E]</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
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
      </Card>

    </div>
  );
}
