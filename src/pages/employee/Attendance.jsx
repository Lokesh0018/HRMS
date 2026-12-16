import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MapPin, Clock, ShieldCheck, AlertTriangle, CheckCircle,
  Loader2, LogIn, LogOut, Navigation, RefreshCw, CheckCircle2, Radar, FileText, Send, X,
  AlertCircle, Filter, Calendar, CalendarOff, ScanFace
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { getDeviceFingerprint } from '../../utils/deviceFingerprint';
import FaceAttendanceModal from '../../components/modals/FaceAttendanceModal';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';
import { getIndianTodayStr, formatISTTime, formatISTTime12h } from '../../utils/timezone';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, Button, IconButton, Badge, Callout,
  DescriptionList, SectionLabel, EmptyState, Skeleton, Toolbar, Table, THead, TH, TR, TD, Field,
  FIELD, buttonClass
} from '../../components/ui';

// Helper to normalize any date representation (ISO string, Date object, YYYY-MM-DD) to local calendar 'YYYY-MM-DD'
function normalizeToLocalDateStr(dateVal) {
  if (!dateVal) return '';
  if (typeof dateVal === 'string') {
    const match = dateVal.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLocalTodayDateStr() {
  return getIndianTodayStr();
}

// Timezone and 12-hour AM/PM presentation helpers (Asia/Kolkata)
function getIstDateParts(date = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const parts = formatter.formatToParts(date);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    return {
      year: parseInt(map.year, 10),
      month: parseInt(map.month, 10),
      day: parseInt(map.day, 10),
      hour: parseInt(map.hour, 10) % 24,
      minute: parseInt(map.minute, 10),
      second: parseInt(map.second, 10)
    };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds()
    };
  }
}

function formatTime12h(timeStr) {
  return formatISTTime12h(timeStr);
}

function formatIsoToIst12h(isoStr) {
  return formatISTTime12h(isoStr);
}

// Presentation constants (visual only)
const STATUS_TONE = {
  Present: 'success', 'On Time': 'success', Late: 'warning', 'Half Day': 'warning', Absent: 'danger',
  Holiday: 'brand', Leave: 'neutral', 'On Leave': 'neutral'
};
const REQUEST_TONE = { Approved: 'success', Completed: 'brand', Pending: 'warning', Rejected: 'danger' };
const READONLY = 'read-only:cursor-not-allowed read-only:bg-subtle read-only:text-ink-3';
const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4';
const PANEL = 'shm-menu flex max-h-[92dvh] w-full sm:max-h-[94vh] flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:rounded-card';
const MODAL_HEADER = 'flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4';
const MODAL_FOOTER = 'flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end';

