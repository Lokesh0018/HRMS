import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  MapPin, Clock, ShieldCheck, AlertTriangle, CheckCircle,
  Loader2, LogIn, LogOut, Navigation, Cpu, Globe, RefreshCw,
  Sparkles, CheckCircle2, Radar, Compass, FileText, Send, X,
  AlertCircle, ChevronRight, Lock, Check, UserCheck, Filter, Calendar, CalendarOff
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { getDeviceFingerprint } from '../../utils/deviceFingerprint';
import FaceAttendanceModal from '../../components/modals/FaceAttendanceModal';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';
import { getIndianTodayStr, formatISTTime, formatISTTime12h } from '../../utils/timezone';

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
const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const STAT_LABEL = 'block text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const PILL = 'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold';
const BTN = 'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50';
const BTN_SM = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50';
const BTN_GHOST = 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
const FIELD_LABEL = 'mb-1.5 block text-xs font-semibold text-slate-700';
const INPUT = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const TEXTAREA = 'w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-[13px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4';
const PANEL = 'shm-menu flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl';
const MODAL_HEADER_BG = 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)';
const CLOSE_BTN = 'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white';
const FOOTER = 'flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6';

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
  }, [currentTime, todayRequests, user, myShift]);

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

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* Banner */}
      <div
        className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm"
        style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Clock size={12} />
              Attendance
            </span>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">
              Smart geofenced check-in
            </h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              Real-time GPS geofence and registered device verification are active.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCheckLocation}
            disabled={locating}
            className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {locating ? <Loader2 size={15} className="animate-spin" /> : <Navigation size={15} />}
            <span>Verify current location</span>
          </button>
        </div>
      </div>

      {/* Messages */}
      {message.text && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${message.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' :
            message.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
              'border-blue-200 bg-blue-50 text-[#1A56B7]'
            }`}
        >
          {message.type === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> :
            message.type === 'success' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> :
              <Navigation size={16} className="mt-0.5 shrink-0" />}
          <span className="leading-relaxed">{message.text}</span>
        </div>
      )}

      {/* Main Punch Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

        {/* Punch In / Out Action Panel (2 Cols) */}
        <div className={`${CARD} flex flex-col justify-between lg:col-span-2`}>
          <div>
            <div className="flex flex-col gap-2.5 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex items-center gap-2.5">
                <Clock size={18} className="text-[#246BDE]" />
                <div>
                  <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Today's session</h2>
                  <p className="text-xs text-slate-500">Punch in and out with face verification</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-slate-200 bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
                  {currentTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                </span>
                <span className="rounded-full border border-slate-200 bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {currentTime.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'short', day: 'numeric' })}
                </span>
              </div>
            </div>

            <div className="space-y-5 px-5 py-5 sm:px-6">
              {/* Status Timeline */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className={STAT_LABEL}>Check in</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-100 bg-emerald-50 text-emerald-600"><LogIn size={15} /></span>
                  </div>
                  <span className="mt-1 block font-display text-2xl font-bold tabular-nums text-[#0F172A]">
                    {todayAttendance?.check_in_time
                      ? formatIsoToIst12h(todayAttendance.check_in_time)
                      : '--:--'}
                  </span>
                  <span className={`mt-2 inline-block max-w-full break-words rounded-full px-2 py-0.5 text-[11px] font-semibold ${todayAttendance?.status === 'Late' ? 'bg-amber-100 text-amber-800' :
                    todayAttendance?.status === 'Present' ? 'bg-emerald-100 text-emerald-800' : punchInState.badgeColor
                    }`}>
                    {todayAttendance?.status || punchInState.statusText}
                  </span>
                </div>

                <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className={STAT_LABEL}>Check out</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-100 bg-amber-50 text-amber-600"><LogOut size={15} /></span>
                  </div>
                  <span className="mt-1 block font-display text-2xl font-bold tabular-nums text-[#0F172A]">
                    {todayAttendance?.check_out_time
                      ? formatIsoToIst12h(todayAttendance.check_out_time)
                      : '--:--'}
                  </span>
                  <span className="mt-2 inline-block max-w-full break-words rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    {isCheckedOut ? 'Completed' : checkoutState.text}
                  </span>
                </div>

                <div className="min-w-0 rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className={STAT_LABEL}>Work hours</span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]"><Clock size={15} /></span>
                  </div>
                  <span className="mt-1 block font-display text-2xl font-bold tabular-nums text-[#246BDE]">
                    {(() => {
                      // Exact worked time as "Xh Ym": live while checked in, fixed once checked out.
                      let mins = 0;
                      const inT = todayAttendance?.check_in_time ? new Date(todayAttendance.check_in_time).getTime() : NaN;
                      if (!isNaN(inT)) {
                        const endT = todayAttendance?.check_out_time ? new Date(todayAttendance.check_out_time).getTime() : currentTime.getTime();
                        mins = Math.max(0, Math.floor((endT - inT) / 60000));
                      } else if (todayAttendance?.working_hours) {
                        mins = Math.round(Number(todayAttendance.working_hours) * 60) || 0;
                      }
                      return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
                    })()}
                  </span>
                  <span className="mt-2 inline-block max-w-full break-words rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                    {isCheckedOut ? 'Verified Duration' : checkoutState.remainingStr ? `${myShift?.duration_hours || 8}h Remaining: ${checkoutState.remainingStr}` : 'Verified Duration'}
                  </span>
                </div>
              </div>

              {/* Dynamic Shift & Attendance Timing Rules (Authoritative Employee Shift) */}
              {user?.role !== 'Admin' && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="text-[#246BDE]" />
                      <span className="text-xs font-semibold text-[#0F172A]">
                        {myShift ? myShift.name : 'No Shift Assigned'}
                      </span>
                      {myShift?.is_overnight && (
                        <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          Overnight
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-slate-700">
                      {myShift
                        ? `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.end_time)}`
                        : 'No Schedule'}
                    </span>
                  </div>

                  {myShift ? (
                    <div className="grid grid-cols-1 gap-2 text-[11px] text-slate-700 sm:grid-cols-3">
                      <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-900">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"></span>
                        <span><strong className="font-semibold">{myShift.policy?.on_time_window || `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.on_time_cutoff)}`}:</strong> On Time</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"></span>
                        <span><strong className="font-semibold">{myShift.policy?.late_window || `${formatTime12h(myShift.on_time_cutoff)} – ${formatTime12h(myShift.late_cutoff)}`}:</strong> Late</span>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-rose-900">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500"></span>
                        <span><strong className="font-semibold">{myShift.policy?.out_of_time_threshold || `After ${formatTime12h(myShift.out_of_time_cutoff || myShift.late_cutoff)}`}:</strong> Request Punch In</span>
                      </div>
                    </div>
                  ) : (
                    <div className="py-0.5 text-[11px] text-slate-500">
                      No shift assigned. Please contact HR or Administrator for shift assignment.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3 border-t border-slate-100 px-5 py-4 sm:px-6">

            {/* Active Field Visit Status Banner (Staff, Interns, Accountant & HR) */}
            {isFieldVisitRole && todayFieldVisit && (
              <div className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${todayFieldVisit.status === 'Approved'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : todayFieldVisit.status === 'Pending'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}>
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-slate-200">
                    <MapPin size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-xs font-semibold">
                        {todayFieldVisit.status === 'Approved'
                          ? 'Field Visit Approved for Today'
                          : todayFieldVisit.status === 'Pending'
                            ? 'Field Visit Request Pending Review'
                            : `Field Visit ${todayFieldVisit.status}`}
                      </strong>
                      <span className={`${PILL} ${todayFieldVisit.status === 'Approved'
                          ? 'border-emerald-200 bg-white text-emerald-700'
                          : todayFieldVisit.status === 'Pending'
                            ? 'border-amber-200 bg-white text-amber-700'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${todayFieldVisit.status === 'Approved' ? 'bg-emerald-500' : todayFieldVisit.status === 'Pending' ? 'bg-amber-500' : 'bg-slate-400'}`} />
                        {todayFieldVisit.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Client: <strong className="font-semibold">{todayFieldVisit.client_name}</strong> {todayFieldVisit.status === 'Approved' ? '• Geofence exception active for approved destination' : '• Awaiting Admin authorization'}
                    </p>
                  </div>
                </div>

                {todayFieldVisit.status === 'Approved' && (
                  <span className="hidden shrink-0 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white sm:inline-flex">
                    Location Authorized
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row">
              {!isCheckedIn && todayHoliday ? (
                <div role="status" className="flex w-full items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-amber-600 ring-1 ring-amber-200" aria-hidden="true">
                    <CalendarOff size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0B1B3A]">Punch-in is closed today</p>
                    <p className="text-xs text-amber-900/80">{todayHoliday.isSunday ? 'Sunday is a weekly off.' : `${todayHoliday.name} is a company holiday.`} See you on the next working day.</p>
                  </div>
                </div>
              ) : !isCheckedIn ? (
                punchInState.canPunchIn ? (
                  <div className="flex w-full flex-col gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={promptFaceCheckIn}
                      disabled={loading}
                      className={`${BTN} flex-1 bg-[#246BDE] text-sm text-white hover:bg-[#1A56B7]`}
                    >
                      {loading ? <Loader2 size={17} className="animate-spin" /> : <LogIn size={17} />}
                      <span>Punch in with face check</span>
                    </button>

                    {/* Field Visit Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <button
                        type="button"
                        onClick={handleOpenFieldVisitModal}
                        className={`${BTN} ${BTN_GHOST}`}
                      >
                        <MapPin size={16} className="text-[#246BDE]" />
                        <span>Field visit</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="w-full space-y-2">
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => openRequestModal('Late Punch-In')}
                        disabled={submittingRequest || punchInState.pending}
                        className={`${BTN} flex-1 bg-rose-600 text-sm text-white hover:bg-rose-700`}
                      >
                        {submittingRequest ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                        <span>{punchInState.pending ? 'Late punch-in pending review' : 'Request punch-in (admin approval)'}</span>
                      </button>

                      {/* Field Visit Button */}
                      {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                        <button
                          type="button"
                          onClick={handleOpenFieldVisitModal}
                          className={`${BTN} ${BTN_GHOST}`}
                        >
                          <MapPin size={16} className="text-[#246BDE]" />
                          <span>Field visit</span>
                        </button>
                      )}
                    </div>
                    <p className="text-center text-[11px] text-slate-500">
                      Normal punch-in is closed after {myShift?.policy?.out_of_time_threshold ? myShift.policy.out_of_time_threshold.replace(/^After\s*/i, '') : (punchInState.cutoffTimeStr || 'shift cutoff')}. Submit a Late Punch-In request for Admin approval.
                    </p>
                  </div>
                )
              ) : !isCheckedOut ? (
                <div className="w-full space-y-2">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={promptFaceCheckOut}
                      disabled={loading || !checkoutState.canCheckout}
                      className={`${BTN} flex-1 bg-[#0B1B3A] text-sm text-white hover:bg-[#102A5A]`}
                    >
                      {loading ? <Loader2 size={17} className="animate-spin" /> : <LogOut size={17} />}
                      <span>Punch out with face check</span>
                    </button>

                    {/* Field Visit Punch-Out Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <button
                        type="button"
                        onClick={handleOpenFieldVisitModal}
                        className={`${BTN} ${BTN_GHOST}`}
                        title="Request Field Visit authorization for Punch-Out at your client location"
                      >
                        <MapPin size={16} className="text-[#246BDE]" />
                        <span>Field visit</span>
                      </button>
                    )}

                    {checkoutState.requiresEarlyRequest && (
                      <button
                        type="button"
                        onClick={() => openRequestModal('Early Check-Out')}
                        disabled={checkoutState.pending}
                        className={`${BTN} border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100`}
                      >
                        <Send size={15} />
                        <span>{checkoutState.pending ? 'Early check-out pending' : 'Request early check-out'}</span>
                      </button>
                    )}
                  </div>

                  {checkoutState.requiresEarlyRequest && (
                    <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500">
                      <Clock size={12} className="shrink-0" />
                      <span>Normal checkout available after 8 hours ({checkoutState.eligibleTime?.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}). Remaining: <strong className="font-semibold tabular-nums text-slate-700">{checkoutState.remainingStr}</strong>.</span>
                    </p>
                  )}

                  {/* Offsite guidance hint when outside office and no approved field visit exists */}
                  {distanceToOffice !== null && geoConfig && distanceToOffice > (geoConfig.radius_meters || 500) && (!todayFieldVisit || todayFieldVisit.status !== 'Approved') && isFieldVisitRole && (
                    <p className="flex items-start justify-center gap-1.5 text-center text-[11px] text-slate-500">
                      <MapPin size={12} className="mt-0.5 shrink-0" />
                      <span>You are currently outside the office geofence ({distanceToOffice}m away). If you are punching out from a client location, click <strong className="font-semibold text-slate-700">Field Visit</strong> to submit authorization for this destination.</span>
                    </p>
                  )}
                </div>
              ) : (
                <div role="status" className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-semibold text-emerald-700">
                  <CheckCircle2 size={18} />
                  <span>Attendance complete for today</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Geofence & Hardware Panel (1 Col) */}
        <div className="flex flex-col gap-6">
          <div className={CARD}>
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
              <Radar size={18} className="text-[#246BDE]" />
              <div>
                <h3 className="font-display text-[16px] font-bold text-[#0B1B3A]">Office geofence</h3>
                <p className="text-xs text-slate-500">Your distance from the office zone</p>
              </div>
            </div>

            <div className="space-y-3 px-5 py-4">
              <div className="space-y-1 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5">
                <span className={STAT_LABEL}>Office zone</span>
                <p className="text-sm font-semibold text-[#0F172A]">{geoConfig?.name || 'Shm Technologies HQ'}</p>
                <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
                  <span>Allowed radius</span>
                  <span className="font-semibold tabular-nums text-[#246BDE]">{geoConfig?.radius_meters || 500}m</span>
                </div>
              </div>

              {distanceToOffice !== null && (
                <div className={`rounded-lg border p-3.5 ${distanceToOffice <= (geoConfig?.radius_meters || 500)
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Calculated distance</span>
                    <span className="text-sm font-bold tabular-nums">{distanceToOffice} meters</span>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-[11px] leading-relaxed">
                    {distanceToOffice <= (geoConfig?.radius_meters || 500)
                      ? <><CheckCircle size={12} className="shrink-0" /><span>Within authorized geofence perimeter.</span></>
                      : <><AlertTriangle size={12} className="shrink-0" /><span>Out of geofence bounds! Check-in will be restricted.</span></>}
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1 text-[11px] text-slate-500">
                <ShieldCheck size={14} className="shrink-0 text-[#246BDE]" />
                <span>Biometrics, GPS & registered machine verified on punch.</span>
              </div>
            </div>
          </div>

          <div className={`${CARD} space-y-2 p-5`}>
            <span className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-100 bg-indigo-50 text-indigo-600"><Cpu size={15} /></span>
              <span className="font-display text-[15px] font-bold text-[#0B1B3A]">Face verification</span>
            </span>
            <p className="text-xs leading-relaxed text-slate-600">
              Every punch verifies against your enrolled facial biometric signature in our secure database. Wrong face or proxy punch attempts are blocked.
            </p>
          </div>
        </div>

      </div>

      {/* Attendance Requests History Section */}
      <div className={CARD}>
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <FileText size={18} className="text-[#246BDE]" />
            <div>
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">My attendance requests</h2>
              <p className="text-xs text-slate-500">Admin-authorized exception requests for timing windows.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Dropdown (Today [Default] | All Time | Specific Date) */}
            <div className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5">
              <Filter size={13} className="text-slate-400" />
              <label htmlFor="att-request-filter" className="sr-only">Filter requests</label>
              <select
                id="att-request-filter"
                value={requestFilter}
                onChange={(e) => setRequestFilter(e.target.value)}
                className="cursor-pointer bg-transparent text-xs font-semibold text-slate-700 outline-none"
              >
                <option value="today">Today</option>
                <option value="all">All Time</option>
                <option value="specific">Specific Date</option>
              </select>
              {requestFilter === 'specific' && (
                <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                  <Calendar size={12} className="text-[#246BDE]" />
                  <label htmlFor="att-request-date" className="sr-only">Request date</label>
                  <input
                    id="att-request-date"
                    type="date"
                    value={specificFilterDate}
                    onChange={(e) => setSpecificFilterDate(e.target.value)}
                    className="cursor-pointer bg-transparent text-[11px] font-semibold text-slate-900 outline-none"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openRequestModal('Late Punch-In')}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
            >
              <LogIn size={13} className="text-[#246BDE]" />
              Late punch-in
            </button>
            <button
              type="button"
              onClick={() => openRequestModal('Early Check-Out')}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
            >
              <LogOut size={13} className="text-amber-600" />
              Early check-out
            </button>
          </div>
        </div>

        <div className="px-5 py-5 sm:px-6">
          {filteredActiveRequests.length === 0 && filteredPastRequests.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
                <FileText size={18} />
              </span>
              <p className="mt-3 text-sm font-semibold text-[#0F172A]">No requests</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {requestFilter === 'today'
                  ? 'No attendance exception requests for today.'
                  : requestFilter === 'specific'
                    ? `No attendance exception requests found for ${specificFilterDate}.`
                    : 'No attendance exception requests submitted yet.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Active Requests */}
              {filteredActiveRequests.map((req) => (
                <div key={req.id} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={`${PILL} border-amber-200 bg-amber-50 text-amber-700`}>
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      {req.type} • Pending Review
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                      {req.date_str || normalizeToLocalDateStr(req.date)} ({req.requested_time})
                    </span>
                  </div>
                  <p className="break-anywhere text-xs leading-relaxed text-slate-700">
                    "{req.reason}"
                  </p>
                  <div className="flex items-center gap-1 pt-1 text-[11px] font-medium text-amber-700">
                    <Clock size={11} />
                    <span>Submitted to Admin for review.</span>
                  </div>
                </div>
              ))}

              {/* Past Requests */}
              {filteredPastRequests.map((req) => (
                <div key={req.id} className="space-y-2 rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={`${PILL} ${req.status === 'Approved' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' :
                      req.status === 'Completed' ? 'border-blue-200 bg-blue-50 text-[#1A56B7]' :
                        'border-rose-200 bg-rose-50 text-rose-700'
                      }`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${req.status === 'Approved' ? 'bg-emerald-500' : req.status === 'Completed' ? 'bg-[#246BDE]' : 'bg-rose-500'}`} />
                      {req.type} • {req.status}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                      {req.date_str || normalizeToLocalDateStr(req.date)} ({req.requested_time})
                    </span>
                  </div>
                  <p className="break-anywhere text-xs leading-relaxed text-slate-700">
                    "{req.reason}"
                  </p>
                  {req.admin_remarks && (
                    <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-2.5 text-[11px] text-slate-600">
                      <strong className="font-semibold text-slate-800">Admin Remark:</strong> {req.admin_remarks}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* Attendance Exception Request Modal (Late Punch-In / Early Check-Out) */}
      {/* ========================================================================= */}
      {requestModal.isOpen && createPortal(
        <div
          className={OVERLAY}
          onClick={(e) => { if (e.target === e.currentTarget && !submittingRequest) setRequestModal({ ...requestModal, isOpen: false }); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="att-request-title" className={`${PANEL} max-w-lg`}>
            <div className="flex items-start justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: MODAL_HEADER_BG }}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Send size={17} />
                </span>
                <div className="min-w-0">
                  <h3 id="att-request-title" className="font-display text-lg font-bold leading-tight">
                    Request {requestModal.type}
                  </h3>
                  <p className="text-xs text-slate-300">Admin authorization request</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
                aria-label="Close"
                className={CLOSE_BTN}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitAttendanceRequest} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="att-req-date" className={FIELD_LABEL}>
                      Date
                    </label>
                    <input
                      id="att-req-date"
                      type="date"
                      value={requestModal.date}
                      onChange={(e) => setRequestModal({ ...requestModal, date: e.target.value })}
                      required
                      readOnly={requestModal.type === 'Late Punch-In'}
                      className={`${INPUT} ${requestModal.type === 'Late Punch-In' ? 'cursor-not-allowed bg-slate-100 text-slate-600' : ''}`}
                    />
                  </div>

                  <div>
                    <label htmlFor="att-req-time" className={FIELD_LABEL}>
                      {requestModal.type === 'Late Punch-In' ? 'Punch-in time' : 'Requested time'}
                    </label>
                    <input
                      id="att-req-time"
                      type="text"
                      value={requestModal.type === 'Late Punch-In' ? `Now · ${requestModal.requestedTime}` : requestModal.requestedTime}
                      onChange={(e) => setRequestModal({ ...requestModal, requestedTime: e.target.value })}
                      placeholder="e.g. 09:30 AM or 03:30 PM"
                      required
                      readOnly={requestModal.type === 'Late Punch-In'}
                      className={`${INPUT} ${requestModal.type === 'Late Punch-In' ? 'cursor-not-allowed bg-slate-100 text-slate-600' : ''}`}
                    />
                    {requestModal.type === 'Late Punch-In' && (
                      <p className="mt-1 text-[11px] leading-snug text-slate-500">Recorded when you submit. After approval your working time counts from this moment.</p>
                    )}
                  </div>
                </div>

                {requestModal.type === 'Late Punch-In' && (
                  <div
                    role="status"
                    className={`flex flex-col gap-2 rounded-lg border px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                      requestModal.locError ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : requestModal.coords ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-slate-200 bg-[#F8FAFC] text-slate-600'}`}
                  >
                    <span className="flex items-start gap-2">
                      {requestModal.locating ? <Loader2 size={15} className="mt-px shrink-0 animate-spin" aria-hidden="true" />
                        : requestModal.locError ? <AlertTriangle size={15} className="mt-px shrink-0" aria-hidden="true" />
                        : <MapPin size={15} className="mt-px shrink-0" aria-hidden="true" />}
                      <span>
                        {requestModal.locating ? 'Getting your current location…'
                          : requestModal.locError ? requestModal.locError
                          : requestModal.coords ? `Location captured (±${Math.round(requestModal.coords.accuracy || 0)} m). It’s checked against the office geofence when you submit.`
                          : 'Location needed to raise this request.'}
                      </span>
                    </span>
                    {!requestModal.locating && (
                      <button type="button" onClick={captureRequestLocation} className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-lg border border-current/20 bg-white px-2.5 text-[11px] font-semibold hover:bg-white/70 sm:self-auto">
                        <RefreshCw size={12} aria-hidden="true" />{requestModal.coords ? 'Refresh' : 'Try again'}
                      </button>
                    )}
                  </div>
                )}

                <div>
                  <label htmlFor="att-req-reason" className={FIELD_LABEL}>
                    Reason for {requestModal.type}
                  </label>
                  <textarea
                    id="att-req-reason"
                    rows={3}
                    maxLength={500}
                    value={requestModal.reason}
                    onChange={(e) => setRequestModal({ ...requestModal, reason: e.target.value })}
                    placeholder={`Explain why you need ${requestModal.type.toLowerCase()} authorization...`}
                    required
                    className={TEXTAREA}
                  />
                  <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400">{(requestModal.reason || '').length}/500</p>
                </div>

                <div className="space-y-1 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-[11px] text-[#0B1B3A]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck size={14} className="text-[#246BDE]" />
                    <span>Security and approval</span>
                  </div>
                  <p className="leading-relaxed text-slate-600">
                    This request will be sent directly to <strong>Admin</strong> for evaluation. If approved, time restrictions are lifted, but <strong>Face Recognition, Geolocation, and Registered Device</strong> security checks still apply.
                  </p>
                </div>
              </div>

              <div className={FOOTER}>
                <button
                  type="button"
                  onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
                  className={`${BTN_SM} ${BTN_GHOST}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest || (requestModal.type === 'Late Punch-In' && (requestModal.locating || !requestModal.coords))}
                  className={`${BTN_SM} bg-[#246BDE] text-white hover:bg-[#1A56B7]`}
                >
                  {submittingRequest ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>Submit request</span>
                </button>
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
          <div role="dialog" aria-modal="true" aria-labelledby="att-fv-title" className={`${PANEL} max-w-2xl`}>
            <div className="flex items-start justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: MODAL_HEADER_BG }}>
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <MapPin size={17} />
                </span>
                <div className="min-w-0">
                  <h3 id="att-fv-title" className="font-display text-lg font-bold leading-tight">
                    Field visit request
                  </h3>
                  <p className="text-xs text-slate-300">On-duty permission request</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
                aria-label="Close"
                className={CLOSE_BTN}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitFieldVisit} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                {/* Error Display */}
                {fieldVisitModal.error && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    <span>{fieldVisitModal.error}</span>
                  </div>
                )}

                {/* Location Capture Pod */}
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <MapPin size={13} className="text-[#246BDE]" />
                      <span>Current location</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleRecaptureFieldVisitLocation}
                      disabled={fieldVisitModal.locating}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#246BDE] hover:bg-blue-50 hover:text-[#1A56B7] disabled:opacity-50"
                    >
                      <RefreshCw size={11} className={fieldVisitModal.locating ? 'animate-spin' : ''} />
                      <span>{fieldVisitModal.locating ? 'Locating...' : 'Refresh GPS'}</span>
                    </button>
                  </div>

                  {fieldVisitModal.locating ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                        <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
                      </div>
                      <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
                        <Loader2 size={14} className="animate-spin text-[#246BDE]" />
                        <span>Capturing high-accuracy device coordinates...</span>
                      </p>
                    </div>
                  ) : fieldVisitModal.coords ? (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Latitude</span>
                          <strong className="font-semibold tabular-nums text-slate-900">{fieldVisitModal.coords.latitude.toFixed(6)}</strong>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">Longitude</span>
                          <strong className="font-semibold tabular-nums text-slate-900">{fieldVisitModal.coords.longitude.toFixed(6)}</strong>
                        </div>
                      </div>
                      <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 size={12} />
                          <span>Device GPS locked</span>
                        </span>
                        <span>Accuracy: ±{Math.round(fieldVisitModal.coords.accuracy || 10)}m</span>
                      </div>
                    </div>
                  ) : (
                    <div className="py-2 text-center text-xs font-medium text-rose-600">
                      Location not captured. Click "Refresh GPS" to grant location access.
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="att-fv-client" className={FIELD_LABEL}>
                      Client / destination name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="att-fv-client"
                      type="text"
                      placeholder="e.g. Acme Corp / TechCorp Hub"
                      value={fieldVisitModal.clientName}
                      onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientName: e.target.value })}
                      required
                      className={INPUT}
                    />
                  </div>

                  <div>
                    <label htmlFor="att-fv-details" className={FIELD_LABEL}>
                      Client / company details (optional)
                    </label>
                    <input
                      id="att-fv-details"
                      type="text"
                      maxLength={1000}
                      placeholder="e.g. Building A, 4th Floor, Electronic City"
                      value={fieldVisitModal.clientDetails}
                      onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientDetails: e.target.value })}
                      className={INPUT}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="att-fv-reason" className={FIELD_LABEL}>
                    Reason for field visit <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    id="att-fv-reason"
                    rows={3}
                    maxLength={1000}
                    placeholder="Describe client meeting, onsite deployment, audit, or service visit details..."
                    value={fieldVisitModal.reason}
                    onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, reason: e.target.value })}
                    required
                    className={TEXTAREA}
                  />
                  <p className="mt-1 text-right text-[11px] tabular-nums text-slate-400">{(fieldVisitModal.reason || '').length}/1000</p>
                </div>

                <div className="space-y-1 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-[11px] text-[#0B1B3A]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck size={14} className="text-[#246BDE]" />
                    <span>How field visit attendance works</span>
                  </div>
                  <p className="leading-relaxed text-slate-600">
                    Once Admin/HR approves this request, you will be authorized to perform <strong>Biometric Face Punch-In and Punch-Out</strong> from this client location for today.
                  </p>
                </div>
              </div>

              <div className={FOOTER}>
                <button
                  type="button"
                  onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
                  className={`${BTN_SM} ${BTN_GHOST}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingFieldVisit || fieldVisitModal.locating || !fieldVisitModal.coords}
                  className={`${BTN_SM} bg-[#246BDE] text-white hover:bg-[#1A56B7]`}
                >
                  {submittingFieldVisit ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>Submit field visit request</span>
                </button>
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
