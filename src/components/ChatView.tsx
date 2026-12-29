import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Send,
  Search,
  Plus,
  Paperclip,
  Mic,
  Square,
  BellOff,
  Bell,
  ShieldAlert,
  Ban,
  Reply,
  Check,
  CheckCheck,
  X,
  ArrowLeft,
  Users,
  FileText,
  Lock,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AppUser, ChatMessage, ConversationSummary, SocialMember } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface ChatViewProps {
  orgId: number | null;
  currentUser: AppUser;
  onlineUserIds: number[];
  initialConversationId?: number | null;
  realtimeTick: number;
  wsConnected: boolean;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '👏', '🙏', '✅'];

export function ChatView({
  orgId,
  currentUser,
  onlineUserIds,
  initialConversationId,
  realtimeTick,
  wsConnected,
  onToast,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<number | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<SocialMember[]>([]);
  const [convSearch, setConvSearch] = useState('');
  const [msgSearch, setMsgSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<{
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
    messageType: 'image' | 'document' | 'voice';
  } | null>(null);
  const [sending, setSending] = useState(false);

  // Voice recording
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // New chat modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatMode, setNewChatMode] = useState<'direct' | 'group'>('direct');
  const [memberSearch, setMemberSearch] = useState('');
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);

  // Report modal
  const [reportMsg, setReportMsg] = useState<ChatMessage | null>(null);
  const [reportDesc, setReportDesc] = useState('');
  const [reportCat, setReportCat] = useState<'harassment' | 'bullying' | 'inappropriate' | 'safeguarding' | 'spam'>('inappropriate');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    if (!orgId) return;
    const res = await authFetch(`/api/social/conversations?orgId=${orgId}`);
    if (res.ok) {
      const d = await res.json();
      setConversations(d.conversations ?? []);
    }
  }, [orgId]);

  const loadMessages = useCallback(async () => {
    if (!selectedConvId) return;
    const qs = msgSearch.trim() ? `?q=${encodeURIComponent(msgSearch.trim())}` : '';
    const res = await authFetch(`/api/social/conversations/${selectedConvId}/messages${qs}`);
    if (res.ok) {
      const d = await res.json();
      setMessages(d.messages ?? []);
      void authFetch(`/api/social/conversations/${selectedConvId}/read`, { method: 'POST' });
    }
  }, [selectedConvId, msgSearch]);

  const loadMembers = useCallback(async () => {
    if (!orgId) return;
    const qs = memberSearch.trim() ? `&q=${encodeURIComponent(memberSearch.trim())}` : '';
    const res = await authFetch(`/api/social/members?orgId=${orgId}${qs}`);
    if (res.ok) {
      const d = await res.json();
      setMembers(d.members ?? []);
    }
  }, [orgId, memberSearch]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, realtimeTick]);

  useEffect(() => {
    if (initialConversationId) setSelectedConvId(initialConversationId);
  }, [initialConversationId]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages, realtimeTick]);

  useEffect(() => {
    if (newChatOpen) void loadMembers();
  }, [newChatOpen, loadMembers]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedConvId]);

  const activeConv = conversations.find((c) => c.id === selectedConvId) ?? null;

  const handleFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      onToast('File too large', 'Attachments must be under 4 MB.', 'error');
      return;
    }
    const isImg = file.type.startsWith('image/');
    const reader = new FileReader();
    reader.onload = () => {
      setPendingAttachment({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl: String(reader.result),
        messageType: isImg ? 'image' : 'document',
      });
    };
    reader.readAsDataURL(file);
  };

  const toggleVoiceRecord = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        const reader = new FileReader();
        reader.onload = () => {
          setPendingAttachment({
            fileName: `voice-note-${Date.now()}.webm`,
            mimeType: 'audio/webm',
            sizeBytes: blob.size,
            dataUrl: String(reader.result),
            messageType: 'voice',
          });
        };
        reader.readAsDataURL(blob);
      };
      rec.start();
      mediaRecorderRef.current = rec;
      setRecording(true);
    } catch {
      onToast('Microphone unavailable', 'Allow microphone access to send a voice note.', 'error');
    }
  };

  const handleSend = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedConvId || (!draft.trim() && !pendingAttachment)) return;
    setSending(true);
    try {
      const res = await authFetch(`/api/social/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: draft.trim(),
          messageType: pendingAttachment ? pendingAttachment.messageType : 'text',
          replyToMessageId: replyTo?.id ?? null,
          attachment: pendingAttachment
            ? {
                fileName: pendingAttachment.fileName,
                mimeType: pendingAttachment.mimeType,
                sizeBytes: pendingAttachment.sizeBytes,
                dataUrl: pendingAttachment.dataUrl,
              }
            : null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        onToast('Could not send message', d.error, 'error');
        return;
      }
      setDraft('');
      setPendingAttachment(null);
      setReplyTo(null);
      await Promise.all([loadMessages(), loadConversations()]);
    } finally {
      setSending(false);
    }
  };

  const reactMessage = async (msgId: number, emoji: string) => {
    await authFetch(`/api/social/messages/${msgId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    await loadMessages();
  };

  const startDirectChat = async (userId: number) => {
    const res = await authFetch(`/api/social/conversations/direct?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ recipientUserId: userId }),
    });
    const d = await res.json();
    if (!res.ok) {
      onToast('Direct message blocked', d.error, 'error');
      return;
    }
    setNewChatOpen(false);
    await loadConversations();
    setSelectedConvId(d.conversationId);
  };

  const createGroupChat = async () => {
    if (!groupTitle.trim() || selectedGroupIds.length === 0) {
      onToast('Enter a title and choose at least one member', undefined, 'error');
      return;
    }
    const res = await authFetch(`/api/social/conversations/group?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ title: groupTitle.trim(), participantUserIds: selectedGroupIds }),
    });
    const d = await res.json();
    if (!res.ok) {
      onToast('Could not create group', d.error, 'error');
      return;
    }
    setNewChatOpen(false);
    setGroupTitle('');
    setSelectedGroupIds([]);
    await loadConversations();
    setSelectedConvId(d.conversationId);
  };

  const toggleMute = async () => {
    if (!activeConv) return;
    const res = await authFetch(`/api/social/conversations/${activeConv.id}/mute`, { method: 'POST' });
    if (res.ok) {
      const d = await res.json();
      onToast(d.isMuted ? 'Conversation muted' : 'Notifications unmuted', undefined, 'info');
      await loadConversations();
    }
  };

  const blockOtherUser = async () => {
    if (!activeConv?.otherUserId) return;
    const res = await authFetch(`/api/social/blocks?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ blockedUserId: activeConv.otherUserId, reason: 'Blocked from chat' }),
    });
    if (res.ok) {
      onToast('User blocked', 'They can no longer message you.', 'info');
      setSelectedConvId(null);
      await loadConversations();
    }
  };

  const submitMsgReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportMsg || !reportDesc.trim()) return;
    const res = await authFetch(`/api/social/reports?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'message',
        targetId: reportMsg.id,
        reportedUserId: reportMsg.senderUserId,
        category: reportCat,
        description: reportDesc.trim(),
      }),
    });
    if (res.ok) {
      onToast('Message reported', 'Moderators have received your safety report.', 'info');
      setReportMsg(null);
      setReportDesc('');
    }
  };

  const filteredConvs = conversations.filter((c) => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return true;
    return `${c.title} ${c.lastMessagePreview ?? ''}`.toLowerCase().includes(q);
  });

  return (
    <div className="relative rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] overflow-hidden grid lg:grid-cols-12 h-[calc(100vh-11rem)] min-h-[540px]">
      {/* Left: Conversation List */}
      <div
        className={`lg:col-span-4 border-r border-slate-200 dark:border-[#223047] flex flex-col min-h-0 ${
          selectedConvId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200 dark:border-[#223047] space-y-3 shrink-0">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Messages
              </h1>
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${wsConnected ? 'bg-[#16A36A]' : 'bg-slate-400'}`} />
                {wsConnected ? 'Live sync connected' : 'Connecting...'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              aria-label="New message"
              className="h-9 px-3 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              <span>New</span>
            </button>
          </div>
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Search chats or groups..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1f2c42]">
          {filteredConvs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 space-y-2">
              <p>No conversations yet.</p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="text-[#356DF3] font-semibold hover:underline"
              >
                Start a chat or group
              </button>
            </div>
          ) : (
            filteredConvs.map((c) => {
              const online = c.otherUserId ? onlineUserIds.includes(c.otherUserId) || c.isOnline : false;
              const active = selectedConvId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedConvId(c.id)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                    active
                      ? 'bg-[#356DF3]/10 dark:bg-[#356DF3]/15'
                      : 'hover:bg-[#F5F7FB] dark:hover:bg-[#172133]'
                  }`}
                >
                  <div className="relative shrink-0">
                    {c.type === 'direct' ? (
                      <Avatar src={c.avatarUrl} name={c.title} size="md" />
                    ) : (
                      <div className="h-10 w-10 rounded-full bg-[#101828] dark:bg-[#223047] text-white flex items-center justify-center">
                        <Users className="h-4.5 w-4.5" />
                      </div>
                    )}
                    {online && (
                      <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#16A36A] ring-2 ring-white dark:ring-[#101828]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                        {c.title}
                      </p>
                      <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                        {new Date(c.lastMessageAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-[11px] text-slate-500 truncate">
                        {c.lastMessagePreview || (c.isReadOnly ? 'Announcement channel' : 'Tap to message')}
                      </p>
                      {c.unreadCount > 0 && (
                        <span className="min-w-[18px] h-4.5 px-1 rounded-full bg-[#356DF3] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right: Message Thread */}
      <div className={`lg:col-span-8 flex flex-col min-h-0 ${!selectedConvId ? 'hidden lg:flex' : 'flex'}`}>
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="h-14 w-14 rounded-2xl bg-[#356DF3]/10 text-[#356DF3] flex items-center justify-center">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">
              Private Organisation Messaging
            </h2>
            <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
              Select a conversation or start a new chat. Private conversations are restricted to members of your organisation and protected by safeguarding rules.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#223047] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setSelectedConvId(null)}
                  className="lg:hidden h-9 w-9 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] flex items-center justify-center shrink-0"
                  aria-label="Back to chats"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[#101828] dark:text-white truncate">
                    {activeConv.title}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {activeConv.type === 'direct'
                      ? activeConv.isOnline ? 'Online now' : ROLE_LABELS[activeConv.otherUserRole ?? 'member']
                      : `${activeConv.participantCount} participants${activeConv.isMonitored ? ' · Monitored school channel' : ''}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  value={msgSearch}
                  onChange={(e) => setMsgSearch(e.target.value)}
                  placeholder="Find..."
                  className="hidden sm:block w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                />
                <button
                  type="button"
                  onClick={() => void toggleMute()}
                  title={activeConv.isMuted ? 'Unmute' : 'Mute'}
                  className="h-9 w-9 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-500"
                >
                  {activeConv.isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                </button>
                {activeConv.otherUserId && (
                  <button
                    type="button"
                    onClick={() => void blockOtherUser()}
                    title="Block user"
                    className="h-9 w-9 rounded-xl hover:bg-[#E5484D]/10 hover:text-[#E5484D] flex items-center justify-center text-slate-500"
                  >
                    <Ban className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Messages Scroll */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F5F7FB]/60 dark:bg-[#0B1120]/40">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}
                >
                  {!m.isMine && activeConv.type !== 'direct' && (
                    <span className="text-[11px] font-medium text-slate-500 mb-0.5 px-2">
                      {m.senderName}
                    </span>
                  )}
                  <div
                    className={`group relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                      m.isMine
                        ? 'bg-[#356DF3] text-white rounded-br-md'
                        : 'bg-white dark:bg-[#172133] text-[#101828] dark:text-slate-100 border border-slate-200/80 dark:border-[#223047] rounded-bl-md'
                    }`}
                  >
                    {m.replyTo && (
                      <div
                        className={`mb-1.5 rounded-lg px-2.5 py-1 text-[11px] ${
                          m.isMine ? 'bg-white/15 text-white/90' : 'bg-[#F5F7FB] dark:bg-[#101828] text-slate-500'
                        }`}
                      >
                        <span className="font-semibold">{m.replyTo.senderName}: </span>
                        {m.replyTo.body}
                      </div>
                    )}

                    {m.attachments.map((att) =>
                      att.mimeType.startsWith('image/') ? (
                        <img
                          key={att.id}
                          src={att.dataUrl}
                          alt={att.fileName}
                          className="max-h-56 rounded-xl mb-2 object-cover"
                        />
                      ) : att.mimeType.startsWith('audio/') ? (
                        <audio key={att.id} controls src={att.dataUrl} className="w-56 max-w-full mb-2" />
                      ) : (
                        <a
                          key={att.id}
                          href={att.dataUrl}
                          download={att.fileName}
                          className={`flex items-center gap-2 rounded-xl px-3 py-2 mb-2 text-xs font-medium ${
                            m.isMine ? 'bg-white/15 text-white' : 'bg-[#F5F7FB] dark:bg-[#101828] text-[#356DF3]'
                          }`}
                        >
                          <FileText className="h-4 w-4 shrink-0" />
                          <span className="truncate">{att.fileName}</span>
                        </a>
                      ),
                    )}

                    {m.body && <p className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</p>}

                    <div
                      className={`mt-1 flex items-center justify-end gap-1.5 text-[10px] ${
                        m.isMine ? 'text-white/75' : 'text-slate-400'
                      }`}
                    >
                      <span className="tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      {m.isMine &&
                        (m.status === 'read' ? (
                          <CheckCheck className="h-3.5 w-3.5 text-[#22C7E8]" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        ))}
                    </div>

                    {/* Hover Actions */}
                    <div
                      className={`hidden group-hover:flex absolute -top-7 ${
                        m.isMine ? 'right-0' : 'left-0'
                      } items-center gap-0.5 bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] rounded-xl p-1 shadow-md z-10`}
                    >
                      {QUICK_EMOJIS.slice(0, 3).map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => void reactMessage(m.id, em)}
                          className="h-6 w-6 rounded-lg hover:bg-slate-100 dark:hover:bg-[#172133] text-xs"
                        >
                          {em}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setReplyTo(m)}
                        className="h-6 w-6 rounded-lg hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-500"
                        title="Reply"
                      >
                        <Reply className="h-3 w-3" />
                      </button>
                      {!m.isMine && (
                        <button
                          type="button"
                          onClick={() => setReportMsg(m)}
                          className="h-6 w-6 rounded-lg hover:bg-[#E5484D]/10 flex items-center justify-center text-slate-500 hover:text-[#E5484D]"
                          title="Report message"
                        >
                          <ShieldAlert className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {m.reactions.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1 px-1">
                      {m.reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          type="button"
                          onClick={() => void reactMessage(m.id, rx.emoji)}
                          className={`px-1.5 py-0.5 rounded-full text-[11px] border ${
                            rx.mine
                              ? 'border-[#356DF3] bg-[#356DF3]/10'
                              : 'border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133]'
                          }`}
                        >
                          {rx.emoji} {rx.count}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {/* Reply / Attachment preview */}
            {(replyTo || pendingAttachment) && (
              <div className="px-4 py-2 border-t border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] flex items-center justify-between gap-2 text-xs">
                <div className="truncate">
                  {replyTo && (
                    <span>
                      Replying to <strong>{replyTo.senderName}</strong>: {replyTo.body.slice(0, 60)}
                    </span>
                  )}
                  {pendingAttachment && (
                    <span className="ml-2 font-semibold text-[#356DF3]">
                      📎 {pendingAttachment.fileName}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    setPendingAttachment(null);
                  }}
                  className="text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={handleSend}
              className="p-3 border-t border-slate-200 dark:border-[#223047] flex items-center gap-2 shrink-0"
            >
              <label
                className="h-10 w-10 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
                title="Attach image or document"
              >
                <Paperclip className="h-4.5 w-4.5" />
                <input
                  type="file"
                  accept="image/*,.pdf,.txt"
                  onChange={handleFilePick}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => void toggleVoiceRecord()}
                title={recording ? 'Stop recording' : 'Record voice note'}
                className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  recording
                    ? 'bg-[#E5484D] text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-[#172133] text-slate-500'
                }`}
              >
                {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4.5 w-4.5" />}
              </button>

              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  activeConv.isReadOnly
                    ? 'Official announcement channel'
                    : 'Type a message...'
                }
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
              />
              <button
                type="submit"
                disabled={sending || (!draft.trim() && !pendingAttachment)}
                className="h-10 px-4 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
              >
                <Send className="h-4 w-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </>
        )}
      </div>

      {/* Floating New Message Button on Mobile */}
      {!selectedConvId && (
        <button
          type="button"
          onClick={() => setNewChatOpen(true)}
          aria-label="Start new conversation"
          className="lg:hidden absolute bottom-5 right-5 h-13 w-13 rounded-full bg-[#356DF3] text-white shadow-xl shadow-[#356DF3]/40 flex items-center justify-center"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-[#101828]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Start Conversation
              </h3>
              <button type="button" onClick={() => setNewChatOpen(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F7FB] dark:bg-[#172133] rounded-xl">
              {(['direct', 'group'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setNewChatMode(m)}
                  className={`py-2 text-xs font-semibold rounded-lg ${
                    newChatMode === m ? 'bg-[#356DF3] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m === 'direct' ? 'Direct Message' : 'Group Chat'}
                </button>
              ))}
            </div>
            {newChatMode === 'group' && (
              <input
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="Group chat name (e.g. Science Club)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            )}
            <input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search organisation members..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            />
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {members
                .filter((m) => !m.isSelf && m.id !== currentUser.id)
                .map((m) => {
                  const picked = selectedGroupIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        if (newChatMode === 'direct') {
                          void startDirectChat(m.id);
                        } else {
                          setSelectedGroupIds((prev) =>
                            picked ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                          );
                        }
                      }}
                      className="w-full py-2.5 px-2 flex items-center justify-between gap-3 hover:bg-[#F5F7FB] dark:hover:bg-[#172133] rounded-xl text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                            {m.displayName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {ROLE_LABELS[m.role]} {m.departmentName ? `· ${m.departmentName}` : ''}
                          </p>
                        </div>
                      </div>
                      {newChatMode === 'group' && (
                        <span className={`text-xs font-semibold ${picked ? 'text-[#356DF3]' : 'text-slate-400'}`}>
                          {picked ? 'Added' : 'Add'}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
            {newChatMode === 'group' && (
              <button
                type="button"
                onClick={() => void createGroupChat()}
                className="w-full py-2.5 rounded-xl bg-[#356DF3] text-white text-xs font-semibold"
              >
                Create Group ({selectedGroupIds.length} selected)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Report Message Modal */}
      {reportMsg && (
        <div className="fixed inset-0 z-50 bg-[#101828]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={submitMsgReport}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Report Message
            </h3>
            <select
              value={reportCat}
              onChange={(e) => setReportCat(e.target.value as typeof reportCat)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            >
              <option value="harassment">Harassment</option>
              <option value="bullying">Bullying / Cyberbullying</option>
              <option value="safeguarding">Safeguarding Concern</option>
              <option value="inappropriate">Inappropriate Content</option>
              <option value="spam">Spam</option>
            </select>
            <textarea
              required
              rows={3}
              value={reportDesc}
              onChange={(e) => setReportDesc(e.target.value)}
              placeholder="Explain why this message violates community guidelines..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReportMsg(null)} className="px-4 py-2 text-xs text-slate-500">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#E5484D] text-white text-xs font-semibold">
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
