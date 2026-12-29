import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  RefreshCw,
  Upload,
  WifiOff,
  CheckCircle2,
  LogOut,
  AlertTriangle,
  XCircle,
  ClipboardEdit,
  ScanLine,
  Volume2,
  VolumeX,
  ShieldCheck,
  QrCode,
  MapPin,
} from 'lucide-react';
import type { Organization, Person, ScanEventItem, ScanResult, UserRole } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatTimeShort } from '../lib/exportUtils.ts';
import { formatDistanceLabel } from '../lib/geo.ts';
import { useLiveClock } from './LiveClock.tsx';
import type { ToastTone } from './Toast.tsx';

interface OfflineScanItem {
  id: string;
  token: string;
  mode: 'auto' | 'clock_in' | 'clock_out';
  capturedAt: string;
  label?: string;
}

interface ScannerViewProps {
  orgId: number;
  organization?: Organization | null;
  people: Person[];
  recentScans: ScanEventItem[];
  userRole: UserRole;
  onScanComplete: () => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

function playFeedbackTone(kind: 'success' | 'warning' | 'error') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = kind === 'success' ? 820 : kind === 'warning' ? 420 : 210;
    gain.gain.value = 0.08;
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'error' ? 0.28 : 0.14));
  } catch {
    // Ignore autoplay errors
  }
}

