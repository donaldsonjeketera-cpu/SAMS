import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  FileText,
  Lock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Trash2,
  Ban,
  RefreshCw,
  Eye,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isPlatformSecurityRole } from '../lib/rbac.ts';
import { canAccessModerationSettings } from '../lib/socialPolicy.ts';
import type {
  AppUser,
  CommunitySettings,
  ContentReportItem,
  ModerationActionItem,
} from '../types.ts';
import type { ToastTone } from './Toast.tsx';

interface ModerationViewProps {
  orgId: number | null;
  currentUser: AppUser;
  onUpdated?: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

interface ModerationOverview {
  openReports: number;
  escalatedReports: number;
  resolvedReports: number;
  removedPosts: number;
  pendingPosts: number;
  settings: CommunitySettings | null;
}

interface InvestigatedMessage {
  id: number;
  senderUserId: number;
  senderName: string | null;
  body: string;
  messageType: string;
  createdAt: string;
}

type ModTab = 'reports' | 'policies' | 'logs' | 'investigation';

export function ModerationView({ orgId, currentUser, onUpdated, onToast }: ModerationViewProps) {
  const canEditPolicies = canAccessModerationSettings(currentUser.role);
  const canInvestigate = isPlatformSecurityRole(currentUser.role);

  const [tab, setTab] = useState<ModTab>('reports');
  const [overview, setOverview] = useState<ModerationOverview | null>(null);
  const [reports, setReports] = useState<ContentReportItem[]>([]);
  const [logs, setLogs] = useState<ModerationActionItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Policy draft
  const [policyDraft, setPolicyDraft] = useState<CommunitySettings | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Resolution note per report
  const [noteDraft, setNoteDraft] = useState<Record<number, string>>({});

  // Investigation form
  const [invConvId, setInvConvId] = useState('');
  const [invReportId, setInvReportId] = useState('');
  const [invJustification, setInvJustification] = useState('');
  const [invLoading, setInvLoading] = useState(false);
  const [invMessages, setInvMessages] = useState<InvestigatedMessage[] | null>(null);

  const loadModeration = useCallback(async () => {
    if (!orgId && !canInvestigate) return;
    setLoading(true);
    try {
      const qs = orgId ? `?orgId=${orgId}` : '';
      const [ovRes, rRes, lRes] = await Promise.all([
        authFetch(`/api/social/moderation/overview${qs}`),
        authFetch(`/api/social/moderation/reports${qs}`),
        canEditPolicies ? authFetch(`/api/social/moderation/logs${qs}`) : Promise.resolve(null),
      ]);
      if (ovRes.ok) {
        const d = (await ovRes.json()) as ModerationOverview;
        setOverview(d);
        if (d.settings) setPolicyDraft(d.settings);
      }
      if (rRes.ok) {
        setReports((await rRes.json()).reports ?? []);
      }
      if (lRes && lRes.ok) {
        setLogs((await lRes.json()).logs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, canEditPolicies, canInvestigate]);

  useEffect(() => {
    void loadModeration();
  }, [loadModeration]);

  const handleReportAction = async (
    report: ContentReportItem,
    status: 'reviewing' | 'escalated' | 'resolved' | 'dismissed',
    options?: { removeContent?: boolean; suspendReportedUser?: boolean },
  ) => {
    const res = await authFetch(`/api/social/moderation/reports/${report.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status,
        resolutionNote: noteDraft[report.id]?.trim() || undefined,
        removeContent: Boolean(options?.removeContent),
        suspendReportedUser: Boolean(options?.suspendReportedUser),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      onToast('Action failed', d.error, 'error');
      return;
    }
    onToast('Report updated', `Report #${report.id} marked as ${status}.`, 'success');
    await loadModeration();
    onUpdated?.();
  };

  const handleSavePolicies = async (e: FormEvent) => {
    e.preventDefault();
    if (!policyDraft || !orgId) return;
    setSavingPolicy(true);
    try {
      const res = await authFetch(`/api/social/moderation/settings?orgId=${orgId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          socialEnabled: policyDraft.socialEnabled,
          allowStudentPosts: policyDraft.allowStudentPosts,
          allowEmployeePosts: policyDraft.allowEmployeePosts,
          allowStudentDirectMessages: policyDraft.allowStudentDirectMessages,
          allowAdultToStudentDm: policyDraft.allowAdultToStudentDm,
          allowVoiceNotes: policyDraft.allowVoiceNotes,
          requirePostApproval: policyDraft.requirePostApproval,
          maxAttachmentMb: Number(policyDraft.maxAttachmentMb),
          guidelinesText: policyDraft.guidelinesText,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast('Could not save safety policies', d.error, 'error');
        return;
      }
      if (d.settings) setPolicyDraft(d.settings);
      onToast('Safety policies updated', 'All community and safeguarding rules are active immediately.', 'success');
      await loadModeration();
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleInvestigate = async (e: FormEvent) => {
    e.preventDefault();
    const convId = Number.parseInt(invConvId, 10);
    if (!Number.isFinite(convId) || convId <= 0) {
      onToast('Enter a valid conversation ID', undefined, 'warning');
      return;
    }
    if (invJustification.trim().length < 20) {
      onToast('Justification too short', 'Provide at least 20 characters documenting the safeguarding or legal basis.', 'warning');
      return;
    }
    setInvLoading(true);
    try {
      const res = await authFetch('/api/social/moderation/investigate-conversation', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: convId,
          reportId: invReportId ? Number.parseInt(invReportId, 10) : undefined,
          justification: invJustification.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast('Investigation denied', d.error, 'error');
        return;
      }
      setInvMessages(d.messages ?? []);
      onToast('Audit-logged access granted', `Investigation of conversation #${convId} permanently recorded.`, 'warning');
      await loadModeration();
    } finally {
      setInvLoading(false);
    }
  };

  const tabs: Array<{ id: ModTab; label: string; show: boolean }> = [
    { id: 'reports', label: `Reports Queue (${reports.filter((r) => ['open', 'reviewing', 'escalated'].includes(r.status)).length})`, show: true },
    { id: 'policies', label: 'Safety Policies', show: canEditPolicies },
    { id: 'logs', label: 'Audit Logs', show: canEditPolicies },
    { id: 'investigation', label: 'Safeguarding Investigation', show: canInvestigate },
  ];

  const severityStyle = (sev: string) => {
    if (sev === 'critical') return 'bg-[#E5484D]/15 text-[#E5484D]';
    if (sev === 'high') return 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]';
    return 'bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8]';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white flex items-center gap-2.5">
            <ShieldCheck className="h-6 w-6 text-[#356DF3]" />
            Moderation & Safety Centre
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Protect students and staff with safeguarding workflows, reporting triage, and transparent audit trails.
          </p>
        </div>
        <button
          onClick={() => void loadModeration()}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-xs font-semibold hover:bg-slate-50 dark:hover:bg-[#172133] w-fit"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Open Reports', value: overview?.openReports ?? 0, tone: 'text-[#356DF3] dark:text-[#22C7E8]' },
          { label: 'Escalated Safeguarding', value: overview?.escalatedReports ?? 0, tone: 'text-[#E5484D]' },
          { label: 'Resolved Cases', value: overview?.resolvedReports ?? 0, tone: 'text-[#16A36A]' },
          { label: 'Removed Content', value: overview?.removedPosts ?? 0, tone: 'text-[#F5A623]' },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className={`font-display text-2xl font-bold tabular-nums mt-2 ${card.tone}`}>
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] w-fit">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[#356DF3] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {/* Reports Queue */}
      {tab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-10 text-center">
              <ShieldCheck className="h-8 w-8 text-[#16A36A] mx-auto mb-2" />
              <p className="font-display text-sm font-bold text-[#101828] dark:text-white">
                No safety reports in queue
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Community reports submitted from posts, comments, or chats will appear here immediately.
              </p>
            </div>
          ) : (
            reports.map((rep) => (
              <article
                key={rep.id}
                className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${severityStyle(rep.severity)}`}>
                        {rep.severity}
                      </span>
                      <span className="text-xs font-semibold capitalize text-[#101828] dark:text-white">
                        {rep.category.replace('_', ' ')} · {rep.targetType} #{rep.targetId}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        Report #{rep.id}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200">{rep.description}</p>
                    <p className="text-[11px] text-slate-500">
                      Submitted by {rep.reporterName} on {new Date(rep.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize bg-slate-100 dark:bg-[#172133] text-slate-700 dark:text-slate-200 shrink-0">
                    {rep.status}
                  </span>
                </div>

                {rep.resolutionNote && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] px-3 py-2">
                    Resolution note: {rep.resolutionNote}
                  </p>
                )}

                {['open', 'reviewing', 'escalated'].includes(rep.status) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-[#1f2c42] flex flex-col sm:flex-row gap-2.5">
                    <input
                      value={noteDraft[rep.id] ?? ''}
                      onChange={(e) => setNoteDraft((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                      placeholder="Add moderator decision note (optional)..."
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleReportAction(rep, 'escalated')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F5A623]/40 text-[#b87609] dark:text-[#F5A623] hover:bg-[#F5A623]/10 text-xs font-semibold"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Escalate
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReportAction(rep, 'resolved', { removeContent: true })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5484D]/30 text-[#E5484D] hover:bg-[#E5484D]/10 text-xs font-semibold"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove Content
                      </button>
                      {canEditPolicies && rep.reportedUserId && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleReportAction(rep, 'resolved', {
                              removeContent: true,
                              suspendReportedUser: true,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E5484D] text-white text-xs font-semibold"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Suspend User
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleReportAction(rep, 'resolved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16A36A] text-white text-xs font-semibold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Resolve
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReportAction(rep, 'dismissed')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#223047] text-xs font-semibold"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      )}

      {/* Safety Policies */}
      {tab === 'policies' && canEditPolicies && policyDraft && (
        <form
          onSubmit={handleSavePolicies}
          className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-5 max-w-3xl"
        >
          <div>
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Community & Minor Safeguarding Controls
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Direct messaging between adults and students is disabled by default to uphold child safeguarding.
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
            {[
              {
                key: 'socialEnabled' as const,
                label: 'Enable SAMS Social feed & communities',
                desc: 'Turn off to restrict the organisation strictly to attendance tracking.',
              },
              {
                key: 'allowStudentPosts' as const,
                label: 'Allow students to publish posts',
                desc: 'Let student accounts share updates and join community discussions.',
              },
              {
                key: 'allowEmployeePosts' as const,
                label: 'Allow employees to publish posts',
                desc: 'Let staff members share workplace updates and event notes.',
              },
              {
                key: 'allowStudentDirectMessages' as const,
                label: 'Allow student-to-student direct messages',
                desc: 'Disabled by default for safety. Enable only with active moderation.',
              },
              {
                key: 'allowAdultToStudentDm' as const,
                label: 'Allow adult staff to student direct messages',
                desc: 'Strictly off by default. Use class/group channels for transparent communication.',
              },
              {
                key: 'allowVoiceNotes' as const,
                label: 'Allow voice note attachments in chat',
                desc: 'Enable browser audio recording inside approved conversations.',
              },
              {
                key: 'requirePostApproval' as const,
                label: 'Require moderator approval before publishing',
                desc: 'Holds non-moderator posts in review before appearing on the feed.',
              },
            ].map((item) => (
              <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#101828] dark:text-white">{item.label}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={policyDraft[item.key]}
                  onClick={() =>
                    setPolicyDraft((prev) => (prev ? { ...prev, [item.key]: !prev[item.key] } : prev))
                  }
                  className={`relative h-6 w-11 rounded-full transition-colors shrink-0 ${
                    policyDraft[item.key] ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      policyDraft[item.key] ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              Community Guidelines Banner Text
            </label>
            <textarea
              rows={3}
              minLength={10}
              maxLength={1200}
              value={policyDraft.guidelinesText}
              onChange={(e) =>
                setPolicyDraft((prev) => (prev ? { ...prev, guidelinesText: e.target.value } : prev))
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={savingPolicy}
            className="px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold shadow-sm shadow-[#356DF3]/25 disabled:opacity-60"
          >
            {savingPolicy ? 'Saving...' : 'Save Safety Policies'}
          </button>
        </form>
      )}

      {/* Audit Logs */}
      {tab === 'logs' && canEditPolicies && (
        <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 dark:border-[#1f2c42] flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#356DF3]" />
            <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
              Immutable Moderation Audit Log
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F5F7FB] dark:bg-[#172133] text-left text-slate-500 uppercase tracking-wider text-[10px]">
                  <th className="px-5 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Moderator</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Target</th>
                  <th className="px-5 py-3 font-semibold">Reason / Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                      No moderation actions recorded yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-5 py-3 font-mono text-slate-500 whitespace-nowrap">
                        {l.createdAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#101828] dark:text-white">{l.moderatorName}</td>
                      <td className="px-4 py-3 font-mono text-[#356DF3] dark:text-[#22C7E8]">{l.actionType}</td>
                      <td className="px-4 py-3 text-slate-500">
                        {l.targetType} #{l.targetId ?? '—'}
                      </td>
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                        {l.justification || l.reason}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Safeguarding Investigation (Platform Security / Super Admin ONLY) */}
      {tab === 'investigation' && canInvestigate && (
        <div className="space-y-5 max-w-3xl">
          <div className="rounded-2xl border border-[#E5484D]/30 bg-[#E5484D]/10 p-5 flex items-start gap-3">
            <Lock className="h-5 w-5 text-[#E5484D] shrink-0 mt-0.5" />
            <div className="text-xs text-[#7a1b1f] dark:text-red-200 space-y-1">
              <p className="font-bold text-sm">Strictly Audited Safeguarding Access</p>
              <p>
                Private conversations are hidden from all administrators—including Super Admin—by default. Opening a conversation here permanently writes an immutable audit record and high-severity security alert with your identity and documented justification.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleInvestigate}
            className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4"
          >
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Conversation ID
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  value={invConvId}
                  onChange={(e) => setInvConvId(e.target.value)}
                  placeholder="e.g. 42"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Linked Report ID (optional)
                </label>
                <input
                  type="number"
                  min={1}
                  value={invReportId}
                  onChange={(e) => setInvReportId(e.target.value)}
                  placeholder="e.g. 12"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Documented Safeguarding / Legal Justification (min 20 characters)
              </label>
              <textarea
                required
                minLength={20}
                maxLength={600}
                rows={3}
                value={invJustification}
                onChange={(e) => setInvJustification(e.target.value)}
                placeholder="State the case reference and safeguarding or legal necessity for inspecting this conversation..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={invLoading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#101828] dark:bg-[#E5484D] text-white text-sm font-semibold disabled:opacity-60"
            >
              <Eye className="h-4 w-4" />
              {invLoading ? 'Logging & Opening...' : 'Record Audit Log & Inspect'}
            </button>
          </form>

          {invMessages && (
            <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#101828] dark:text-white flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[#E5484D]" />
                  Transcript — Conversation #{invConvId} ({invMessages.length} messages)
                </h3>
                <button
                  type="button"
                  onClick={() => setInvMessages(null)}
                  className="text-xs font-semibold text-slate-500 hover:underline"
                >
                  Close
                </button>
              </div>
              {invMessages.length === 0 ? (
                <p className="text-xs text-slate-500">No messages in this conversation.</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {invMessages.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3 text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#101828] dark:text-white">
                          {m.senderName || `User #${m.senderUserId}`}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {m.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-200">{m.body || `[${m.messageType}]`}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
