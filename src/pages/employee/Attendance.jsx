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
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { getCurrentPosition, calculateDistance } from '../../utils/geo';
import { getDeviceFingerprint } from '../../utils/deviceFingerprint';
import FaceAttendanceModal from '../../components/modals/FaceAttendanceModal';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';
import { getIndianTodayStr, formatISTDate, formatISTTime, formatISTDateTime, formatISTTime12h } from '../../utils/timezone';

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
  } catch (e) {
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

export default function Attendance() {
  const { user, token } = useAuth();
  const { themeConfig } = useTheme();

  const isFieldVisitRole = user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR';

  const [todayAttendance, setTodayAttendance] = useState(null);
  const [geoConfig, setGeoConfig] = useState(null);
  const [currentCoords, setCurrentCoords] = useState(null);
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
    date: new Date().toISOString().slice(0, 10),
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
  const openRequestModal = (type) => {
    const now = new Date();
    const timeString = formatISTTime(now).replace(' IST', '');
    setRequestModal({
      isOpen: true,
      type,
      date: getIndianTodayStr(now),
      requestedTime: timeString,
      reason: ''
    });
  };

  // Submit Late Punch-In or Early Check-Out Request
  const handleSubmitAttendanceRequest = async (e) => {
    e.preventDefault();
    if (!requestModal.reason.trim()) {
      setMessage({ type: 'error', text: 'Please provide a reason for the request.' });
      return;
    }

    setSubmittingRequest(true);
    try {
      const res = await api.post('/requests/attendance', {
        type: requestModal.type,
        date: requestModal.date,
        requestedTime: requestModal.requestedTime,
        reason: requestModal.reason.trim()
      });

      setMessage({
        type: 'success',
        text: `${requestModal.type} request submitted to Admin successfully with status Pending!`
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
      setMessage({ type: 'error', text: err.message || 'Failed to submit request.' });
    } finally {
      setSubmittingRequest(false);
    }
  };

  // Trigger Face ID Check-In
  const promptFaceCheckIn = () => {
    setMessage({ type: '', text: '' });
    setFaceModal({ isOpen: true, mode: 'check-in' });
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
    let effectiveLate = lateCutoffMin;
    let effectiveOutOfTime = outOfTimeMin;

    if (myShift?.is_overnight && onTimeCutoffMin < startTotalMinutes) effectiveOnTime += 24 * 60;
    if (myShift?.is_overnight && lateCutoffMin < startTotalMinutes) effectiveLate += 24 * 60;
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
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-4 sm:p-6 md:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute -top-12 -right-12 w-64 h-64 bg-gradient-to-br from-emerald-400/15 to-cyan-500/15 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 space-y-2.5">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Clock size={20} />
            </div>
            <span className="text-xs font-extrabold uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Telemetry Attendance Console
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Smart Geofenced Check-In
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1">
            Real-time GPS geofence radar perimeter & authorized hardware binding active.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCheckLocation}
          disabled={locating}
          className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-white/90 hover:bg-white text-slate-800 font-extrabold text-xs flex items-center justify-center gap-2.5 transition-all cursor-pointer border border-slate-200/90 shadow-sm hover:shadow-md active:scale-98 relative z-10"
        >
          {locating ? <Loader2 size={15} className="animate-spin text-cyan-600" /> : <Navigation size={15} className="text-cyan-600" />}
          <span>Verify Current Coordinates</span>
        </button>
      </div>

      {/* Messages */}
      {message.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-start gap-2.5 shadow-sm animate-in fade-in ${message.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' :
          message.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' :
            'bg-sky-50 text-sky-800 border border-sky-200'
          }`}>
          {message.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600 mt-0.5" /> :
            message.type === 'success' ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600 mt-0.5" /> :
              <Navigation size={18} className="shrink-0 text-sky-600 mt-0.5" />}
          <span className="leading-relaxed">{message.text}</span>
        </div>
      )}

      {/* Main Punch Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">

        {/* Punch In / Out Action Panel (2 Cols) */}
        <div className="lg:col-span-2 vibrant-glass-card p-4 sm:p-6 md:p-8 flex flex-col justify-between space-y-6">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-4 border-b border-slate-100 mb-5 sm:mb-6">
              <span className="text-xs font-black uppercase tracking-wider text-slate-400">Daily Session Telemetry</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-700 bg-white/90 border border-slate-200 px-3 py-1 rounded-full shadow-2xs">
                  {currentTime.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
                </span>
                <span className="font-mono text-xs font-bold text-slate-700 bg-white/90 border border-slate-200 px-3.5 py-1 rounded-full shadow-2xs">
                  {currentTime.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'short', day: 'numeric' })}
                </span>
              </div>
            </div>

            {/* Status Timeline */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-5 sm:mb-6">
              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs min-w-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Check In Time</span>
                <span className="text-xl font-black text-slate-950 mt-1 block font-mono">
                  {todayAttendance?.check_in_time
                    ? formatIsoToIst12h(todayAttendance.check_in_time)
                    : '--:--'}
                </span>
                <span className={`text-[10px] font-extrabold mt-0.5 inline-block px-2.5 py-0.5 rounded-full max-w-full break-words ${todayAttendance?.status === 'Late' ? 'bg-amber-100 text-amber-800' :
                  todayAttendance?.status === 'Present' ? 'bg-emerald-100 text-emerald-800' : punchInState.badgeColor
                  }`}>
                  {todayAttendance?.status || punchInState.statusText}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs min-w-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Check Out Time</span>
                <span className="text-xl font-black text-slate-950 mt-1 block font-mono">
                  {todayAttendance?.check_out_time
                    ? formatIsoToIst12h(todayAttendance.check_out_time)
                    : '--:--'}
                </span>
                <span className="text-[10px] font-extrabold text-slate-600 mt-0.5 inline-block px-2.5 py-0.5 rounded-full bg-slate-100 max-w-full break-words">
                  {isCheckedOut ? 'Completed' : checkoutState.text}
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 shadow-2xs min-w-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Total Work Hours</span>
                <span className="text-xl font-black text-sky-600 mt-1 block font-mono" style={{ color: themeConfig.primary }}>
                  {todayAttendance?.working_hours ? `${todayAttendance.working_hours} hrs` : '0.00 hrs'}
                </span>
                <span className="text-[10px] font-extrabold text-slate-500 mt-0.5 inline-block px-2.5 py-0.5 rounded-full bg-slate-100 max-w-full break-words">
                  {isCheckedOut ? 'Verified Duration' : checkoutState.remainingStr ? `${myShift?.duration_hours || 8}h Remaining: ${checkoutState.remainingStr}` : 'Verified Duration'}
                </span>
              </div>
            </div>

            {/* Dynamic Shift & Attendance Timing Rules (Authoritative Employee Shift) */}
            {user?.role !== 'Admin' && (
              <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/80 text-xs space-y-2.5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                  <div className="flex items-center gap-2">
                    <Clock size={14} className="text-blue-600" />
                    <span className="font-extrabold text-slate-950 text-xs">
                      {myShift ? myShift.name : 'No Shift Assigned'}
                    </span>
                    {myShift?.is_overnight && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800">
                        Overnight
                      </span>
                    )}
                  </div>
                  <span className="font-mono font-bold text-slate-700 text-xs">
                    {myShift
                      ? `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.end_time)}`
                      : 'No Schedule'}
                  </span>
                </div>

                {myShift ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-700 font-medium">
                    <div className="flex items-center gap-1.5 bg-emerald-50/80 border border-emerald-200/80 px-2.5 py-1.5 rounded-xl text-emerald-950">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                      <span><strong>{myShift.policy?.on_time_window || `${formatTime12h(myShift.start_time)} – ${formatTime12h(myShift.on_time_cutoff)}`}:</strong> On Time</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-amber-50/80 border border-amber-200/80 px-2.5 py-1.5 rounded-xl text-amber-950">
                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
                      <span><strong>{myShift.policy?.late_window || `${formatTime12h(myShift.on_time_cutoff)} – ${formatTime12h(myShift.late_cutoff)}`}:</strong> Late</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-rose-50/80 border border-rose-200/80 px-2.5 py-1.5 rounded-xl text-rose-950">
                      <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
                      <span><strong>{myShift.policy?.out_of_time_threshold || `After ${formatTime12h(myShift.out_of_time_cutoff || myShift.late_cutoff)}`}:</strong> Request Punch In</span>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 italic py-0.5">
                    No shift assigned. Please contact HR or Administrator for shift assignment.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="pt-4 border-t border-slate-100 space-y-3">

            {/* Active Field Visit Status Banner (Staff, Interns, Accountant & HR) */}
            {isFieldVisitRole && todayFieldVisit && (
              <div className={`p-3.5 rounded-2xl border text-xs flex items-center justify-between gap-3 shadow-2xs ${todayFieldVisit.status === 'Approved'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : todayFieldVisit.status === 'Pending'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}>
                <div className="flex items-center gap-2.5">
                  <div className={`p-1.5 rounded-xl ${todayFieldVisit.status === 'Approved'
                      ? 'bg-emerald-200 text-emerald-900'
                      : todayFieldVisit.status === 'Pending'
                        ? 'bg-amber-200 text-amber-900'
                        : 'bg-slate-200 text-slate-700'
                    }`}>
                    <MapPin size={16} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <strong className="text-xs font-black">
                        {todayFieldVisit.status === 'Approved'
                          ? 'Field Visit Approved for Today'
                          : todayFieldVisit.status === 'Pending'
                            ? 'Field Visit Request Pending Review'
                            : `Field Visit ${todayFieldVisit.status}`}
                      </strong>
                      <span className={`px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider ${todayFieldVisit.status === 'Approved'
                          ? 'bg-emerald-200 text-emerald-900'
                          : todayFieldVisit.status === 'Pending'
                            ? 'bg-amber-200 text-amber-900'
                            : 'bg-slate-200 text-slate-700'
                        }`}>
                        {todayFieldVisit.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                      Client: <strong>{todayFieldVisit.client_name}</strong> {todayFieldVisit.status === 'Approved' ? '• Geofence exception active for approved destination' : '• Awaiting Admin authorization'}
                    </p>
                  </div>
                </div>

                {todayFieldVisit.status === 'Approved' && (
                  <span className="hidden sm:inline-flex px-2.5 py-1 rounded-xl bg-emerald-600 text-white font-mono text-[10px] font-black shrink-0">
                    Location Authorized
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              {!isCheckedIn && todayHoliday ? (
                <div role="status" className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-600 ring-1 ring-amber-200" aria-hidden="true">
                    <CalendarOff size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0B1B3A]">Punch-in is closed today</p>
                    <p className="text-xs text-amber-900/80">{todayHoliday.isSunday ? 'Sunday is a weekly off.' : `${todayHoliday.name} is a company holiday.`} See you on the next working day.</p>
                  </div>
                </div>
              ) : !isCheckedIn ? (
                punchInState.canPunchIn ? (
                  <div className="w-full flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={promptFaceCheckIn}
                      disabled={loading}
                      className="flex-1 flex items-center justify-center gap-2.5 text-white font-black py-4 rounded-2xl shadow-xl text-sm cursor-pointer disabled:cursor-not-allowed transition-all hover:scale-101 active:scale-99 disabled:opacity-50"
                      style={{ background: themeConfig.gradient, boxShadow: `0 12px 28px -6px ${themeConfig.primary}50` }}
                    >
                      {loading ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={18} />}
                      <span>Punch In (Face Recognition Check-in)</span>
                    </button>

                    {/* Field Visit Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <button
                        type="button"
                        onClick={handleOpenFieldVisitModal}
                        className="px-5 py-4 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-all hover:scale-101 cursor-pointer"
                      >
                        <MapPin size={16} className="text-blue-600" />
                        <span>Field Visit</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="w-full space-y-2">
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        type="button"
                        onClick={() => openRequestModal('Late Punch-In')}
                        disabled={submittingRequest || punchInState.pending}
                        className="flex-1 flex items-center justify-center gap-2.5 bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white font-black py-4 rounded-2xl shadow-xl text-sm cursor-pointer disabled:cursor-not-allowed transition-all hover:scale-101 active:scale-99 disabled:opacity-50"
                      >
                        {submittingRequest ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                        <span>{punchInState.pending ? 'Late Punch-In Pending Review' : 'Request Punch In (Admin Authorization)'}</span>
                      </button>

                      {/* Field Visit Button */}
                      {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                        <button
                          type="button"
                          onClick={handleOpenFieldVisitModal}
                          className="px-5 py-4 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-all hover:scale-101 cursor-pointer"
                        >
                          <MapPin size={16} className="text-blue-600" />
                          <span>Field Visit</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-center text-slate-500 font-medium italic">
                      Normal punch-in is closed after {myShift?.policy?.out_of_time_threshold ? myShift.policy.out_of_time_threshold.replace(/^After\s*/i, '') : (punchInState.cutoffTimeStr || 'shift cutoff')}. Submit a Late Punch-In request for Admin approval.
                    </p>
                  </div>
                )
              ) : !isCheckedOut ? (
                <div className="w-full space-y-2">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={promptFaceCheckOut}
                      disabled={loading || !checkoutState.canCheckout}
                      className="flex-1 flex items-center justify-center gap-2.5 bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600 hover:from-amber-400 hover:to-rose-500 disabled:opacity-40 text-white font-black py-4 rounded-2xl shadow-xl text-sm cursor-pointer disabled:cursor-not-allowed transition-all hover:scale-101 active:scale-99"
                    >
                      {loading ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} />}
                      <span>Punch Out (Face Recognition Check-out)</span>
                    </button>

                    {/* Field Visit Punch-Out Button for Staff, Interns, Accountant & HR */}
                    {isFieldVisitRole && todayFieldVisit?.status !== 'Pending' && (
                      <button
                        type="button"
                        onClick={handleOpenFieldVisitModal}
                        className="px-5 py-4 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition-all hover:scale-101 cursor-pointer"
                        title="Request Field Visit authorization for Punch-Out at your client location"
                      >
                        <MapPin size={16} className="text-blue-600" />
                        <span>Field Visit</span>
                      </button>
                    )}

                    {checkoutState.requiresEarlyRequest && (
                      <button
                        type="button"
                        onClick={() => openRequestModal('Early Check-Out')}
                        disabled={checkoutState.pending}
                        className="px-5 py-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700 text-xs font-black flex items-center justify-center gap-2 shadow-md cursor-pointer transition-all hover:scale-101 disabled:opacity-50"
                      >
                        <Send size={15} />
                        <span>{checkoutState.pending ? 'Early Checkout Pending' : 'Request Early Check-Out'}</span>
                      </button>
                    )}
                  </div>

                  {checkoutState.requiresEarlyRequest && (
                    <p className="text-[11px] text-slate-500 font-medium text-center">
                      ⏱️ Normal checkout available after 8 hours ({checkoutState.eligibleTime?.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}). Remaining: <strong>{checkoutState.remainingStr}</strong>.
                    </p>
                  )}

                  {/* Offsite guidance hint when outside office and no approved field visit exists */}
                  {distanceToOffice !== null && geoConfig && distanceToOffice > (geoConfig.radius_meters || 500) && (!todayFieldVisit || todayFieldVisit.status !== 'Approved') && isFieldVisitRole && (
                    <p className="text-[11px] text-slate-500 font-medium text-center">
                      📍 You are currently outside the office geofence ({distanceToOffice}m away). If you are punching out from a client location, click <strong>Field Visit</strong> to submit authorization for this destination.
                    </p>
                  )}
                </div>
              ) : (
                <div className="w-full p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-center font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs">
                  <CheckCircle2 size={20} className="text-emerald-600" />
                  <span>Attendance Log Complete for Today!</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Geofence & Hardware Radar Panel (1 Col) */}
        <div className="space-y-6">
          <div className="bg-slate-950 text-white rounded-3xl p-6 border border-slate-800 shadow-xl space-y-4 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/10 rounded-full blur-2xl pointer-events-none"></div>

            <div className="flex items-center gap-2.5 relative z-10">
              <Radar size={20} className="text-cyan-400 animate-pulse" />
              <h3 className="text-sm font-black text-white">Office Geofence Radar</h3>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2 relative z-10">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Office Zone</span>
              <p className="font-bold text-white text-sm">{geoConfig?.name || 'Shm Technologies HQ'}</p>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>Allowed Radius:</span>
                <span className="font-mono font-black text-cyan-300">{geoConfig?.radius_meters || 500}m</span>
              </div>
            </div>

            {distanceToOffice !== null && (
              <div className={`p-4 rounded-2xl border relative z-10 ${distanceToOffice <= (geoConfig?.radius_meters || 500)
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
                }`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">Calculated Distance:</span>
                  <span className="font-mono font-black text-sm">{distanceToOffice} meters</span>
                </div>
                <p className="text-[11px] mt-1 font-medium leading-relaxed">
                  {distanceToOffice <= (geoConfig?.radius_meters || 500)
                    ? '✅ Within authorized geofence perimeter.'
                    : '⚠️ Out of geofence bounds! Check-in will be restricted.'}
                </p>
              </div>
            )}

            <div className="pt-1 text-[11px] text-slate-400 flex items-center gap-2 relative z-10">
              <ShieldCheck size={14} className="text-cyan-400 shrink-0" />
              <span>Biometrics, GPS & registered machine verified on punch.</span>
            </div>
          </div>

          <div className="vibrant-glass-card p-5 space-y-2">
            <span className="text-xs font-black text-slate-500 uppercase tracking-wider block flex items-center gap-2">
              <Cpu size={15} style={{ color: themeConfig.primary }} />
              <span>Persistent AI Face Verification</span>
            </span>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              Every punch verifies against your enrolled facial biometric signature in our secure database. Wrong face or proxy punch attempts are blocked.
            </p>
          </div>
        </div>

      </div>

      {/* Attendance Requests History Section */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-black text-slate-950 tracking-tight flex items-center gap-2">
              <Clock size={18} style={{ color: themeConfig.primary }} />
              <span>My Attendance Requests</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Admin-authorized exception requests for timing windows.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Dropdown (Today [Default] | All Time | Specific Date) */}
            <div className="flex items-center gap-2 bg-white/90 border border-slate-200/90 rounded-2xl px-3 py-1.5 shadow-2xs">
              <Filter size={13} className="text-slate-500" />
              <select
                value={requestFilter}
                onChange={(e) => setRequestFilter(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
              >
                <option value="today">Today</option>
                <option value="all">All Time</option>
                <option value="specific">Specific Date</option>
              </select>
              {requestFilter === 'specific' && (
                <div className="flex items-center gap-1 pl-1 border-l border-slate-200">
                  <Calendar size={12} className="text-cyan-600" />
                  <input
                    type="date"
                    value={specificFilterDate}
                    onChange={(e) => setSpecificFilterDate(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-900 outline-none cursor-pointer"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openRequestModal('Late Punch-In')}
              className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-cyan-300 text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              + Late Punch-In
            </button>
            <button
              type="button"
              onClick={() => openRequestModal('Early Check-Out')}
              className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-amber-300 text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              + Early Check-Out
            </button>
          </div>
        </div>

        {filteredActiveRequests.length === 0 && filteredPastRequests.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 font-bold">
            {requestFilter === 'today'
              ? 'No attendance exception requests for today.'
              : requestFilter === 'specific'
                ? `No attendance exception requests found for ${specificFilterDate}.`
                : 'No attendance exception requests submitted yet.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Active Requests */}
            {filteredActiveRequests.map((req) => (
              <div key={req.id} className="p-4 rounded-2xl bg-purple-50/70 border border-purple-200/80 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-200 text-purple-900">
                    {req.type} • Pending Review
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-500">
                    {req.date_str || normalizeToLocalDateStr(req.date)} ({req.requested_time})
                  </span>
                </div>
                <p className="text-xs text-slate-800 font-medium leading-relaxed italic break-anywhere">
                  "{req.reason}"
                </p>
                <div className="text-[10px] text-purple-700 font-bold flex items-center gap-1 pt-1">
                  <Clock size={11} className="animate-spin" />
                  <span>Submitted to Admin for review.</span>
                </div>
              </div>
            ))}

            {/* Past Requests */}
            {filteredPastRequests.map((req) => (
              <div key={req.id} className="p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${req.status === 'Approved' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                    req.status === 'Completed' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                      'bg-rose-100 text-rose-800 border border-rose-200'
                    }`}>
                    {req.type} • {req.status}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-500">
                    {req.date_str || normalizeToLocalDateStr(req.date)} ({req.requested_time})
                  </span>
                </div>
                <p className="text-xs text-slate-700 font-medium leading-relaxed break-anywhere">
                  "{req.reason}"
                </p>
                {req.admin_remarks && (
                  <div className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                    <strong className="text-slate-800">Admin Remark:</strong> {req.admin_remarks}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* Attendance Exception Request Modal (Late Punch-In / Early Check-Out) */}
      {/* ========================================================================= */}
      {requestModal.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden my-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Admin Authorization Request
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  Request {requestModal.type}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitAttendanceRequest} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Date
                  </label>
                  <input
                    type="date"
                    value={requestModal.date}
                    onChange={(e) => setRequestModal({ ...requestModal, date: e.target.value })}
                    required
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Requested Time
                  </label>
                  <input
                    type="text"
                    value={requestModal.requestedTime}
                    onChange={(e) => setRequestModal({ ...requestModal, requestedTime: e.target.value })}
                    placeholder="e.g. 09:30 AM or 03:30 PM"
                    required
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Reason for {requestModal.type}
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={requestModal.reason}
                  onChange={(e) => setRequestModal({ ...requestModal, reason: e.target.value })}
                  placeholder={`Explain why you need ${requestModal.type.toLowerCase()} authorization...`}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200 text-[11px] text-blue-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-blue-700" />
                  <span>Security & Approval Notice:</span>
                </div>
                <p className="leading-relaxed">
                  This request will be sent directly to <strong>Admin</strong> for evaluation. If approved, time restrictions are lifted, but <strong>Face Recognition, Geolocation, and Registered Device</strong> security checks still apply.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRequestModal({ ...requestModal, isOpen: false })}
                  className="px-4 py-2.5 rounded-2xl text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="px-6 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all disabled:opacity-50"
                >
                  {submittingRequest ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>Submit Request to Admin</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}


      {/* Field Visit Request Modal */}
      {fieldVisitModal.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-5 relative overflow-hidden my-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  On-Duty Permission Request
                </span>
                <h3 className="text-xl font-black text-slate-950 mt-0.5">
                  Field Visit Attendance Request
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Error Display */}
            {fieldVisitModal.error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
                <AlertCircle size={16} className="shrink-0 text-rose-600 mt-0.5" />
                <span>{fieldVisitModal.error}</span>
              </div>
            )}

            {/* Location Capture Pod */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <MapPin size={13} className="text-blue-600" />
                  <span>Captured Current Location</span>
                </span>
                <button
                  type="button"
                  onClick={handleRecaptureFieldVisitLocation}
                  disabled={fieldVisitModal.locating}
                  className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={11} className={fieldVisitModal.locating ? 'animate-spin' : ''} />
                  <span>{fieldVisitModal.locating ? 'Locating...' : 'Refresh GPS'}</span>
                </button>
              </div>

              {fieldVisitModal.locating ? (
                <div className="py-4 text-center text-slate-400 text-xs font-bold flex items-center justify-center gap-2">
                  <Loader2 size={16} className="animate-spin text-blue-600" />
                  <span>Capturing high-accuracy device coordinates...</span>
                </div>
              ) : fieldVisitModal.coords ? (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <div className="p-2 rounded-xl bg-white border border-slate-200">
                      <span className="text-[9px] font-bold text-slate-400 block uppercase">Latitude</span>
                      <strong className="text-slate-900">{fieldVisitModal.coords.latitude.toFixed(6)}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white border border-slate-200">
                      <span className="text-[9px] font-bold text-slate-400 block uppercase">Longitude</span>
                      <strong className="text-slate-900">{fieldVisitModal.coords.longitude.toFixed(6)}</strong>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-medium px-1">
                    <span className="flex items-center gap-1 text-emerald-700 font-bold">
                      <CheckCircle2 size={12} />
                      <span>Device GPS Locked</span>
                    </span>
                    <span>Accuracy: ±{Math.round(fieldVisitModal.coords.accuracy || 10)}m</span>
                  </div>
                </div>
              ) : (
                <div className="text-center py-2 text-xs text-rose-600 font-bold">
                  Location not captured. Click "Refresh GPS" to grant location access.
                </div>
              )}
            </div>

            {/* Request Form */}
            <form onSubmit={handleSubmitFieldVisit} className="space-y-4">
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Client / Destination Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Acme Corp / TechCorp Hub"
                  value={fieldVisitModal.clientName}
                  onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientName: e.target.value })}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Client / Company Details (Optional)
                </label>
                <input
                  type="text"
                  maxLength={1000}
                  placeholder="e.g. Building A, 4th Floor, Electronic City"
                  value={fieldVisitModal.clientDetails}
                  onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, clientDetails: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                  Reason for Field Visit *
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  placeholder="Describe client meeting, onsite deployment, audit, or service visit details..."
                  value={fieldVisitModal.reason}
                  onChange={(e) => setFieldVisitModal({ ...fieldVisitModal, reason: e.target.value })}
                  required
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-medium text-slate-900 outline-none focus:border-blue-500 leading-relaxed"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200 text-[11px] text-sky-950 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-sky-900">
                  <ShieldCheck size={14} className="text-sky-700" />
                  <span>How Field Visit Attendance Works:</span>
                </div>
                <p className="leading-relaxed text-sky-800">
                  Once Admin/HR approves this request, you will be authorized to perform <strong>Biometric Face Punch-In and Punch-Out</strong> from this client location for today.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFieldVisitModal({ ...fieldVisitModal, isOpen: false })}
                  className="px-4 py-2.5 rounded-2xl text-slate-600 hover:text-slate-900 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingFieldVisit || fieldVisitModal.locating || !fieldVisitModal.coords}
                  className="px-6 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all disabled:opacity-50"
                >
                  {submittingFieldVisit ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  <span>Submit Field Visit Request</span>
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
