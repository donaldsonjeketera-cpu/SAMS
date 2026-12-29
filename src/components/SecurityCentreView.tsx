import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Laptop,
  KeyRound,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Copy,
  Smartphone,
  Ban,
  Send,
  FileCheck2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApprovalRequestItem,
  MfaStatus,
  SecurityEventItem,
  UserSessionItem,
} from '../types.ts';
import { SamsAppIcon } from './SamsBrand.tsx';
import type { ToastTone } from './Toast.tsx';

interface SecurityCentreViewProps {
  orgId: number | null;
  userRole: string;
  onRefreshProfile: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

type SecTab = 'mfa' | 'events' | 'sessions' | 'approvals';

export function SecurityCentreView({
  orgId,
  userRole,
  onRefreshProfile,
  onToast,
}: SecurityCentreViewProps) {
  const isAdmin = userRole === 'super_admin' || userRole === 'org_owner' || userRole === 'admin';
  const [tab, setTab] = useState<SecTab>('mfa');
  const [loading, setLoading] = useState(true);

  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<number | null>(null);
  const [approvals, setApprovals] = useState<ApprovalRequestItem[]>([]);
  const [actionsRegistry, setActionsRegistry] = useState<
    Record<string, { label: string; risk: string; dualApproval: boolean }>
  >({});

  // TOTP Setup flow
  const [setupQr, setSetupQr] = useState<string | null>(null);
  const [manualKey, setManualKey] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [confirmCode, setConfirmCode] = useState('');
  const [verifyCode, setVerifyCode] = useState('');

  // Phone + OTP test flow
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneTotp, setPhoneTotp] = useState('');
  const [otpChannel, setOtpChannel] = useState<'totp' | 'whatsapp' | 'sms'>('totp');
  const [otpChallengeId, setOtpChallengeId] = useState<number | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpNotice, setOtpNotice] = useState<string | null>(null);

  // Approval Request submission
  const [newActionKey, setNewActionKey] = useState('change_security_config');
  const [newReason, setNewReason] = useState('');
  const [approvalTotp, setApprovalTotp] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = orgId ? `?orgId=${orgId}` : '';
      const promises: Promise<Response>[] = [
        authFetch('/api/mfa/status'),
        authFetch(`/api/security/sessions${qs}`),
      ];
      if (isAdmin) {
        promises.push(authFetch(`/api/security/events${qs}`));
        promises.push(authFetch(`/api/approvals${qs}`));
      }
      const results = await Promise.all(promises);
      if (results[0].ok) {
        const md: MfaStatus = await results[0].json();
        setMfa(md);
        if (md.phone && !phoneInput) setPhoneInput(md.phone);
      }
      if (results[1].ok) {
        const sd = await results[1].json();
        setSessions(sd.sessions ?? []);
        setCurrentSessionId(sd.currentSessionId ?? null);
      }
      if (isAdmin && results[2]?.ok) {
        const ed = await results[2].json();
        setEvents(ed.events ?? []);
      }
      if (isAdmin && results[3]?.ok) {
        const ad = await results[3].json();
        setApprovals(ad.approvals ?? []);
        setActionsRegistry(ad.actionsRegistry ?? {});
      }
    } catch {
      onToast('Could not load security records', undefined, 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, orgId, onToast, phoneInput]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const startTotpSetup = async () => {
    const res = await authFetch('/api/mfa/totp/setup', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      onToast('Setup failed', data.error, 'error');
      return;
    }
    setSetupQr(data.qrDataUrl);
    setManualKey(data.manualKey);
    setRecoveryCodes(data.recoveryCodes ?? []);
    onToast('Authenticator key generated', 'Scan the QR code and enter the 6-digit code to activate MFA.', 'info');
  };

  const confirmTotp = async () => {
    const res = await authFetch('/api/mfa/totp/confirm', {
      method: 'POST',
      body: JSON.stringify({ code: confirmCode.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Verification failed', data.error, 'error');
      return;
    }
    onToast('MFA Enabled', 'Authenticator app verification is now active on your account.', 'success');
    setConfirmCode('');
    setSetupQr(null);
    setManualKey(null);
    await loadAll();
    onRefreshProfile();
  };

  const testVerifyTotp = async () => {
    const res = await authFetch('/api/mfa/totp/verify', {
      method: 'POST',
      body: JSON.stringify({ code: verifyCode.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Invalid code', data.error, 'error');
      return;
    }
    onToast(
      data.usedRecovery ? 'Recovery code accepted' : 'MFA verified',
      'Current session marked MFA-verified.',
      'success',
    );
    setVerifyCode('');
    await loadAll();
  };

  const savePhone = async () => {
    const res = await authFetch('/api/mfa/phone', {
      method: 'POST',
      body: JSON.stringify({ phone: phoneInput.trim(), totpCode: phoneTotp.trim() || undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Phone update failed', data.error, 'error');
      return;
    }
    onToast('Security phone updated', data.phone, 'success');
    setPhoneTotp('');
    await loadAll();
  };

  const requestOtp = async () => {
    setOtpNotice(null);
    const res = await authFetch('/api/otp/request', {
      method: 'POST',
      body: JSON.stringify({ actionKey: 'change_security_config', channel: otpChannel }),
    });
    const data = await res.json();
    setOtpNotice(data.detail || data.error);
    if (data.challengeId) setOtpChallengeId(data.challengeId);
    if (!res.ok) {
      onToast('OTP Provider Notice', data.detail || data.error, 'warning');
      await loadAll();
      return;
    }
    onToast('OTP challenge created', data.detail, 'info');
    await loadAll();
  };

  const verifyOtpChallenge = async () => {
    if (!otpChallengeId) return;
    const res = await authFetch('/api/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId: otpChallengeId, code: otpCode.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Verification failed', data.error, 'error');
      return;
    }
    onToast('OTP Verified', `Action "${data.actionKey}" authorized.`, 'success');
    setOtpCode('');
    setOtpChallengeId(null);
    await loadAll();
  };

  const revokeSession = async (id: number) => {
    const res = await authFetch(`/api/security/sessions/${id}/revoke`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      onToast('Could not revoke session', data.error, 'error');
      return;
    }
    onToast('Session terminated', `Device session #${id} revoked.`, 'success');
    await loadAll();
  };

  const submitApproval = async () => {
    if (newReason.trim().length < 5) {
      onToast('Enter a clear reason (min 5 characters)', undefined, 'warning');
      return;
    }
    const res = await authFetch('/api/approvals', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: orgId ?? undefined,
        actionKey: newActionKey,
        reason: newReason.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Request failed', data.error, 'error');
      return;
    }
    onToast('Approval request submitted', undefined, 'success');
    setNewReason('');
    await loadAll();
  };

  const actOnApproval = async (id: number, decision: 'approve' | 'reject') => {
    const res = await authFetch(`/api/approvals/${id}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ totpCode: approvalTotp.trim() || undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      onToast('Action blocked', data.error, 'error');
      return;
    }
    onToast(
      decision === 'approve' ? 'Approval recorded' : 'Request rejected',
      `Status: ${data.approval?.status ?? decision}`,
      decision === 'approve' ? 'success' : 'info',
    );
    setApprovalTotp('');
    await loadAll();
  };

  const copyRecoveryCodes = () => {
    if (recoveryCodes.length === 0) return;
    void navigator.clipboard.writeText(recoveryCodes.join('\n'));
    onToast('Copied recovery codes', 'Store these securely offline.', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl bg-[#101828] border border-[#223047] p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <SamsAppIcon size="md" className="ring-1 ring-white/15" />
          <div>
            <p className="text-[11px] font-bold tracking-[0.12em] text-[#22C7E8] uppercase">
              Enterprise Cybersecurity
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight">Security Centre</h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Mandatory MFA enrollment, OTP step-up verification, device session control, and dual-approval governance.
            </p>
          </div>
        </div>
        <button
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-[#223047] pb-3">
        {[
          { id: 'mfa' as const, label: 'MFA & OTP Setup', icon: KeyRound, show: true },
          { id: 'sessions' as const, label: `Active Sessions (${sessions.filter((s) => !s.isRevoked).length})`, icon: Laptop, show: true },
          { id: 'events' as const, label: 'Security Events', icon: ShieldAlert, show: isAdmin },
          { id: 'approvals' as const, label: `Approval Centre (${approvals.filter((a) => a.status === 'pending' || a.status === 'partially_approved').length})`, icon: FileCheck2, show: isAdmin },
        ]
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#356DF3] text-white shadow-sm shadow-[#356DF3]/25'
                    : 'bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* TAB: MFA & OTP */}
      {tab === 'mfa' && (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Authenticator App TOTP */}
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                  Authenticator App MFA (TOTP)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Works immediately with Google Authenticator, Microsoft Authenticator, or Authy.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                  mfa?.mfaEnabled ? 'bg-[#16A36A]/15 text-[#16A36A]' : 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                }`}
              >
                {mfa?.mfaEnabled ? 'MFA Enabled' : 'Not Enrolled'}
              </span>
            </div>

            {!setupQr && (
              <button
                onClick={() => void startTotpSetup()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold shadow-sm shadow-[#356DF3]/25"
              >
                <ShieldCheck className="h-4 w-4" />
                {mfa?.mfaEnabled ? 'Rotate Authenticator Secret' : 'Enable Authenticator App MFA'}
              </button>
            )}

            {setupQr && (
              <div className="rounded-2xl border border-[#356DF3]/30 bg-[#F5F7FB] dark:bg-[#172133] p-5 space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <img src={setupQr} alt="TOTP MFA QR Code" className="h-40 w-40 rounded-xl bg-white p-2 border border-slate-200" />
                  <div className="space-y-2 text-xs min-w-0">
                    <p className="font-semibold text-[#101828] dark:text-white">
                      1. Scan this QR code in your authenticator app
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">Manual key:</p>
                    <code className="block font-mono text-[11px] break-all rounded-lg bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] px-2.5 py-1.5">
                      {manualKey}
                    </code>
                  </div>
                </div>

                {recoveryCodes.length > 0 && (
                  <div className="rounded-xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-[11px] font-bold text-[#101828] dark:text-white">
                        One-Time Recovery Codes (Save Offline)
                      </p>
                      <button
                        onClick={copyRecoveryCodes}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#356DF3]"
                      >
                        <Copy className="h-3 w-3" />
                        Copy
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11px]">
                      {recoveryCodes.map((c) => (
                        <span key={c} className="px-2 py-1 rounded bg-[#F5F7FB] dark:bg-[#172133] text-center">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    value={confirmCode}
                    onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-sm font-mono tracking-widest"
                  />
                  <button
                    onClick={() => void confirmTotp()}
                    className="px-4 py-2.5 rounded-xl bg-[#16A36A] hover:bg-[#128a58] text-white text-xs font-semibold"
                  >
                    Activate MFA
                  </button>
                </div>
              </div>
            )}

            {mfa?.mfaEnabled && (
              <div className="pt-4 border-t border-slate-100 dark:border-[#223047] space-y-3">
                <p className="text-xs font-semibold text-[#101828] dark:text-white">
                  Verify Active Session (Recovery codes remaining: {mfa.recoveryCodesRemaining})
                </p>
                <div className="flex gap-2">
                  <input
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    placeholder="6-digit code or XXXX-XXXX"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-mono"
                  />
                  <button
                    onClick={() => void testVerifyTotp()}
                    className="px-4 py-2 rounded-xl bg-[#101828] dark:bg-[#356DF3] text-white text-xs font-semibold"
                  >
                    Verify
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Phone & Step-Up OTP Verification */}
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                  Security Phone & Step-Up OTP
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure WhatsApp / SMS OTP delivery alongside Authenticator App verification.
                </p>
              </div>
              <Smartphone className="h-5 w-5 text-[#22C7E8]" />
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Registered Admin Phone Number
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+44 7700 900000"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-mono"
                />
                {mfa?.mfaEnabled && (
                  <input
                    value={phoneTotp}
                    onChange={(e) => setPhoneTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="MFA code"
                    className="w-28 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-mono"
                  />
                )}
                <button
                  onClick={() => void savePhone()}
                  className="px-4 py-2 rounded-xl bg-[#101828] dark:bg-[#356DF3] text-white text-xs font-semibold shrink-0"
                >
                  Save Phone
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-[#223047] space-y-3">
              <p className="text-xs font-semibold text-[#101828] dark:text-white">
                Request Step-Up OTP Challenge
              </p>
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                {[
                  { id: 'totp' as const, label: 'Authenticator', ready: Boolean(mfa?.mfaEnabled) },
                  { id: 'whatsapp' as const, label: 'WhatsApp', ready: Boolean(mfa?.providers.whatsapp) },
                  { id: 'sms' as const, label: 'SMS', ready: Boolean(mfa?.providers.sms) },
                ].map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setOtpChannel(ch.id)}
                    className={`rounded-xl border p-2.5 text-left transition-all ${
                      otpChannel === ch.id
                        ? 'border-[#356DF3] bg-[#356DF3]/8'
                        : 'border-slate-200 dark:border-[#223047]'
                    }`}
                  >
                    <p className="font-semibold text-[#101828] dark:text-white">{ch.label}</p>
                    <p className={`text-[10px] mt-0.5 ${ch.ready ? 'text-[#16A36A]' : 'text-[#F5A623]'}`}>
                      {ch.ready ? 'Ready' : 'Needs setup'}
                    </p>
                  </button>
                ))}
              </div>
              <button
                onClick={() => void requestOtp()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold"
              >
                <Send className="h-3.5 w-3.5" />
                Request Verification Code
              </button>
              {otpNotice && (
                <p className="text-[11px] rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200 dark:border-[#223047] px-3 py-2 text-slate-600 dark:text-slate-300">
                  {otpNotice}
                </p>
              )}
              {otpChallengeId && (
                <div className="flex gap-2">
                  <input
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-mono"
                  />
                  <button
                    onClick={() => void verifyOtpChallenge()}
                    className="px-4 py-2 rounded-xl bg-[#16A36A] text-white text-xs font-semibold"
                  >
                    Confirm OTP
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Recent OTP Audit Trail */}
          <section className="lg:col-span-2 rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#223047]">
              <h3 className="font-display text-sm font-bold text-[#101828] dark:text-white">OTP & MFA Verification Log</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F7FB] dark:bg-[#172133] text-slate-500 text-[10px] uppercase">
                  <tr>
                    <th className="px-5 py-2.5">User</th>
                    <th className="px-4 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Channel</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Attempts</th>
                    <th className="px-5 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#223047]">
                  {(mfa?.recentChallenges ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-6 text-center text-slate-500">
                        No verification challenges recorded yet.
                      </td>
                    </tr>
                  ) : (
                    (mfa?.recentChallenges ?? []).map((c) => (
                      <tr key={c.id}>
                        <td className="px-5 py-3 font-medium">{c.userEmail || '—'}</td>
                        <td className="px-4 py-3 font-mono text-[11px]">{c.actionKey}</td>
                        <td className="px-4 py-3 uppercase text-[10px] font-semibold">{c.channel}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              c.deliveryStatus === 'verified'
                                ? 'bg-[#16A36A]/15 text-[#16A36A]'
                                : c.deliveryStatus === 'unconfigured_provider'
                                  ? 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                                  : 'bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {c.deliveryStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono">{c.attempts}/{c.maxAttempts}</td>
                        <td className="px-5 py-3 text-right text-slate-500">
                          {new Date(c.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB: ACTIVE SESSIONS */}
      {tab === 'sessions' && (
        <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-[#223047]">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Active Devices & Sessions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Revoking a session immediately blocks that device on its next server request.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5F7FB] dark:bg-[#172133] text-slate-500 text-[10px] uppercase">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">IP Address</th>
                  <th className="px-4 py-3">MFA</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#223047]">
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#101828] dark:text-white">
                        {s.userFullName || s.userEmail}
                        {s.id === currentSessionId && (
                          <span className="ml-2 text-[10px] font-bold text-[#22C7E8]">(This device)</span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500">{s.userEmail}</p>
                    </td>
                    <td className="px-4 py-3.5">{s.deviceLabel}</td>
                    <td className="px-4 py-3.5 font-mono text-[11px]">{s.ipAddress || '—'}</td>
                    <td className="px-4 py-3.5">
                      {s.mfaVerified ? (
                        <span className="text-[#16A36A] font-semibold">Verified</span>
                      ) : (
                        <span className="text-slate-400">Standard</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          s.isRevoked ? 'bg-[#E5484D]/10 text-[#E5484D]' : 'bg-[#16A36A]/10 text-[#16A36A]'
                        }`}
                      >
                        {s.isRevoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {!s.isRevoked && (
                        <button
                          onClick={() => void revokeSession(s.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5484D]/30 text-[#E5484D] hover:bg-[#E5484D]/10 text-[11px] font-semibold"
                        >
                          <Ban className="h-3 w-3" />
                          Terminate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: SECURITY EVENTS */}
      {tab === 'events' && isAdmin && (
        <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-[#223047]">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Security Incident & Activity Feed
            </h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-[#223047]">
            {events.length === 0 ? (
              <p className="px-6 py-8 text-center text-xs text-slate-500">No security events logged yet.</p>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className="px-6 py-4 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          ev.severity === 'critical' || ev.severity === 'high'
                            ? 'bg-[#E5484D]/15 text-[#E5484D]'
                            : ev.severity === 'warning'
                              ? 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                              : 'bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8]'
                        }`}
                      >
                        {ev.severity}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#101828] dark:text-white">
                        {ev.eventType}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">{ev.message}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {ev.deviceInfo || 'Unknown device'} · IP {ev.ipAddress || '—'}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB: APPROVAL CENTRE */}
      {tab === 'approvals' && isAdmin && (
        <div className="space-y-6">
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Submit Protected Action Request
            </h2>
            <div className="grid sm:grid-cols-3 gap-3">
              <select
                value={newActionKey}
                onChange={(e) => setNewActionKey(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-medium"
              >
                {Object.entries(actionsRegistry).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label} ({v.dualApproval ? 'Dual Approval' : 'Single Approval'})
                  </option>
                ))}
              </select>
              <input
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                placeholder="Justification for this protected action..."
                className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500">
                Critical actions require two distinct administrators before execution.
              </p>
              <button
                onClick={() => void submitApproval()}
                className="px-4 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold"
              >
                Request Approval
              </button>
            </div>
          </section>

          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#223047] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                Pending & Completed Approvals
              </h3>
              {mfa?.mfaEnabled && (
                <input
                  value={approvalTotp}
                  onChange={(e) => setApprovalTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="MFA code for approvals"
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-mono w-44"
                />
              )}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#223047]">
              {approvals.length === 0 ? (
                <p className="px-6 py-8 text-center text-xs text-slate-500">No approval requests in queue.</p>
              ) : (
                approvals.map((item) => {
                  const meta = actionsRegistry[item.actionKey];
                  const canDecide = item.status === 'pending' || item.status === 'partially_approved';
                  return (
                    <div key={item.id} className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#101828] dark:text-white">
                            {meta?.label ?? item.actionKey}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              item.riskLevel === 'critical'
                                ? 'bg-[#E5484D]/15 text-[#E5484D]'
                                : 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                            }`}
                          >
                            {item.riskLevel}
                          </span>
                          {item.requiresDualApproval && (
                            <span className="text-[10px] font-semibold text-[#356DF3] dark:text-[#22C7E8]">
                              Dual Approval
                            </span>
                          )}
                          <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10">
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{item.reason}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Requested by {item.requesterEmail}
                          {item.firstApproverEmail ? ` · 1st: ${item.firstApproverEmail}` : ''}
                          {item.secondApproverEmail ? ` · 2nd: ${item.secondApproverEmail}` : ''}
                        </p>
                      </div>

                      {canDecide && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => void actOnApproval(item.id, 'approve')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#16A36A] hover:bg-[#128a58] text-white text-xs font-semibold"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            onClick={() => void actOnApproval(item.id, 'reject')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E5484D]/30 text-[#E5484D] hover:bg-[#E5484D]/10 text-xs font-semibold"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