export default function Attendance() {
  const { user } = useAuth();

  const isFieldVisitRole = user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR';

  const [todayAttendance, setTodayAttendance] = useState(null);
  const [geoConfig, setGeoConfig] = useState(null);
  const [, setCurrentCoords] = useState(null);
  const [distanceToOffice, setDistanceToOffice] = useState(null);
  const [currentTime, setCurrentTime] = useState(new Date());

  // Attendance Requests State & Date Filtering (Today [Default] | All Time | Specific Date)
  const [requestFilter, setRequestFilter] = useState('today'); // 'today' | 'all' | 'specific'
  const [specificFilterDate, setSpecificFilterDate] = useState(getLocalTodayDateStr());
  const [attendanceRequests, setAttendanceRequests] = useState({ active: [], past: [] });
  const [todayRequests, setTodayRequests] = useState({ lateRequest: null, earlyRequest: null });

  // Modal State for Late Punch-In & Early Check-Out Requests
  const [requestModal, setRequestModal] = useState({
    isOpen: false,
    type: 'Late Punch-In', // 'Late Punch-In' | 'Early Check-Out'
    date: getIndianTodayStr(),
    requestedTime: '',
    reason: ''
  });
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Field Visit State & Modal (Staff & Interns)
  const [todayFieldVisit, setTodayFieldVisit] = useState(null);
  const [fieldVisitModal, setFieldVisitModal] = useState({
    isOpen: false,
    clientName: '',
    clientDetails: '',
    reason: '',
    coords: null,
    locating: false,
    error: ''
  });
  const [submittingFieldVisit, setSubmittingFieldVisit] = useState(false);

  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [myShift, setMyShift] = useState(null);
  const locationRequestIdRef = useRef(0);

  // Biometric Face Scanner Modal State
  const [faceModal, setFaceModal] = useState({
    isOpen: false,
    mode: 'check-in'
  });

  // Current local calendar date for filtering
  const todayDateStr = useMemo(() => getLocalTodayDateStr(), [currentTime]);

  // Filter active and past requests strictly based on request date (req.date_str or req.date)
  const filteredActiveRequests = useMemo(() => {
    return (attendanceRequests.active || []).filter(req => {
      const reqDate = normalizeToLocalDateStr(req.date_str || req.date);
      if (!reqDate) return false;

      if (requestFilter === 'today') {
        return reqDate === todayDateStr;
      }
      if (requestFilter === 'specific') {
        const targetDate = normalizeToLocalDateStr(specificFilterDate);
        return reqDate === targetDate;
      }
      return true; // 'all'
    });
  }, [attendanceRequests.active, requestFilter, specificFilterDate, todayDateStr]);

  const filteredPastRequests = useMemo(() => {
    return (attendanceRequests.past || []).filter(req => {
      const reqDate = normalizeToLocalDateStr(req.date_str || req.date);
      if (!reqDate) return false;

      if (requestFilter === 'today') {
        return reqDate === todayDateStr;
      }
      if (requestFilter === 'specific') {
        const targetDate = normalizeToLocalDateStr(specificFilterDate);
        return reqDate === targetDate;
      }
      return true; // 'all'
    });
  }, [attendanceRequests.past, requestFilter, specificFilterDate, todayDateStr]);

  // Live timer tick every 1 second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchData();
  }, []);

  // WebSocket Real-Time Listeners for Field Visit, Attendance Decisions, Shift Updates & Attendance Updates
  useRealtimeEvent('shift:assigned', (data) => {
    setMyShift(data);
    fetchData();
    setMessage({
      type: 'success',
      text: `🎉 You have been assigned to ${data.name || 'Shift'} (${data.start_time?.slice(0, 5)} – ${data.end_time?.slice(0, 5)})!`
    });
  });

  useRealtimeEvent('shift:updated', (data) => {
    setMyShift(prev => prev ? { ...prev, ...data } : null);
    fetchData();
  });

  useRealtimeEvent('shift:unassigned', () => {
    setMyShift(null);
    fetchData();
    setMessage({
      type: 'info',
      text: 'Shift assignment updated to default company schedule.'
    });
  });

  useRealtimeEvent('field-request:approved', (data) => {
    fetchData();
    setMessage({
      type: 'success',
      text: `🎉 Field Visit Approved for today! You can now Punch In from the approved field location (${data.clientName || 'Client'}).`
    });
  });

  useRealtimeEvent('field-request:rejected', () => {
    fetchData();
    setMessage({
      type: 'error',
      text: `Field Visit request was declined by Admin.`
    });
  });

  useRealtimeEvent('request:approved', (data) => {
    fetchData();
    setMessage({
      type: 'success',
      text: `🎉 ${data.requestType || 'Attendance Request'} has been Approved by Admin!`
    });
  });

  useRealtimeEvent('request:rejected', (data) => {
    fetchData();
    setMessage({
      type: 'error',
      text: `Notice: ${data.requestType || 'Attendance Request'} was Declined by Admin.`
    });
  });

  useRealtimeEvent('attendance:punch-in', () => {
    fetchData();
  });

  useRealtimeEvent('attendance:punch-out', () => {
    fetchData();
  });

  // Real-Time Geofence Configuration Live Synchronization from Admin
  useRealtimeEvent('GEOFENCE_CONFIG_UPDATED', (data) => {
    if (data?.geoConfig) {
      setGeoConfig(data.geoConfig);
      setCurrentCoords(prevCoords => {
        if (prevCoords && prevCoords.latitude && prevCoords.longitude) {
          const dist = calculateDistance(
            prevCoords.latitude,
            prevCoords.longitude,
            parseFloat(data.geoConfig.latitude),
            parseFloat(data.geoConfig.longitude)
          );
          setDistanceToOffice(dist);
        }
        return prevCoords;
      });
    }
  });

  // Real-Time Requests SSE Listener for Fallback Compatibility
  useEffect(() => {
    if (!user) return;

    let eventSource = null;
    try {
      const sseUrl = `/api/requests/realtime-stream`;
      eventSource = new EventSource(sseUrl);

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (
            data.type === 'FIELD_VISIT_REQUEST_APPROVED' ||
            data.type === 'FIELD_VISIT_REQUEST_REJECTED' ||
            data.type === 'FIELD_VISIT_STATUS_UPDATED'
          ) {
            fetchData();
            if (data.type === 'FIELD_VISIT_REQUEST_APPROVED') {
              setMessage({
                type: 'success',
                text: `🎉 Field Visit Approved for today! You can now Punch In from the approved field location (${data.clientName || 'Client'}).`
              });
            } else if (data.type === 'FIELD_VISIT_REQUEST_REJECTED') {
              setMessage({
                type: 'error',
                text: `Field Visit request was declined by Admin.`
              });
            }
          }
        } catch (e) {
          console.error('SSE Message parsing error:', e);
        }
      };
    } catch (e) {
      console.warn('Realtime SSE unavailable:', e);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [user]);


  const fetchData = async () => {
    try {
      const [attData, geoData, reqData, todayReqData, fieldRes, shiftRes] = await Promise.all([
        api.get('/attendance/today'),
        api.get('/geo'),
        api.get('/requests/attendance/my'),
        api.get('/requests/attendance/today'),
        api.get('/requests/field-visit/today').catch(() => ({ request: null })),
        api.get('/shifts/my-shift').catch(() => ({ hasShift: false, shift: null }))
      ]);

      setTodayAttendance(attData.attendance || null);
      if (geoData.geoConfig) {
        setGeoConfig(geoData.geoConfig);
      }
      setAttendanceRequests({
        active: reqData.active || [],
        past: reqData.past || []
      });
      setTodayRequests({
        lateRequest: todayReqData.lateRequest || null,
        earlyRequest: todayReqData.earlyRequest || null
      });
      setTodayFieldVisit(fieldRes?.request || null);
      if (shiftRes && shiftRes.hasShift) {
        setMyShift(shiftRes.shift);
      } else {
        setMyShift(null);
      }
    } catch (err) {
      console.error('Error fetching attendance info:', err);
    }
  };

  // Open Field Visit Modal and capture device GPS coordinates
  const handleOpenFieldVisitModal = async () => {
    setFieldVisitModal({
      isOpen: true,
      clientName: '',
      clientDetails: '',
      reason: '',
      coords: null,
      locating: true,
      error: ''
    });

    try {
      const pos = await getCurrentPosition();
      setFieldVisitModal(prev => ({
        ...prev,
        coords: pos,
        locating: false,
        error: ''
      }));
    } catch (err) {
      setFieldVisitModal(prev => ({
        ...prev,
        locating: false,
        error: err.message || 'Unable to capture current location. Please ensure location permissions are enabled in your browser.'
      }));
    }
  };

  const handleRecaptureFieldVisitLocation = async () => {
    setFieldVisitModal(prev => ({ ...prev, locating: true, error: '' }));
    try {
      const pos = await getCurrentPosition();
      setFieldVisitModal(prev => ({ ...prev, coords: pos, locating: false, error: '' }));
    } catch (err) {
      setFieldVisitModal(prev => ({ ...prev, locating: false, error: err.message || 'Location capture failed.' }));
    }
  };

  const handleSubmitFieldVisit = async (e) => {
    e.preventDefault();
    if (!fieldVisitModal.clientName.trim()) {
      setFieldVisitModal(prev => ({ ...prev, error: 'Client / Organization Name is required.' }));
      return;
    }
    if (!fieldVisitModal.reason.trim()) {
      setFieldVisitModal(prev => ({ ...prev, error: 'Reason for Field Visit is required.' }));
      return;
    }
    if (!fieldVisitModal.coords) {
      setFieldVisitModal(prev => ({ ...prev, error: 'Current device GPS coordinates are required. Please allow location capture.' }));
      return;
    }

    setSubmittingFieldVisit(true);
    try {
      await api.post('/requests/field-visit', {
        clientName: fieldVisitModal.clientName.trim(),
        clientDetails: fieldVisitModal.clientDetails.trim(),
        reason: fieldVisitModal.reason.trim(),
        latitude: fieldVisitModal.coords.latitude,
        longitude: fieldVisitModal.coords.longitude,
        accuracy: fieldVisitModal.coords.accuracy
      });

      setMessage({
        type: 'success',
        text: `Field Visit request for ${fieldVisitModal.clientName.trim()} submitted to Admin/HR with status Pending!`
      });
      setFieldVisitModal(prev => ({ ...prev, isOpen: false }));
      fetchData();
    } catch (err) {
      setFieldVisitModal(prev => ({ ...prev, error: err.message || 'Failed to submit Field Visit request.' }));
    } finally {
      setSubmittingFieldVisit(false);
    }
  };


  // Locate User and compute distance
  const handleCheckLocation = async () => {
    const currentReqId = ++locationRequestIdRef.current;
    setLocating(true);
    setMessage({ type: 'info', text: 'Acquiring high-accuracy GPS position...' });

    try {
      const pos = await getCurrentPosition({
        onProgress: (p) => {
          if (currentReqId === locationRequestIdRef.current) {
            setMessage({
              type: 'info',
              text: `Refining GPS accuracy... ±${Math.round(p.accuracy)}m`
            });
          }
        }
      });

      if (currentReqId !== locationRequestIdRef.current) {
        return;
      }

      let dist = null;
      if (geoConfig && geoConfig.latitude && geoConfig.longitude) {
        dist = calculateDistance(
          pos.latitude,
          pos.longitude,
          parseFloat(geoConfig.latitude),
          parseFloat(geoConfig.longitude)
        );
      }

      setCurrentCoords(pos);
      setDistanceToOffice(dist);

      const radius = geoConfig?.radius_meters || 200;
      const isInside = dist !== null && dist <= radius;

      setMessage({
        type: isInside ? 'success' : 'info',
        text: `Location locked: [${pos.latitude.toFixed(5)}, ${pos.longitude.toFixed(5)}] with ±${Math.round(pos.accuracy)}m accuracy.${dist !== null ? ` Distance: ${dist}m to office.` : ''}`
      });
    } catch (err) {
      if (currentReqId === locationRequestIdRef.current) {
        setMessage({ type: 'error', text: err.message });
      }
    } finally {
      if (currentReqId === locationRequestIdRef.current) {
        setLocating(false);
      }
    }
  };

  // Open Request Modal
  // Late punch-in: capture current location first (verified against the geofence by the server)
  const captureRequestLocation = async () => {
    setRequestModal(prev => ({ ...prev, locating: true, locError: '', coords: null }));
    try {
      const pos = await getCurrentPosition({ enableHighAccuracy: true });
      setRequestModal(prev => ({ ...prev, locating: false, coords: pos, locError: '' }));
    } catch (err) {
      setRequestModal(prev => ({ ...prev, locating: false, coords: null, locError: err.message || 'Could not get your location. Allow location access and try again.' }));
    }
  };

  const openRequestModal = (type) => {
    const now = new Date();
    const timeString = formatISTTime(now).replace(' IST', '');
    setRequestModal({
      isOpen: true,
      type,
      date: getIndianTodayStr(now),
      requestedTime: timeString,
      reason: '',
      coords: null,
      locating: type === 'Late Punch-In',
      locError: ''
    });
    if (type === 'Late Punch-In') captureRequestLocation();
  };

  // Submit Late Punch-In or Early Check-Out Request
  const handleSubmitAttendanceRequest = async (e) => {
    e.preventDefault();
    if (!requestModal.reason.trim()) {
      setMessage({ type: 'error', text: 'Please provide a reason for the request.' });
      return;
    }
    const isLate = requestModal.type === 'Late Punch-In';
    if (isLate && !requestModal.coords) {
      setRequestModal(prev => ({ ...prev, locError: prev.locError || 'Your current location is needed to raise a punch-in request.' }));
      return;
    }

    setSubmittingRequest(true);
    try {
      const res = await api.post('/requests/attendance', {
        type: requestModal.type,
        date: requestModal.date,
        requestedTime: requestModal.requestedTime,
        reason: requestModal.reason.trim(),
        ...(isLate ? { latitude: requestModal.coords.latitude, longitude: requestModal.coords.longitude, accuracy: requestModal.coords.accuracy } : {})
      });

      setMessage({
        type: 'success',
        text: isLate
          ? 'Late punch-in request sent with your verified location. Once approved, punch in — your time counts from now.'
          : `${requestModal.type} request submitted to Admin successfully with status Pending!`
      });

      const newReqObj = {
        id: res.requestId,
        user_id: user?.id,
        type: requestModal.type,
        date: requestModal.date,
        date_str: requestModal.date,
        requested_time: requestModal.requestedTime,
        reason: requestModal.reason.trim(),
        status: 'Pending',
        created_at: new Date().toISOString()
      };
      setAttendanceRequests(prev => ({
        ...prev,
        active: [newReqObj, ...(prev.active || []).filter(r => r.id !== newReqObj.id)]
      }));

      setRequestModal({ ...requestModal, isOpen: false });
      fetchData();
    } catch (err) {
      if (isLate && (err.data?.outsideGeofence || err.data?.requiresLocation)) {
        setRequestModal(prev => ({ ...prev, locError: err.data.error || err.message }));
      } else {
        setMessage({ type: 'error', text: err.message || 'Failed to submit request.' });
      }
    } finally {
      setSubmittingRequest(false);
    }
  };

  // Trigger Face ID Check-In
  const promptFaceCheckIn = async () => {
    setMessage({ type: '', text: '' });

    // Admins bypass the geofence.
    if (user?.role === 'Admin') { setFaceModal({ isOpen: true, mode: 'check-in' }); return; }
    // A user with an approved Field Visit for today may punch from that location.
    if (todayFieldVisit && todayFieldVisit.status === 'Approved') { setFaceModal({ isOpen: true, mode: 'check-in' }); return; }

    // Always verify the live coordinates against the geofence before punching in.
    const reqId = ++locationRequestIdRef.current;
    setLocating(true);
    setMessage({ type: 'info', text: 'Verifying your location…' });
    try {
      const pos = await getCurrentPosition({ enableHighAccuracy: true });
      if (reqId !== locationRequestIdRef.current) return;

      let dist = null;
      if (geoConfig && geoConfig.latitude && geoConfig.longitude) {
        dist = calculateDistance(pos.latitude, pos.longitude, parseFloat(geoConfig.latitude), parseFloat(geoConfig.longitude));
      }
      setCurrentCoords(pos);
      setDistanceToOffice(dist);

      const radius = geoConfig?.radius_meters || 200;
      // Outside the geofence → stop here, show an error, do NOT open the face check.
      if (dist !== null && dist > radius) {
        setLocating(false);
        setMessage({
          type: 'error',
          text: `You're ${dist}m from the office — outside the ${radius}m punch-in zone. Move within range to punch in${isFieldVisitRole ? ", or use Field Visit if you're at a client location." : '.'}`
        });
        return;
      }

      // Verified inside the geofence (or no geofence configured) → allow punch-in.
      setLocating(false);
      setFaceModal({ isOpen: true, mode: 'check-in' });
    } catch (err) {
      if (reqId === locationRequestIdRef.current) {
        setLocating(false);
        setMessage({ type: 'error', text: err.message || 'Could not verify your location. Allow location access and try again.' });
      }
    }
  };

  // Trigger Face ID Check-Out
  const promptFaceCheckOut = () => {
    setMessage({ type: '', text: '' });
    setFaceModal({ isOpen: true, mode: 'check-out' });
  };

  // Perform Secure Check-in after Face Recognition Verification
  const executeCheckIn = async (biometricData) => {
    setLoading(true);
    setMessage({ type: '', text: '' });

    try {
      const pos = await getCurrentPosition();
      setCurrentCoords(pos);

      if (geoConfig && geoConfig.latitude && geoConfig.longitude) {
        const dist = calculateDistance(
          pos.latitude,
          pos.longitude,
          parseFloat(geoConfig.latitude),
          parseFloat(geoConfig.longitude)
        );
        setDistanceToOffice(dist);
      }

      const deviceFp = await getDeviceFingerprint();

      const res = await api.post('/attendance/check-in', {
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracy: pos.accuracy,
        deviceFingerprint: deviceFp,
        image: biometricData?.image,
        images: biometricData?.images,
        liveFaceVector: biometricData?.liveFaceVector
      });

      setMessage({
        type: 'success',
        text: `Biometric Identity Confirmed! ${res.message}`
      });
      fetchData();
    } catch (err) {
      if (err.status === 423) {
        setMessage({ type: 'error', text: 'Security Lockout Triggered: ' + (err.data?.reason || err.message) });
      } else if (err.data?.gpsRetry) {
        setMessage({ type: 'error', text: err.data?.error || 'Your GPS fix is not precise enough. Move to an open area and try again.' });
      } else if (err.data?.requiresLateRequest) {
        setMessage({ type: 'error', text: err.data?.error || 'Punch-in after shift cutoff requires Admin approval.' });
        openRequestModal('Late Punch-In');
      } else {
        setMessage({ type: 'error', text: err.data?.error || err.message || 'Check-in failed.' });
      }
    } finally {
      setLoading(false);
    }
  };

  // Perform Check-out after Face Recognition Verification
  const executeCheckOut = async (biometricData) => {
    setLoading(true);
    setMessage({ type: '', text: '' });

    try {
      const pos = await getCurrentPosition();
      setCurrentCoords(pos);

      if (geoConfig && geoConfig.latitude && geoConfig.longitude) {
        const dist = calculateDistance(
          pos.latitude,
          pos.longitude,
          parseFloat(geoConfig.latitude),
          parseFloat(geoConfig.longitude)
        );
        setDistanceToOffice(dist);
      }

      const deviceFp = await getDeviceFingerprint();

      const res = await api.post('/attendance/check-out', {
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracy: pos.accuracy,
        deviceFingerprint: deviceFp,
        image: biometricData?.image,
        images: biometricData?.images,
        liveFaceVector: biometricData?.liveFaceVector
      });
      setMessage({
        type: 'success',
        text: `Biometric Checkout Confirmed! ${res.message}`
      });
      fetchData();
    } catch (err) {
      if (err.status === 423) {
        setMessage({ type: 'error', text: 'Security Lockout Triggered: ' + (err.data?.reason || err.message) });
      } else if (err.data?.gpsRetry) {
        setMessage({ type: 'error', text: err.data?.error || 'Your GPS fix is not precise enough. Move to an open area and try again.' });
      } else if (err.data?.requiresEarlyRequest) {
        setMessage({ type: 'error', text: err.data?.error || 'Check-out before shift completion requires Admin approval.' });
        openRequestModal('Early Check-Out');
      } else {
        setMessage({ type: 'error', text: err.data?.error || err.message || 'Check-out failed.' });
      }
    } finally {
      setLoading(false);
    }
  };

  const isCheckedIn = !!todayAttendance?.check_in_time;
  // Sundays and Admin-marked company holidays: punch-in is closed
  const { holiday: todayHoliday } = useTodayHoliday();
  const isCheckedOut = !!todayAttendance?.check_out_time;

  // Verify the user's coordinates automatically on load (no click needed) so the
  // geofence status is known up front. The manual "Check location" button stays.
  const autoLocatedRef = useRef(false);
  useEffect(() => {
    if (autoLocatedRef.current) return;
    if (!geoConfig || !geoConfig.latitude) return;
    if (isCheckedIn) return;              // already punched in
    if (user?.role === 'Admin') return;   // admins bypass the geofence
    autoLocatedRef.current = true;
    handleCheckLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoConfig, isCheckedIn, user]);

  // -------------------------------------------------------------
  // Punch-In Eligibility & Status Logic (Shift-Aware)
  // -------------------------------------------------------------
  const punchInState = useMemo(() => {
    if (user?.role === 'Admin') {
      return { canPunchIn: true, statusText: 'On Time (Admin Bypass)', badgeColor: 'bg-emerald-100 text-emerald-800' };
    }
    // Admin-approved Field Visit today: always On Time, no Late Punch-In request needed
    if (todayFieldVisit?.status === 'Approved') {
      return { canPunchIn: true, statusText: 'On Time (Approved Field Visit)', badgeColor: 'bg-emerald-100 text-emerald-800', approved: true };
    }

    const istParts = getIstDateParts(currentTime);
    const hours = istParts.hour;
    const minutes = istParts.minute;
    const seconds = istParts.second;

    const startTime = myShift?.start_time ? String(myShift.start_time).slice(0, 5) : '09:00';
    const [startH, startM] = startTime.split(':').map(Number);
    const startTotalMinutes = startH * 60 + (startM || 0);

    const onTimeCutoffStr = myShift?.on_time_cutoff ? String(myShift.on_time_cutoff).slice(0, 5) : null;
    const lateCutoffStr = myShift?.late_cutoff ? String(myShift.late_cutoff).slice(0, 5) : null;
    const outOfTimeStr = myShift?.out_of_time_cutoff ? String(myShift.out_of_time_cutoff).slice(0, 5) : null;

    const onTimeCutoffMin = onTimeCutoffStr
      ? (parseInt(onTimeCutoffStr.slice(0, 2), 10) * 60 + parseInt(onTimeCutoffStr.slice(3, 5), 10))
      : (startTotalMinutes + 5);

    const lateCutoffMin = lateCutoffStr
      ? (parseInt(lateCutoffStr.slice(0, 2), 10) * 60 + parseInt(lateCutoffStr.slice(3, 5), 10))
      : (startTotalMinutes + 15);

    const outOfTimeMin = outOfTimeStr
      ? (parseInt(outOfTimeStr.slice(0, 2), 10) * 60 + parseInt(outOfTimeStr.slice(3, 5), 10))
      : lateCutoffMin;

    let currentTotalMinutes = hours * 60 + minutes;

    if (myShift?.is_overnight && hours < 12 && startH >= 12) {
      currentTotalMinutes += 24 * 60;
    }

    let effectiveOnTime = onTimeCutoffMin;
    let effectiveOutOfTime = outOfTimeMin;

    if (myShift?.is_overnight && onTimeCutoffMin < startTotalMinutes) effectiveOnTime += 24 * 60;
    if (myShift?.is_overnight && outOfTimeMin < startTotalMinutes) effectiveOutOfTime += 24 * 60;

    const currentTotalWithSec = currentTotalMinutes + (seconds / 60);
    const cutoffTimeStr = formatTime12h(myShift?.out_of_time_cutoff || myShift?.late_cutoff || `${Math.floor(effectiveOutOfTime / 60)}:${effectiveOutOfTime % 60}`);

    if (currentTotalWithSec > effectiveOutOfTime) {
      const lateReq = todayRequests.lateRequest;
      if (lateReq && lateReq.status === 'Approved') {
        return {
          canPunchIn: true,
          statusText: `Admin Approved Late Punch-In (${myShift?.name || 'Shift'})`,
          badgeColor: 'bg-emerald-100 text-emerald-800',
          approved: true,
          cutoffTimeStr
        };
      } else if (lateReq && lateReq.status === 'Pending') {
        return {
          canPunchIn: false,
          statusText: `Late Punch-In Pending Approval (${myShift?.name || 'Shift'})`,
          badgeColor: 'bg-purple-100 text-purple-800',
          pending: true,
          cutoffTimeStr
        };
      } else if (lateReq && lateReq.status === 'Rejected') {
        return {
          canPunchIn: false,
          statusText: `Late Request Rejected (${myShift?.name || 'Shift'})`,
          badgeColor: 'bg-rose-100 text-rose-800',
          rejected: true,
          cutoffTimeStr
        };
      } else {
        return {
          canPunchIn: false,
          statusText: `Punch-In Closed (After ${cutoffTimeStr}${myShift ? ` • ${myShift.name}` : ''})`,
          badgeColor: 'bg-rose-100 text-rose-800',
          requiresRequest: true,
          cutoffTimeStr
        };
      }
    } else if (currentTotalWithSec > effectiveOnTime) {
      return {
        canPunchIn: true,
        statusText: `Late Window (${myShift?.name || 'Shift'})`,
        badgeColor: 'bg-amber-100 text-amber-800',
        cutoffTimeStr
      };
    } else {
      return {
        canPunchIn: true,
        statusText: `On Time (${myShift?.name || 'Shift'})`,
        badgeColor: 'bg-emerald-100 text-emerald-800',
        cutoffTimeStr
      };
    }
  }, [currentTime, todayRequests, user, myShift, todayFieldVisit]);

  // -------------------------------------------------------------
  // Check-Out Shift Duration / 8-Hour Rule Logic
  // -------------------------------------------------------------
  const checkoutState = useMemo(() => {
    if (!isCheckedIn) return { canCheckout: false, text: 'Awaiting Check-in' };
    if (isCheckedOut) return { canCheckout: false, text: 'Completed' };
    if (user?.role === 'Admin') return { canCheckout: true, text: 'Ready for Checkout' };

    const checkInDate = new Date(todayAttendance.check_in_time);
    const requiredHours = myShift?.duration_hours || 8;
    const eligibleTime = new Date(checkInDate.getTime() + requiredHours * 60 * 60 * 1000);
    const isPastRequiredHours = currentTime >= eligibleTime;

    if (isPastRequiredHours) {
      return { canCheckout: true, eligibleTime, text: `${requiredHours} Hours Completed (Normal Checkout Available)` };
    }

    // Check for early checkout request approval
    const earlyReq = todayRequests.earlyRequest;
    if (earlyReq && earlyReq.status === 'Approved') {
      return {
        canCheckout: true,
        eligibleTime,
        text: `Admin Approved Early Checkout (${earlyReq.requested_time})`,
        approved: true
      };
    } else if (earlyReq && earlyReq.status === 'Pending') {
      return {
        canCheckout: false,
        eligibleTime,
        text: 'Early Checkout Request Pending Admin Approval',
        pending: true
      };
    } else if (earlyReq && earlyReq.status === 'Rejected') {
      return {
        canCheckout: false,
        eligibleTime,
        text: 'Early Checkout Request Rejected by Admin',
        rejected: true
      };
    }

    const remainingMs = eligibleTime - currentTime;
    const remHours = Math.floor(remainingMs / (1000 * 60 * 60));
    const remMins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
    const remSecs = Math.floor((remainingMs % (1000 * 60)) / 1000);

    return {
      canCheckout: false,
      eligibleTime,
      remainingStr: `${remHours}h ${remMins}m ${remSecs}s`,
      requiresEarlyRequest: true,
      text: `Normal Checkout Available at ${eligibleTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}${myShift ? ` (${myShift.name})` : ''}`
    };
  }, [isCheckedIn, isCheckedOut, todayAttendance, currentTime, todayRequests, user, myShift]);

  // ---- Presentation-only mappings (status → badge tone) ----
  const punchTone = punchInState.pending
    ? 'brand'
    : (punchInState.rejected || punchInState.requiresRequest)
      ? 'danger'
      : String(punchInState.badgeColor || '').includes('amber')
        ? 'warning'
        : 'success';
  const checkInBadgeText = todayAttendance?.status || punchInState.statusText;
  const checkInTone = todayAttendance?.status ? (STATUS_TONE[todayAttendance.status] || 'neutral') : punchTone;
  const checkoutTone = isCheckedOut
    ? 'success'
    : checkoutState.approved || checkoutState.canCheckout
      ? 'success'
      : checkoutState.pending
        ? 'brand'
        : checkoutState.rejected
          ? 'danger'
          : 'neutral';
  const geoRadius = geoConfig?.radius_meters || 500;
  const insideGeofence = distanceToOffice !== null && distanceToOffice <= geoRadius;
  const fieldVisitTone = todayFieldVisit?.status === 'Approved' ? 'success' : todayFieldVisit?.status === 'Pending' ? 'warning' : 'neutral';
  // Exact worked time as "Xh Ym": live while checked in, fixed once checked out.
  const workedLabel = (() => {
    let mins = 0;
    const inT = todayAttendance?.check_in_time ? new Date(todayAttendance.check_in_time).getTime() : NaN;
    if (!isNaN(inT)) {
      const endT = todayAttendance?.check_out_time ? new Date(todayAttendance.check_out_time).getTime() : currentTime.getTime();
      mins = Math.max(0, Math.floor((endT - inT) / 60000));
    } else if (todayAttendance?.working_hours) {
      mins = Math.round(Number(todayAttendance.working_hours) * 60) || 0;
    }
    return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
  })();
  const requestRows = [
    ...filteredActiveRequests.map((req) => ({ req, active: true })),
    ...filteredPastRequests.map((req) => ({ req, active: false }))
  ];

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow="Attendance"
        title="Today's attendance"
        description="Punch in and out with face verification. GPS geofence and registered-device checks run on every punch."
        meta={
          <>
            <Badge tone="neutral" icon={Calendar}>
              {currentTime.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'short', day: 'numeric' })}
            </Badge>
            <Badge tone="neutral" icon={Clock}>
              <span className="tabular-nums">
                {currentTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
              </span>
            </Badge>
            {user?.role !== 'Admin' && (
              <Badge tone={myShift ? 'brand' : 'neutral'}>
                {myShift
                  ? `${myShift.name} · ${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.end_time)}`
                  : 'No shift assigned'}
              </Badge>
            )}
          </>
        }
        actions={
          <Button
            variant="secondary"
            icon={Navigation}
            loading={locating}
            onClick={handleCheckLocation}
            disabled={locating}
            className="w-full sm:w-auto"
          >
            Verify current location
          </Button>
        }
      />

      {/* Messages */}
      {message.text && (
        <Callout
          tone={message.type === 'error' ? 'danger' : message.type === 'success' ? 'success' : 'info'}
          icon={message.type === 'error' ? AlertTriangle : message.type === 'success' ? CheckCircle2 : Navigation}
        >
          {message.text}
        </Callout>
      )}

      {/* Main Punch Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">

          {/* One-tap punch feature card */}
          <section className="relative overflow-hidden rounded-card bg-[linear-gradient(165deg,#0B2C5E_0%,#071F44_55%,#04132C_100%)] p-5 text-white shadow-[0_18px_36px_-18px_rgba(7,31,68,0.75)] sm:p-6" aria-labelledby="att-punch-title">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_55%_at_100%_0%,rgba(15,119,210,0.45),rgba(15,119,210,0)_65%),radial-gradient(80%_45%_at_0%_100%,rgba(12,98,180,0.35),rgba(12,98,180,0)_70%)]" aria-hidden="true" />
            <div className="relative flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="att-punch-title" className="text-base font-medium tracking-[-0.01em] text-white">
                  {!isCheckedIn ? 'Punch in' : !isCheckedOut ? 'Punch out' : 'Day complete'}
                </h2>
                <p className="mt-0.5 truncate text-[13px] text-white/60">
                  {currentTime.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'short', day: 'numeric' })}
                  {' · '}
                  <span className="tabular-nums">{currentTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}</span>
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white" aria-hidden="true"><ScanFace size={18} /></span>
            </div>

            <div className="relative mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="min-w-0">
                <p className="font-serif text-[40px] leading-none tabular-nums sm:text-[44px]">{workedLabel}</p>
                <p className="mt-2 text-sm text-white/70">
                  {isCheckedOut ? 'Worked today' : isCheckedIn ? `Worked so far · in at ${formatIsoToIst12h(todayAttendance.check_in_time)}` : 'Not punched in yet'}
                </p>
              </div>
              <p className="flex max-w-full items-center gap-2 text-[13px] text-white/80">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/80" aria-hidden="true" />
                <span className="min-w-0">{isCheckedIn ? (isCheckedOut ? 'Completed' : checkoutState.text) : checkInBadgeText}</span>
              </p>
            </div>

          {/* Action area */}
          <div className="relative mt-6 space-y-3">

            {/* Active Field Visit Status (Staff, Interns, Accountant & HR) */}
            {isFieldVisitRole && todayFieldVisit && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                    <MapPin size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-semibold text-ink">
                        {todayFieldVisit.status === 'Approved'
                          ? 'Field Visit Approved for Today'
                          : todayFieldVisit.status === 'Pending'
                            ? 'Field Visit Request Pending Review'
                            : `Field Visit ${todayFieldVisit.status}`}
                      </strong>
                      <Badge tone={fieldVisitTone} dot size="xs">{todayFieldVisit.status}</Badge>
                    </div>
                    <p className="mt-0.5 text-[13px] text-ink-3">
                      Client: <strong className="font-medium text-ink-2">{todayFieldVisit.client_name}</strong> {todayFieldVisit.status === 'Approved' ? '• Geofence exception active for approved destination' : '• Awaiting Admin authorization'}
                    </p>
                  </div>
                </div>

                {todayFieldVisit.status === 'Approved' && (
                  <Badge tone="success" icon={ShieldCheck} className="hidden sm:inline-flex">
                    Location Authorized
                  </Badge>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row">
              {!isCheckedIn && todayHoliday ? (
                <div role="status" className="flex w-full items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                    <CalendarOff size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">Punch-in is closed today</p>
                    <p className="text-[13px] text-ink-3">{todayHoliday.isSunday ? 'Sunday is a weekly off.' : `${todayHoliday.name} is a company holiday.`} See you on the next working day.</p>
                  </div>
                </div>
              ) : !isCheckedIn ? (
                punchInState.canPunchIn ? (
                  <div className="flex w-full flex-col gap-3 sm:flex-row">
                    <Button
                      size="xl"
                      icon={LogIn}
                      loading={loading}
                      onClick={promptFaceCheckIn}
                      disabled={loading}
                      className="w-full min-w-0 ring-1 ring-inset ring-white/20 sm:flex-1"
                    >
                      Punch in with face check
                    </Button>

                    {/* Field Visit Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <Button
                        variant="secondary"
                        size="touch"
                        icon={MapPin}
                        onClick={handleOpenFieldVisitModal}
                        className="w-full min-w-0 sm:w-auto"
                      >
                        Field visit
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="w-full space-y-2">
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <Button
                        size="xl"
                        icon={Send}
                        loading={submittingRequest}
                        onClick={() => openRequestModal('Late Punch-In')}
                        disabled={submittingRequest || punchInState.pending}
                        className="w-full min-w-0 ring-1 ring-inset ring-white/20 sm:flex-1"
                      >
                        {punchInState.pending ? 'Late punch-in pending review' : 'Request punch-in (admin approval)'}
                      </Button>

                      {/* Field Visit Button */}
                      {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                        <Button
                          variant="secondary"
                          size="touch"
                          icon={MapPin}
                          onClick={handleOpenFieldVisitModal}
                          className="w-full min-w-0 sm:w-auto"
                        >
                          Field visit
                        </Button>
                      )}
                    </div>
                    <p className="text-center text-[13px] text-white/70">
                      Normal punch-in is closed after {myShift?.policy?.out_of_time_threshold ? myShift.policy.out_of_time_threshold.replace(/^After\s*/i, '') : (punchInState.cutoffTimeStr || 'shift cutoff')}. Submit a Late Punch-In request for Admin approval.
                    </p>
                  </div>
                )
              ) : !isCheckedOut ? (
                <div className="w-full space-y-2">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <Button
                      variant="primary"
                      size="xl"
                      icon={LogOut}
                      loading={loading}
                      onClick={promptFaceCheckOut}
                      disabled={loading || !checkoutState.canCheckout}
                      className="w-full min-w-0 ring-1 ring-inset ring-white/20 sm:flex-1"
                    >
                      Punch out with face check
                    </Button>

                    {/* Field Visit Punch-Out Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <Button
                        variant="secondary"
                        size="touch"
                        icon={MapPin}
                        onClick={handleOpenFieldVisitModal}
                        title="Request Field Visit authorization for Punch-Out at your client location"
                        className="w-full min-w-0 sm:w-auto"
                      >
                        Field visit
                      </Button>
                    )}

                    {checkoutState.requiresEarlyRequest && (
                      <Button
                        variant="secondary"
                        size="touch"
                        icon={Send}
                        onClick={() => openRequestModal('Early Check-Out')}
                        disabled={checkoutState.pending}
                        className="w-full min-w-0 sm:w-auto"
                      >
                        {checkoutState.pending ? 'Early check-out pending' : 'Request early check-out'}
                      </Button>
                    )}
                  </div>

                  {checkoutState.requiresEarlyRequest && (
                    <p className="flex items-center justify-center gap-1.5 text-center text-[13px] text-white/70">
                      <Clock size={13} className="shrink-0" aria-hidden="true" />
                      <span>Normal checkout available after 8 hours ({checkoutState.eligibleTime?.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}). Remaining: <strong className="font-semibold tabular-nums text-white">{checkoutState.remainingStr}</strong>.</span>
                    </p>
                  )}

                  {/* Offsite guidance hint when outside office and no approved field visit exists */}
                  {distanceToOffice !== null && geoConfig && distanceToOffice > (geoConfig.radius_meters || 500) && (!todayFieldVisit || todayFieldVisit.status !== 'Approved') && isFieldVisitRole && (
                    <p className="flex items-start justify-center gap-1.5 text-center text-[13px] text-white/70">
                      <MapPin size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <span>You are currently outside the office geofence ({distanceToOffice}m away). If you are punching out from a client location, click <strong className="font-semibold text-white">Field Visit</strong> to submit authorization for this destination.</span>
                    </p>
                  )}
                </div>
              ) : (
                <div role="status" className="flex w-full items-center justify-center gap-2 rounded-lg border border-success-200 bg-success-50 px-4 py-3 text-sm font-semibold text-success-700">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <span>Attendance complete for today</span>
                </div>
              )}
            </div>
          </div>
          </section>

          {/* Today's session details */}
          <Card>
          <CardHeader
            icon={Clock}
            title="Today's session"
            description="Punch in and out with face verification"
          />

          <CardBody className="space-y-6">
            {/* Check-in · Check-out · Work hours */}
            <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="min-w-0 p-4">
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
                  <LogIn size={14} className="text-success-600" aria-hidden="true" />
                  Check in
                </p>
                <p className="mt-2 font-display text-[28px] font-bold leading-none tracking-tight tabular-nums text-ink">
                  {todayAttendance?.check_in_time
                    ? formatIsoToIst12h(todayAttendance.check_in_time)
                    : '--:--'}
                </p>
                <Badge tone={checkInTone} dot className="mt-3 max-w-full whitespace-normal! text-left">
                  {checkInBadgeText}
                </Badge>
              </div>

              <div className="min-w-0 p-4">
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
                  <LogOut size={14} className="text-ink-3" aria-hidden="true" />
                  Check out
                </p>
                <p className="mt-2 font-display text-[28px] font-bold leading-none tracking-tight tabular-nums text-ink">
                  {todayAttendance?.check_out_time
                    ? formatIsoToIst12h(todayAttendance.check_out_time)
                    : '--:--'}
                </p>
                <Badge tone={checkoutTone} className="mt-3 max-w-full whitespace-normal! text-left">
                  {isCheckedOut ? 'Completed' : checkoutState.text}
                </Badge>
              </div>

              <div className="min-w-0 p-4">
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
                  <Clock size={14} className="text-brand-500" aria-hidden="true" />
                  Work hours
                </p>
                <p className="mt-2 font-display text-[28px] font-bold leading-none tracking-tight tabular-nums text-brand-600">
                  {workedLabel}
                </p>
                <p className="mt-3 text-xs font-medium leading-5 tabular-nums text-ink-3">
                  {isCheckedOut ? 'Verified Duration' : checkoutState.remainingStr ? `${myShift?.duration_hours || 8}h Remaining: ${checkoutState.remainingStr}` : 'Verified Duration'}
                </p>
              </div>
            </div>

            {/* Shift timing rules (authoritative employee shift) */}
            {user?.role !== 'Admin' && (
              <div className="space-y-4">
                <SectionLabel
                  className="max-sm:flex-wrap max-sm:gap-y-1.5"
                  action={
                    <span className="flex items-center gap-2 text-[13px] font-medium tabular-nums text-ink-2">
                      {myShift?.is_overnight && <Badge tone="navy" size="xs">Overnight</Badge>}
                      {myShift
                        ? `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.end_time)}`
                        : 'No Schedule'}
                    </span>
                  }
                >
                  {myShift ? `Shift rules · ${myShift.name}` : 'No Shift Assigned'}
                </SectionLabel>

                {myShift ? (
                  <DescriptionList
                    columns={3}
                    items={[
                      {
                        label: 'On time',
                        value: (
                          <span className="inline-flex items-center gap-2 tabular-nums">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success-600" aria-hidden="true" />
                            {myShift.policy?.on_time_window || `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.on_time_cutoff)}`}
                          </span>
                        )
                      },
                      {
                        label: 'Late',
                        value: (
                          <span className="inline-flex items-center gap-2 tabular-nums">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-600" aria-hidden="true" />
                            {myShift.policy?.late_window || `${formatTime12h(myShift.on_time_cutoff)} – ${formatTime12h(myShift.late_cutoff)}`}
                          </span>
                        )
                      },
                      {
                        label: 'Request punch in',
                        value: (
                          <span className="inline-flex items-center gap-2 tabular-nums">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger-600" aria-hidden="true" />
                            {myShift.policy?.out_of_time_threshold || `After ${formatTime12h(myShift.out_of_time_cutoff || myShift.late_cutoff)}`}
                          </span>
                        )
                      }
                    ]}
                  />
                ) : (
                  <p className="text-[13px] text-ink-3">
                    No shift assigned. Please contact HR or Administrator for shift assignment.
                  </p>
                )}
              </div>
            )}
          </CardBody>
        </Card>
        </div>

        {/* Geofence & verification (1 col) */}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader
              icon={Radar}
              title="Office geofence"
              description="Your distance from the office zone"
            />
            <CardBody className="space-y-4">
              <DescriptionList
                columns={2}
                items={[
                  { label: 'Office zone', value: geoConfig?.name || 'Shm Technologies HQ' },
                  { label: 'Allowed radius', value: <span className="tabular-nums">{geoConfig?.radius_meters || 500}m</span> }
                ]}
              />

              {distanceToOffice !== null && (
                <div className={`rounded-lg border p-3.5 ${insideGeofence
                  ? 'border-success-200 bg-success-50 text-success-700'
                  : 'border-danger-200 bg-danger-50 text-danger-700'
                  }`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[13px] font-medium">Calculated distance</span>
                    <span className="shrink-0 font-display text-base font-bold tabular-nums">{distanceToOffice} meters</span>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs leading-5">
                    {insideGeofence
                      ? <><CheckCircle size={13} className="shrink-0" aria-hidden="true" /><span>Within authorized geofence perimeter.</span></>
                      : <><AlertTriangle size={13} className="shrink-0" aria-hidden="true" /><span>Out of geofence bounds! Check-in will be restricted.</span></>}
                  </p>
                </div>
              )}
            </CardBody>
            <CardFooter className="justify-start">
              <ShieldCheck size={14} className="shrink-0 text-brand-500" aria-hidden="true" />
              <span>Biometrics, GPS & registered machine verified on punch.</span>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader icon={ScanFace} title="Face verification" divider={false} />
            <CardBody className="pt-2">
              <p className="text-[13px] leading-5 text-ink-3">
                Every punch verifies against your enrolled facial biometric signature in our secure database. Wrong face or proxy punch attempts are blocked.
              </p>
            </CardBody>
          </Card>
        </div>

      </div>

      {/* Attendance Requests History */}
      <Card>
        <CardHeader
          icon={FileText}
          title="My attendance requests"
          description="Admin-authorized exception requests for timing windows."
          actions={
            <>
              <Button variant="secondary" size="sm" icon={LogIn} onClick={() => openRequestModal('Late Punch-In')}>
                Late punch-in
              </Button>
              <Button variant="secondary" size="sm" icon={LogOut} onClick={() => openRequestModal('Early Check-Out')}>
                Early check-out
              </Button>
            </>
          }
        />

        <Toolbar>
          {/* Filter (Today [Default] | All Time | Specific Date) */}
          <div className="flex items-center gap-2">
            <Filter size={14} className="text-ink-3" aria-hidden="true" />
            <label htmlFor="att-request-filter" className="sr-only">Filter requests</label>
            <select
              id="att-request-filter"
              value={requestFilter}
              onChange={(e) => setRequestFilter(e.target.value)}
              className={`${FIELD.select} h-8 w-auto text-[13px]`}
            >
              <option value="today">Today</option>
              <option value="all">All Time</option>
              <option value="specific">Specific Date</option>
            </select>
          </div>
          {requestFilter === 'specific' && (
            <div className="flex items-center gap-2">
              <label htmlFor="att-request-date" className="sr-only">Request date</label>
              <input
                id="att-request-date"
                type="date"
                value={specificFilterDate}
                onChange={(e) => setSpecificFilterDate(e.target.value)}
                className={`${FIELD.input} h-8 w-auto cursor-pointer text-[13px]`}
              />
            </div>
          )}
          <span className="ml-auto text-xs text-ink-3 tabular-nums">
            {requestRows.length} {requestRows.length === 1 ? 'request' : 'requests'}
          </span>
        </Toolbar>

        {filteredActiveRequests.length === 0 && filteredPastRequests.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No requests"
            description={
              requestFilter === 'today'
                ? 'No attendance exception requests for today.'
                : requestFilter === 'specific'
                  ? `No attendance exception requests found for ${specificFilterDate}.`
                  : 'No attendance exception requests submitted yet.'
            }
          />
        ) : (
          <Table caption="My attendance requests">
            <THead>
              <tr>
                <TH>Request</TH>
                <TH>Date</TH>
                <TH>Time</TH>
                <TH>Reason</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <tbody>
              {requestRows.map(({ req, active }) => (
                <TR key={`${active ? 'a' : 'p'}-${req.id}`}>
                  <TD className="whitespace-nowrap font-medium text-ink">{req.type}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{req.date_str || normalizeToLocalDateStr(req.date)}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{req.requested_time}</TD>
                  <TD className="min-w-[220px] max-w-[420px]">
                    <p className="break-anywhere text-[13px] leading-5 text-ink-2">"{req.reason}"</p>
                    {active ? (
                      <p className="mt-1 flex items-center gap-1 text-xs text-ink-3">
                        <Clock size={12} aria-hidden="true" />
                        <span>Submitted to Admin for review.</span>
                      </p>
                    ) : req.admin_remarks ? (
                      <p className="mt-1 text-xs leading-5 text-ink-3">
                        <strong className="font-semibold text-ink-2">Admin Remark:</strong> {req.admin_remarks}
                      </p>
                    ) : null}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {active ? (
                      <Badge tone="warning" dot>Pending Review</Badge>
                    ) : (
                      <Badge tone={REQUEST_TONE[req.status] || 'danger'} dot>{req.status}</Badge>
                    )}
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* ========================================================================= */}
      {/* Attendance Exception Request Modal (Late Punch-In / Early Check-Out) */}
      {/* ========================================================================= */}
      {requestModal.isOpen && createPortal(
        <div
          className={OVERLAY}
          onClick={(e) => { if (e.target === e.currentTarget && !submittingRequest) setRequestModal({ ...requestModal, isOpen: false }); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="att-request-title" className={`${PANEL} sm:max-w-lg`}>
            <div className={MODAL_HEADER}>
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                  <Send size={17} />
                </span>
                <div className="min-w-0">
                  <h2 id="att-request-title" className="font-display text-base font-semibold leading-6 text-ink">
                    Request {requestModal.type}
                  </h2>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Admin authorization request</p>
                </div>
              </div>
              <IconButton
                icon={X}
                label="Close"
                size="sm"
                onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
              />
            </div>

            <form onSubmit={handleSubmitAttendanceRequest} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Date" htmlFor="att-req-date">
                    <input
                      id="att-req-date"
                      type="date"
                      value={requestModal.date}
                      onChange={(e) => setRequestModal({ ...requestModal, date: e.target.value })}
                      required
                      readOnly={requestModal.type === 'Late Punch-In'}
                      className={`${FIELD.input} ${READONLY}`}
                    />
                  </Field>

                  <Field
                    label={requestModal.type === 'Late Punch-In' ? 'Punch-in time' : 'Requested time'}
                    htmlFor="att-req-time"
                    hint={requestModal.type === 'Late Punch-In' ? 'Recorded when you submit. After approval your working time counts from this moment.' : undefined}
                  >
                    <input
                      id="att-req-time"
                      type="text"
                      value={requestModal.type === 'Late Punch-In' ? `Now · ${requestModal.requestedTime}` : requestModal.requestedTime}
                      onChange={(e) => setRequestModal({ ...requestModal, requestedTime: e.target.value })}
                      placeholder="e.g. 09:30 AM or 03:30 PM"
                      required
                      readOnly={requestModal.type === 'Late Punch-In'}
                      className={`${FIELD.input} ${READONLY}`}
                    />
                  </Field>
                </div>

                {requestModal.type === 'Late Punch-In' && (
                  <div
                    role="status"
                    className={`flex flex-col gap-2 rounded-lg border px-3.5 py-3 text-[13px] leading-5 sm:flex-row sm:items-center sm:justify-between ${
                      requestModal.locError ? 'border-danger-200 bg-danger-50 text-danger-700'
                        : requestModal.coords ? 'border-success-200 bg-success-50 text-success-700'
                        : 'border-line bg-subtle text-ink-2'}`}
                  >
                    <span className="flex items-start gap-2">
                      {requestModal.locating ? <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
                        : requestModal.locError ? <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                        : <MapPin size={15} className="mt-0.5 shrink-0" aria-hidden="true" />}
                      <span>
                        {requestModal.locating ? 'Getting your current location…'
                          : requestModal.locError ? requestModal.locError
                          : requestModal.coords ? `Location captured (±${Math.round(requestModal.coords.accuracy || 0)} m). It’s checked against the office geofence when you submit.`
                          : 'Location needed to raise this request.'}
                      </span>
                    </span>
                    {!requestModal.locating && (
                      <Button variant="secondary" size="xs" icon={RefreshCw} onClick={captureRequestLocation} className="self-start max-sm:h-9 sm:self-auto">
                        {requestModal.coords ? 'Refresh' : 'Try again'}
                      </Button>
                    )}
                  </div>
                )}

                <Field label={`Reason for ${requestModal.type}`} htmlFor="att-req-reason">
                  <textarea
                    id="att-req-reason"
                    rows={3}
                    maxLength={500}
                    value={requestModal.reason}
                    onChange={(e) => setRequestModal({ ...requestModal, reason: e.target.value })}
                    placeholder={`Explain why you need ${requestModal.type.toLowerCase()} authorization...`}
                    required
                    className={FIELD.textarea}
                  />
                  <p className="mt-1.5 text-right text-xs tabular-nums text-ink-3">{(requestModal.reason || '').length}/500</p>
                </Field>

                <div className="rounded-lg border border-line bg-subtle px-4 py-3 text-[13px] leading-5">
                  <p className="flex items-center gap-1.5 font-semibold text-ink">
                    <ShieldCheck size={14} className="text-brand-500" aria-hidden="true" />
                    <span>Security and approval</span>
                  </p>
                  <p className="mt-1 text-ink-3">
                    This request will be sent directly to <strong className="font-semibold text-ink-2">Admin</strong> for evaluation. If approved, time restrictions are lifted, but <strong className="font-semibold text-ink-2">Face Recognition, Geolocation, and Registered Device</strong> security checks still apply.
                  </p>
                </div>
              </div>

              <div className={MODAL_FOOTER}>
                <Button
                  variant="secondary"
                  onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  icon={Send}
                  loading={submittingRequest}
                  disabled={submittingRequest || (requestModal.type === 'Late Punch-In' && (requestModal.locating || !requestModal.coords))}
                >
                  Submit request
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}


      {/* Field Visit Request Modal */}
      {fieldVisitModal.isOpen && createPortal(
        <div
          className={OVERLAY}
          onClick={(e) => { if (e.target === e.currentTarget && !submittingFieldVisit) setFieldVisitModal({ ...fieldVisitModal, isOpen: false }); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="att-fv-title" className={`${PANEL} sm:max-w-2xl`}>
            <div className={MODAL_HEADER}>
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                  <MapPin size={17} />
                </span>
                <div className="min-w-0">
                  <h2 id="att-fv-title" className="font-display text-base font-semibold leading-6 text-ink">
                    Field visit request
                  </h2>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-3">On-duty permission request</p>
                </div>
              </div>
              <IconButton
                icon={X}
                label="Close"
                size="sm"
                onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
              />
            </div>

            <form onSubmit={handleSubmitFieldVisit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
                {/* Error Display */}
                {fieldVisitModal.error && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-[13px] font-medium leading-5 text-danger-700">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>{fieldVisitModal.error}</span>
                  </div>
                )}

                {/* Location capture */}
                <div className="space-y-3 rounded-lg border border-line bg-subtle p-4">
                  <SectionLabel
                    action={
                      <button
                        type="button"
                        onClick={handleRecaptureFieldVisitLocation}
                        disabled={fieldVisitModal.locating}
                        className={buttonClass({ variant: 'ghost', size: 'xs', className: 'text-brand-500 hover:text-brand-600 max-sm:h-9' })}
                      >
                        <RefreshCw size={12} className={fieldVisitModal.locating ? 'animate-spin' : ''} aria-hidden="true" />
                        <span>{fieldVisitModal.locating ? 'Locating...' : 'Refresh GPS'}</span>
                      </button>
                    }
                  >
                    Current location
                  </SectionLabel>

                  {fieldVisitModal.locating ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <Skeleton className="h-14 rounded-lg" />
                        <Skeleton className="h-14 rounded-lg" />
                      </div>
                      <p className="flex items-center justify-center gap-2 text-[13px] text-ink-3">
                        <Loader2 size={14} className="animate-spin text-brand-500" aria-hidden="true" />
                        <span>Capturing high-accuracy device coordinates...</span>
                      </p>
                    </div>
                  ) : fieldVisitModal.coords ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="min-w-0 rounded-lg border border-line bg-surface p-3">
                          <span className="block text-xs font-medium text-ink-3">Latitude</span>
                          <strong className="mt-0.5 block break-all text-sm font-semibold tabular-nums text-ink">{fieldVisitModal.coords.latitude.toFixed(6)}</strong>
                        </div>
                        <div className="min-w-0 rounded-lg border border-line bg-surface p-3">
                          <span className="block text-xs font-medium text-ink-3">Longitude</span>
                          <strong className="mt-0.5 block break-all text-sm font-semibold tabular-nums text-ink">{fieldVisitModal.coords.longitude.toFixed(6)}</strong>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs text-ink-3 max-sm:flex-wrap max-sm:gap-y-1.5">
                        <Badge tone="success" icon={CheckCircle2} size="xs">Device GPS locked</Badge>
                        <span className="tabular-nums">Accuracy: ±{Math.round(fieldVisitModal.coords.accuracy || 10)}m</span>
                      </div>
                    </div>
                  ) : (
                    <p className="py-1 text-center text-[13px] font-medium text-danger-700">
                      Location not captured. Click "Refresh GPS" to grant location access.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Field label="Client / destination name" required htmlFor="att-fv-client">
                    <input
                      id="att-fv-client"
                      type="text"
                      placeholder="e.g. Acme Corp / TechCorp Hub"
                      value={fieldVisitModal.clientName}
                      onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientName: e.target.value })}
                      required
                      className={FIELD.input}
                    />
                  </Field>

                  <Field label="Client / company details (optional)" htmlFor="att-fv-details">
                    <input
                      id="att-fv-details"
                      type="text"
                      maxLength={1000}
                      placeholder="e.g. Building A, 4th Floor, Electronic City"
                      value={fieldVisitModal.clientDetails}
                      onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientDetails: e.target.value })}
                      className={FIELD.input}
                    />
                  </Field>
                </div>

                <Field label="Reason for field visit" required htmlFor="att-fv-reason">
                  <textarea
                    id="att-fv-reason"
                    rows={3}
                    maxLength={1000}
                    placeholder="Describe client meeting, onsite deployment, audit, or service visit details..."
                    value={fieldVisitModal.reason}
                    onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, reason: e.target.value })}
                    required
                    className={FIELD.textarea}
                  />
                  <p className="mt-1.5 text-right text-xs tabular-nums text-ink-3">{(fieldVisitModal.reason || '').length}/1000</p>
                </Field>

                <div className="rounded-lg border border-line bg-subtle px-4 py-3 text-[13px] leading-5">
                  <p className="flex items-center gap-1.5 font-semibold text-ink">
                    <ShieldCheck size={14} className="text-brand-500" aria-hidden="true" />
                    <span>How field visit attendance works</span>
                  </p>
                  <p className="mt-1 text-ink-3">
                    Once Admin/HR approves this request, you will be authorized to perform <strong className="font-semibold text-ink-2">Biometric Face Punch-In and Punch-Out</strong> from this client location for today.
                  </p>
                </div>
              </div>

              <div className={MODAL_FOOTER}>
                <Button
                  variant="secondary"
                  onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  icon={Send}
                  loading={submittingFieldVisit}
                  disabled={submittingFieldVisit || fieldVisitModal.locating || !fieldVisitModal.coords}
                >
                  Submit field visit request
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Biometric Face Recognition Attendance Modal */}
      <FaceAttendanceModal
        isOpen={faceModal.isOpen}
        mode={faceModal.mode}
        onClose={() => setFaceModal({ ...faceModal, isOpen: false })}
        onSuccess={(bioData) => {
          if (faceModal.mode === 'check-in') {
            executeCheckIn(bioData);
          } else {
            executeCheckOut(bioData);
          }
        }}
      />

    </div>
  );
}