export function ScannerView({ orgId, organization, people, recentScans, userRole, onScanComplete, onToast }: ScannerViewProps) {
  const { timeString, dateString } = useLiveClock();
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanMode, setScanMode] = useState<'auto' | 'clock_in' | 'clock_out'>('auto');
  const [manualInput, setManualInput] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [detectState, setDetectState] = useState<'idle' | 'scanning' | 'detected'>('idle');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineScanItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(`sams_offline_queue_${orgId}`) || '[]');
    } catch {
      return [];
    }
  });
  const [syncing, setSyncing] = useState(false);

  // Manual attendance form state
  const [showManual, setShowManual] = useState(false);
  const [manualPersonId, setManualPersonId] = useState<number>(people[0]?.id ?? 0);
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualClockIn, setManualClockIn] = useState('08:00');
  const [manualClockOut, setManualClockOut] = useState('');
  const [manualStatus, setManualStatus] = useState<'present' | 'late' | 'early_departure' | 'absent' | 'incomplete' | 'on_leave'>('present');
  const [manualNotes, setManualNotes] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDecodedRef = useRef<{ token: string; time: number }>({ token: '', time: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canManualEntry = ['super_admin', 'org_owner', 'school_owner', 'business_owner', 'admin', 'school_admin', 'hr_management', 'teacher_supervisor', 'teacher', 'work_supervisor', 'attendance_officer', 'receptionist'].includes(userRole);
  const geofenceActive = Boolean(organization?.geofenceEnabled && organization?.campusLat && organization?.campusLng);
  const activePeople = people.filter((p) => p.status === 'active');

  useEffect(() => {
    localStorage.setItem(`sams_offline_queue_${orgId}`, JSON.stringify(offlineQueue));
  }, [offlineQueue, orgId]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setDetectState('idle');
  }, []);

  const submitToken = useCallback(
    async (rawToken: string, source: 'qr_scan' | 'barcode_scan' = 'qr_scan') => {
      const token = rawToken.trim();
      if (!token) return;
      setBusy(true);
      setDetectState('detected');

      if (!navigator.onLine) {
        const matched = people.find(
          (p) => p.qrToken === token || p.personCode.toUpperCase() === token.toUpperCase(),
        );
        const item: OfflineScanItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          token,
          mode: scanMode,
          capturedAt: new Date().toISOString(),
          label: matched?.fullName ?? token,
        };
        setOfflineQueue((q) => [...q, item]);
        setLastResult({
          action: 'duplicate_blocked',
          resultStatus: 'warning',
          message: 'Offline mode: scan saved locally and will sync automatically when online.',
          timestamp: item.capturedAt,
          person: matched
            ? {
                id: matched.id,
                personCode: matched.personCode,
                fullName: matched.fullName,
                personType: matched.personType,
                photoUrl: matched.photoUrl,
                departmentName: matched.departmentName ?? null,
                classOrGrade: matched.classOrGrade,
                jobTitle: matched.jobTitle,
              }
            : undefined,
        });
        if (soundEnabled) playFeedbackTone('warning');
        onToast?.('Queued offline', 'Scan saved locally until connection resumes.', 'warning');
        setBusy(false);
        setTimeout(() => setDetectState(cameraActive ? 'scanning' : 'idle'), 1200);
        return;
      }

      try {
        // Optional, non-blocking location capture when campus geofence monitoring is active
        let coordsPayload: { latitude?: number; longitude?: number } = {};
        if (geofenceActive && typeof navigator !== 'undefined' && navigator.geolocation) {
          coordsPayload = await new Promise<{ latitude?: number; longitude?: number }>((resolve) => {
            const done = window.setTimeout(() => resolve({}), 4000);
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                window.clearTimeout(done);
                resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
              },
              () => {
                window.clearTimeout(done);
                resolve({});
              },
              { enableHighAccuracy: false, timeout: 3800, maximumAge: 60000 },
            );
          });
        }

        const res = await authFetch('/api/attendance/scan', {
          method: 'POST',
          body: JSON.stringify({
            organizationId: orgId,
            token,
            mode: scanMode,
            source,
            clientCapturedAt: new Date().toISOString(),
            ...coordsPayload,
          }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) {
          setLastResult({
            action: 'invalid_token',
            resultStatus: 'error',
            message: data.error || 'Could not verify scan.',
            timestamp: new Date().toISOString(),
          });
          if (soundEnabled) playFeedbackTone('error');
          onToast?.('Scan rejected', data.error || 'Invalid or inactive ID card.', 'error');
        } else {
          setLastResult(data);
          if (soundEnabled) playFeedbackTone(data.resultStatus);
          if (data.action === 'clock_in') {
            onToast?.('Clock In Confirmed', `${data.person?.fullName ?? 'Verified'} recorded.`, 'success');
          } else if (data.action === 'clock_out') {
            onToast?.('Clock Out Confirmed', `${data.person?.fullName ?? 'Verified'} signed out.`, 'info');
          } else if (data.resultStatus === 'warning') {
            onToast?.('Duplicate Blocked', data.message, 'warning');
          } else {
            onToast?.('Verification Failed', data.message, 'error');
          }
          onScanComplete();
        }
      } catch {
        const item: OfflineScanItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          token,
          mode: scanMode,
          capturedAt: new Date().toISOString(),
        };
        setOfflineQueue((q) => [...q, item]);
        setLastResult({
          action: 'duplicate_blocked',
          resultStatus: 'warning',
          message: 'Connection unavailable. Scan queued locally for automatic sync.',
          timestamp: item.capturedAt,
        });
        if (soundEnabled) playFeedbackTone('warning');
      } finally {
        setBusy(false);
        setTimeout(() => setDetectState(cameraActive ? 'scanning' : 'idle'), 1200);
      }
    },
    [orgId, geofenceActive, scanMode, soundEnabled, onScanComplete, people, cameraActive, onToast],
  );

  const syncOfflineQueue = useCallback(async () => {
    if (offlineQueue.length === 0 || !navigator.onLine) return;
    setSyncing(true);
    try {
      const res = await authFetch('/api/attendance/sync-offline', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          scans: offlineQueue.map((q) => ({
            token: q.token,
            mode: q.mode,
            capturedAt: q.capturedAt,
          })),
        }),
      });
      if (res.ok) {
        const count = offlineQueue.length;
        setOfflineQueue([]);
        onToast?.('Offline scans synced', `${count} queued records uploaded.`, 'success');
        onScanComplete();
      }
    } catch {
      // Keep queue intact until connection stabilizes
    } finally {
      setSyncing(false);
    }
  }, [offlineQueue, orgId, onScanComplete, onToast]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOfflineQueue]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user' = facingMode) => {
      setCameraError(null);
      stopCamera();
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is unavailable in this browser. Use the token input or upload a QR image.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        setDetectState('scanning');
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const tick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
              if (code?.data) {
                const now = Date.now();
                if (code.data !== lastDecodedRef.current.token || now - lastDecodedRef.current.time > 3500) {
                  lastDecodedRef.current = { token: code.data, time: now };
                  void submitToken(code.data, 'qr_scan');
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {
        setCameraError('Camera permission denied or no camera detected. You can upload a QR image or enter a token below.');
        setCameraActive(false);
        setDetectState('idle');
      }
    },
    [facingMode, stopCamera, submitToken],
  );

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const handleQrFileUpload = async (file: File) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(data.data, data.width, data.height);
        if (decoded?.data) {
          void submitToken(decoded.data, 'qr_scan');
        } else {
          setLastResult({
            action: 'invalid_token',
            resultStatus: 'error',
            message: 'No readable QR code found in that image.',
            timestamp: new Date().toISOString(),
          });
          onToast?.('Unreadable QR', 'Try a sharper image or enter the ID manually.', 'error');
        }
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPersonId) return;
    const res = await authFetch('/api/attendance/manual', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: orgId,
        personId: manualPersonId,
        date: manualDate,
        clockInTime: manualClockIn || null,
        clockOutTime: manualClockOut || null,
        status: manualStatus,
        notes: manualNotes || null,
      }),
    });
    if (res.ok) {
      setManualNotes('');
      setShowManual(false);
      onToast?.('Manual entry saved', 'Record logged with administrator audit trail.', 'success');
      onScanComplete();
    } else {
      const data = await res.json();
      onToast?.('Could not save', data.error || 'Please verify entry details.', 'error');
    }
  };

  const isClockIn = lastResult?.action === 'clock_in';
  const isClockOut = lastResult?.action === 'clock_out';
  const isWarning = lastResult?.resultStatus === 'warning';

  const resultCardTone = !lastResult
    ? ''
    : isClockIn
      ? 'bg-[#16A36A] text-white border-[#16A36A] shadow-lg shadow-[#16A36A]/20'
      : isClockOut
        ? 'bg-[#356DF3] text-white border-[#356DF3] shadow-lg shadow-[#356DF3]/20'
        : isWarning
          ? 'bg-[#F5A623]/12 text-[#101828] dark:text-amber-100 border-[#F5A623]/40'
          : 'bg-[#E5484D] text-white border-[#E5484D] shadow-lg shadow-[#E5484D]/20';

  return (
    <div className="space-y-6">
      {/* Header with live clock */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            Scan Attendance
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 tabular-nums">
            <span>{dateString}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-[#101828] dark:text-slate-200">{timeString}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {geofenceActive && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#356DF3]/30 bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-xs font-semibold">
              <MapPin className="h-3.5 w-3.5" />
              Geofence {organization?.geofenceRadiusMeters ?? 250}m · Flag Only
            </span>
          )}
          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#F5A623]/40 bg-[#F5A623]/10 text-[#9c6508] dark:text-[#F5A623] text-xs font-semibold">
              <WifiOff className="h-3.5 w-3.5" />
              Offline Mode
            </span>
          )}
          {offlineQueue.length > 0 && (
            <button
              onClick={syncOfflineQueue}
              disabled={syncing || !isOnline}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5A623] text-white text-xs font-semibold hover:bg-[#dc9318] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync {offlineQueue.length} Queued
            </button>
          )}
          <button
            onClick={() => setSoundEnabled((s) => !s)}
            className="h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133] transition-colors"
            aria-label="Toggle scan audio feedback"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          {canManualEntry && (
            <button
              onClick={() => {
                setManualPersonId(activePeople[0]?.id ?? 0);
                setShowManual((v) => !v);
              }}
              className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] text-[#101828] dark:text-slate-200 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <ClipboardEdit className="h-4 w-4" />
              <span>Manual Entry</span>
            </button>
          )}
        </div>
      </div>

      {/* Large Prominent Confirmation Banner */}
      {lastResult && (
        <div className={`animate-toast-in rounded-3xl border p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 ${resultCardTone}`}>
          <div className="flex items-center gap-4 min-w-0">
            {lastResult.person ? (
              <Avatar
                src={lastResult.person.photoUrl}
                name={lastResult.person.fullName}
                size="xl"
                className="border-white/30 shadow-md"
              />
            ) : (
              <div className="h-20 w-20 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <XCircle className="h-10 w-10" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                {isClockIn && <CheckCircle2 className="h-5 w-5 shrink-0" />}
                {isClockOut && <LogOut className="h-5 w-5 shrink-0" />}
                {isWarning && <AlertTriangle className="h-5 w-5 text-[#F5A623] shrink-0" />}
                {!isClockIn && !isClockOut && !isWarning && <XCircle className="h-5 w-5 shrink-0" />}
                <span className="font-display text-xs font-bold tracking-wider uppercase opacity-95">
                  {isClockIn
                    ? 'Clock In Confirmed'
                    : isClockOut
                      ? 'Clock Out Confirmed'
                      : lastResult.action === 'duplicate_blocked'
                        ? 'Duplicate Scan Warning'
                        : 'Verification Rejected'}
                </span>
              </div>
              <p className="font-display text-2xl font-bold tracking-tight truncate">
                {lastResult.person?.fullName ?? 'Unrecognized Card'}
              </p>
              <p className="text-xs sm:text-sm opacity-90 truncate tabular-nums mt-0.5">
                {lastResult.person
                  ? `${lastResult.person.personCode} · ${lastResult.person.departmentName ?? lastResult.person.classOrGrade ?? lastResult.person.jobTitle ?? lastResult.person.personType}`
                  : lastResult.message}
              </p>
            </div>
          </div>

          <div className="md:text-right shrink-0 border-t md:border-t-0 pt-3 md:pt-0 border-white/20">
            <p className="font-display text-xl sm:text-2xl font-bold tracking-tight">
              {isClockIn ? 'CLOCK IN' : isClockOut ? 'CLOCK OUT' : isWarning ? 'WARNING' : 'REJECTED'}
            </p>
            <p className="text-xs opacity-90 mt-0.5">{lastResult.message}</p>
            {lastResult.geofence?.isOutOfZone && (
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400 text-[#101828] text-[11px] font-bold">
                <MapPin className="h-3 w-3" />
                Out of Zone · {formatDistanceLabel(lastResult.geofence.distanceMeters)} away
              </div>
            )}
            <p className="font-mono text-xs opacity-80 tabular-nums mt-1">
              Recorded at {formatTimeShort(lastResult.timestamp)}
            </p>
          </div>
        </div>
      )}

      {/* Manual Attendance Entry Drawer */}
      {showManual && canManualEntry && (
        <form
          onSubmit={handleManualSubmit}
          className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Manual Attendance Entry</h2>
            <button
              type="button"
              onClick={() => setShowManual(false)}
              className="text-xs font-medium text-slate-500 hover:text-[#101828] dark:hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Person</label>
              <select
                value={manualPersonId}
                onChange={(e) => setManualPersonId(Number(e.target.value))}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              >
                {activePeople.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.personCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date</label>
              <input
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Clock In</label>
              <input
                type="time"
                value={manualClockIn}
                onChange={(e) => setManualClockIn(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Clock Out</label>
              <input
                type="time"
                value={manualClockOut}
                onChange={(e) => setManualClockOut(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Status</label>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as typeof manualStatus)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="early_departure">Early Departure</option>
                <option value="absent">Absent</option>
                <option value="incomplete">Incomplete</option>
                <option value="on_leave">On Leave</option>
              </select>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Audit Reason</label>
              <input
                type="text"
                placeholder="Reason for manual attendance entry"
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Save Record
            </button>
          </div>
        </form>
      )}

      {/* Split Layout: Futuristic Scanner Console + Recent Scans & Quick Test Cards */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          {/* Action Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-3.5">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047]">
              {([
                ['auto', 'Auto Detect'],
                ['clock_in', 'Clock In'],
                ['clock_out', 'Clock Out'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setScanMode(val)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    scanMode === val
                      ? val === 'clock_in'
                        ? 'bg-[#16A36A] text-white shadow-sm'
                        : val === 'clock_out'
                          ? 'bg-[#356DF3] text-white shadow-sm'
                          : 'bg-[#101828] dark:bg-[#356DF3] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {cameraActive && (
                <button
                  onClick={() => {
                    const next = facingMode === 'environment' ? 'user' : 'environment';
                    setFacingMode(next);
                    void startCamera(next);
                  }}
                  className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Flip
                </button>
              )}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload QR
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleQrFileUpload(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* Midnight Navy Camera Viewport with Animated Reticle */}
          <div className="relative rounded-3xl border border-[#223047] bg-[#101828] overflow-hidden aspect-[4/3] sm:aspect-[16/10] flex items-center justify-center shadow-xl shadow-[#101828]/15">
            {/* Ambient edge sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(53,109,243,0.18),transparent_65%)]"
            />

            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Top detection status strip */}
            <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 z-10 pointer-events-none">
              <div className="px-3 py-1.5 rounded-xl bg-[#101828]/75 backdrop-blur-md border border-white/10 text-xs font-medium text-white flex items-center gap-2">
                <QrCode className={`h-3.5 w-3.5 ${detectState === 'detected' ? 'text-[#16A36A]' : cameraActive ? 'text-[#22C7E8]' : 'text-slate-400'}`} />
                <span>
                  {detectState === 'detected'
                    ? 'QR Token Captured'
                    : cameraActive
                      ? 'Scanning for QR Code'
                      : 'Camera Standby'}
                </span>
              </div>

              {cameraActive && (
                <button
                  onClick={stopCamera}
                  className="pointer-events-auto px-3 py-1.5 rounded-xl bg-[#E5484D]/90 hover:bg-[#E5484D] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <CameraOff className="h-3.5 w-3.5" />
                  Stop
                </button>
              )}
            </div>

            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="relative w-52 h-52 sm:w-64 sm:h-64 rounded-2xl shadow-[0_0_0_9999px_rgba(16,24,40,0.48)] overflow-hidden">
                  {/* Corner Brackets */}
                  <span className="absolute top-0 left-0 w-8 h-8 border-t-[3px] border-l-[3px] border-[#22C7E8] rounded-tl-xl" />
                  <span className="absolute top-0 right-0 w-8 h-8 border-t-[3px] border-r-[3px] border-[#22C7E8] rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 w-8 h-8 border-b-[3px] border-l-[3px] border-[#22C7E8] rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 w-8 h-8 border-b-[3px] border-r-[3px] border-[#22C7E8] rounded-br-xl" />
                  {/* Animated scanning laser */}
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-gradient-to-r from-transparent via-[#22C7E8] to-transparent shadow-[0_0_12px_#22C7E8] animate-scan-beam" />
                </div>
                <span className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-xl bg-[#101828]/80 backdrop-blur-md border border-white/10 text-white text-xs font-medium whitespace-nowrap">
                  Align student or staff QR badge inside frame
                </span>
              </div>
            )}

            {!cameraActive && (
              <div className="relative text-center px-6 py-10 max-w-md">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-[#356DF3]/25 to-[#22C7E8]/20 border border-[#22C7E8]/30 text-[#22C7E8] flex items-center justify-center mx-auto mb-5">
                  <Camera className="h-7 w-7" />
                </div>
                <p className="text-white font-display font-bold text-xl tracking-tight mb-2">
                  Ready to Scan ID Cards
                </p>
                <p className="text-sm text-slate-300 mb-6 leading-relaxed">
                  {cameraError ?? 'Activate your smartphone camera or webcam to verify encrypted QR badges with instant audio and visual feedback.'}
                </p>
                <button
                  onClick={() => void startCamera(facingMode)}
                  className="px-6 py-3 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors shadow-lg shadow-[#356DF3]/30"
                >
                  <ScanLine className="h-4 w-4" />
                  Start Camera Scanner
                </button>
              </div>
            )}
          </div>

          {/* USB Barcode / Token Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitToken(manualInput, 'barcode_scan');
              setManualInput('');
            }}
            className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-3.5 flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Scan barcode or enter ID / QR token (e.g. GFA-STU-2026-0005)"
              className="flex-1 px-4 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-[#101828] dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !manualInput.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#101828] hover:bg-[#172133] dark:bg-[#356DF3] dark:hover:bg-[#2558D9] text-white text-sm font-semibold disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              {busy ? 'Verifying...' : 'Record Scan'}
            </button>
          </form>
        </div>

        {/* Right Split Column: Quick Verification Cards + Latest Scan Feed */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-5">
            <div className="flex items-center justify-between mb-1">
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                Quick Test Cards
              </h2>
              <ShieldCheck className="h-4 w-4 text-[#22C7E8]" />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3.5">
              Tap a registered badge to simulate scanning its encrypted QR token
            </p>
            <div className="space-y-2 max-h-[270px] overflow-y-auto pr-1">
              {activePeople.slice(0, 6).map((p) => (
                <button
                  key={p.id}
                  onClick={() => void submitToken(p.qrToken, 'qr_scan')}
                  disabled={busy}
                  className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200/80 dark:border-[#223047] hover:border-[#356DF3]/50 hover:bg-[#356DF3]/[0.04] dark:hover:bg-[#172133] flex items-center justify-between gap-3 transition-all"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={p.photoUrl} name={p.fullName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#101828] dark:text-slate-100 truncate">{p.fullName}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {p.personCode} · {p.personType}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[#356DF3] shrink-0">Scan</span>
                </button>
              ))}
              <button
                onClick={() => void submitToken('SAMS-T-INVALID000000', 'qr_scan')}
                disabled={busy}
                className="w-full text-left px-3.5 py-2.5 rounded-xl border border-[#E5484D]/30 hover:bg-[#E5484D]/10 flex items-center justify-between text-xs font-medium text-[#E5484D] transition-colors"
              >
                <span>Test Invalid / Revoked ID Token</span>
                <span className="font-semibold">Test</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-5">
            <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white mb-3">
              Recent Scans
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {recentScans.length === 0 ? (
                <p className="text-xs text-slate-500 py-5 text-center">Waiting for first scan...</p>
              ) : (
                recentScans.slice(0, 7).map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#101828] dark:text-slate-100 truncate">
                        {ev.fullName ?? 'Invalid Token'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        <span
                          className={
                            ev.action === 'clock_in'
                              ? 'text-[#16A36A] font-medium'
                              : ev.action === 'clock_out'
                                ? 'text-[#356DF3] font-medium'
                                : ev.resultStatus === 'warning'
                                  ? 'text-[#F5A623] font-medium'
                                  : 'text-[#E5484D] font-medium'
                          }
                        >
                          {ev.action.replace('_', ' ')}
                        </span>
                        {' · '}
                        {ev.message}
                      </p>
                      {ev.isOutOfZone && (
                        <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F5A623]/15 text-[#9c6508] dark:text-[#F5A623] text-[10px] font-bold">
                          <MapPin className="h-2.5 w-2.5" />
                          Out of Zone ({formatDistanceLabel(ev.distanceFromCampusMeters)})
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {formatTimeShort(ev.serverRecordedAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
