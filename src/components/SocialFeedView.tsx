import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Pin,
  Trash2,
  Flag,
  ImagePlus,
  Send,
  Calendar,
  MapPin,
  Plus,
  Search,
  BarChart2,
  Megaphone,
  BookOpen,
  Users,
  X,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isModeratorRole } from '../lib/socialPolicy.ts';
import { isSchoolOrgType } from '../lib/rbac.ts';
import type { AppUser, Organization, SocialComment, SocialGroup, SocialPost } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface SocialFeedViewProps {
  orgId: number | null;
  organization: Organization | null;
  currentUser: AppUser;
  realtimeTick: number;
  onOpenChat?: () => void;
  onOpenCommunities?: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

const POST_TYPES: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All Updates' },
  { id: 'announcement', label: 'Announcements' },
  { id: 'news', label: 'News' },
  { id: 'event', label: 'Events' },
  { id: 'educational', label: 'Learning' },
  { id: 'staff_notice', label: 'Staff Notices' },
  { id: 'poll', label: 'Polls' },
];

const REACTION_EMOJIS = ['❤️', '👍', '🎉', '👏', '💡'];

export function SocialFeedView({
  orgId,
  organization,
  currentUser,
  realtimeTick,
  onOpenChat,
  onOpenCommunities,
  onToast,
}: SocialFeedViewProps) {
  const isMod = isModeratorRole(currentUser.role);
  const isSchool = isSchoolOrgType(organization?.type);

  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [groups, setGroups] = useState<SocialGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [postType, setPostType] = useState<SocialPost['postType']>('post');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [groupId, setGroupId] = useState<string>('');
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [isPinned, setIsPinned] = useState(false);
  const [posting, setPosting] = useState(false);

  // Comments drawer per post
  const [expandedPostId, setExpandedPostId] = useState<number | null>(null);
  const [comments, setComments] = useState<Record<number, SocialComment[]>>({});
  const [commentDraft, setCommentDraft] = useState<Record<number, string>>({});

  // Report modal
  const [reportTarget, setReportTarget] = useState<SocialPost | null>(null);
  const [reportCategory, setReportCategory] = useState<'inappropriate' | 'bullying' | 'harassment' | 'spam' | 'impersonation' | 'safeguarding'>('inappropriate');
  const [reportReason, setReportReason] = useState('');

  // Reaction picker
  const [emojiMenuPostId, setEmojiMenuPostId] = useState<number | null>(null);

  const loadFeed = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ orgId: String(orgId), type: filterType });
      if (savedOnly) qs.set('saved', 'true');
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      const [feedRes, grpRes] = await Promise.all([
        authFetch(`/api/social/feed?${qs.toString()}`),
        authFetch(`/api/social/groups?orgId=${orgId}`),
      ]);
      if (feedRes.ok) {
        const d = await feedRes.json();
        setPosts(d.posts ?? []);
      }
      if (grpRes.ok) {
        const g = await grpRes.json();
        setGroups(g.groups ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, filterType, savedOnly, searchQuery]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, realtimeTick]);

  const handleImagePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Unsupported file', 'Choose a PNG, JPEG, WebP, or GIF image.', 'error');
      return;
    }
    if (file.size > 1024 * 1024) {
      onToast('Image too large', 'Please select an image under 1 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setMediaUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!orgId || !content.trim()) return;
    setPosting(true);
    try {
      const res = await authFetch('/api/social/posts', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          groupId: groupId ? Number(groupId) : null,
          postType,
          title: title.trim() || null,
          content: content.trim(),
          mediaUrl,
          mediaType: mediaUrl ? 'image' : 'none',
          pollOptions: postType === 'poll' ? pollOptions.map((o) => o.trim()).filter(Boolean) : undefined,
          eventDate: postType === 'event' && eventDate ? eventDate : null,
          eventLocation: postType === 'event' && eventLocation ? eventLocation : null,
          isPinned: isMod ? isPinned : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('Could not publish post', data.error, 'error');
        return;
      }
      onToast(
        data.awaitingApproval ? 'Submitted for review' : 'Post published',
        data.awaitingApproval ? 'A moderator will approve your post shortly.' : undefined,
        'success',
      );
      setTitle('');
      setContent('');
      setMediaUrl(null);
      setEventDate('');
      setEventLocation('');
      setPollOptions(['', '']);
      setIsPinned(false);
      setGroupId('');
      setComposerOpen(false);
      await loadFeed();
    } finally {
      setPosting(false);
    }
  };

  const reactToPost = async (post: SocialPost, emoji: string) => {
    setEmojiMenuPostId(null);
    const res = await authFetch(`/api/social/posts/${post.id}/react?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    if (res.ok) {
      await loadFeed();
    }
  };

  const toggleSave = async (post: SocialPost) => {
    const res = await authFetch(`/api/social/posts/${post.id}/save?orgId=${orgId}`, { method: 'POST' });
    if (res.ok) {
      const d = await res.json();
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, isSaved: d.isSaved } : p)));
      onToast(d.isSaved ? 'Saved to bookmarks' : 'Removed from bookmarks', undefined, 'info');
    }
  };

  const sharePost = async (post: SocialPost) => {
    const res = await authFetch(`/api/social/posts/${post.id}/share?orgId=${orgId}`, { method: 'POST' });
    if (res.ok) {
      const d = await res.json();
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, sharesCount: d.sharesCount } : p)));
      onToast('Shared within organisation', 'Update link count updated.', 'success');
    }
  };

  const votePoll = async (postId: number, optionIndex: number) => {
    const res = await authFetch(`/api/social/posts/${postId}/vote?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ optionIndex }),
    });
    if (res.ok) {
      const d = await res.json();
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, myVoteIndex: d.myVoteIndex, pollOptions: d.pollOptions }
            : p,
        ),
      );
    }
  };

  const toggleComments = async (postId: number) => {
    if (expandedPostId === postId) {
      setExpandedPostId(null);
      return;
    }
    setExpandedPostId(postId);
    const res = await authFetch(`/api/social/posts/${postId}/comments?orgId=${orgId}`);
    if (res.ok) {
      const d = await res.json();
      setComments((prev) => ({ ...prev, [postId]: d.comments ?? [] }));
    }
  };

  const submitComment = async (postId: number) => {
    const text = (commentDraft[postId] ?? '').trim();
    if (!text) return;
    const res = await authFetch(`/api/social/posts/${postId}/comments?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ content: text }),
    });
    if (res.ok) {
      setCommentDraft((prev) => ({ ...prev, [postId]: '' }));
      const listRes = await authFetch(`/api/social/posts/${postId}/comments?orgId=${orgId}`);
      if (listRes.ok) {
        const d = await listRes.json();
        setComments((prev) => ({ ...prev, [postId]: d.comments ?? [] }));
      }
      await loadFeed();
    }
  };

  const deletePost = async (postId: number) => {
    const res = await authFetch(`/api/social/posts/${postId}?orgId=${orgId}`, { method: 'DELETE' });
    if (res.ok) {
      onToast('Post removed', undefined, 'info');
      await loadFeed();
    }
  };

  const togglePin = async (postId: number) => {
    const res = await authFetch(`/api/social/posts/${postId}/pin?orgId=${orgId}`, { method: 'POST' });
    if (res.ok) await loadFeed();
  };

  const submitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) return;
    const res = await authFetch(`/api/social/reports?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'post',
        targetId: reportTarget.id,
        reportedUserId: reportTarget.authorUserId,
        category: reportCategory,
        description: reportReason.trim(),
      }),
    });
    if (res.ok) {
      onToast('Report submitted', 'Our safety & moderation team will review it promptly.', 'info');
      setReportTarget(null);
      setReportReason('');
    } else {
      const d = await res.json().catch(() => ({}));
      onToast('Could not submit report', d.error, 'error');
    }
  };

  const postTypeLabel = (t: string) => {
    if (t === 'announcement') return 'Announcement';
    if (t === 'staff_notice') return 'Staff Notice';
    if (t === 'educational') return 'Learning';
    if (t === 'news') return 'News';
    if (t === 'event') return 'Event';
    if (t === 'poll') return 'Poll';
    if (t === 'activity') return 'Activity';
    return 'Update';
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6 items-start">
      {/* Main Social Feed Column */}
      <div className="lg:col-span-8 space-y-5">
        {/* Welcome / Privacy Header */}
        <div className="rounded-3xl bg-[#101828] border border-[#223047] p-6 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#22C7E8]">
              {isSchool ? 'School Social Community · Free Forever' : 'Workplace Social Community'}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold">
              {organization?.name ?? 'Community Feed'}
            </h1>
            <p className="text-xs text-slate-300">
              Updates, announcements, events, and polls. Personal attendance records stay strictly private.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setComposerOpen((v) => !v)}
            className="px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-lg shadow-[#356DF3]/30 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New Post</span>
          </button>
        </div>

        {/* Post Composer */}
        {composerOpen && (
          <form
            onSubmit={handleCreatePost}
            className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Avatar src={currentUser.avatarUrl} name={currentUser.fullName || currentUser.email} size="sm" />
                <div>
                  <p className="text-sm font-semibold text-[#101828] dark:text-white">
                    {currentUser.fullName || currentUser.email}
                  </p>
                  <p className="text-[11px] text-slate-500">{ROLE_LABELS[currentUser.role]}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <select
                value={postType}
                onChange={(e) => setPostType(e.target.value as SocialPost['postType'])}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-medium"
              >
                <option value="post">Community Update</option>
                {isMod && <option value="announcement">Official Announcement</option>}
                <option value="news">{isSchool ? 'School News' : 'Workplace News'}</option>
                <option value="event">Event Announcement</option>
                <option value="educational">Educational Resource</option>
                {isMod && <option value="staff_notice">Staff Notice</option>}
                <option value="activity">Community Activity</option>
                <option value="poll">Poll / Survey</option>
              </select>

              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-medium"
              >
                <option value="">All Members (Main Feed)</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Headline or title (optional)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm font-medium"
            />

            <textarea
              required
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                isSchool
                  ? 'Share an update, notice, or learning resource with your school...'
                  : 'Share a project update, milestone, or notice with your team...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
            />

            {postType === 'event' && (
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                />
                <input
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  placeholder="Event location or venue"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                />
              </div>
            )}

            {postType === 'poll' && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Poll Options</p>
                {pollOptions.map((opt, idx) => (
                  <input
                    key={idx}
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                  />
                ))}
                {pollOptions.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-xs font-semibold text-[#356DF3] hover:underline"
                  >
                    + Add another option
                  </button>
                )}
              </div>
            )}

            {mediaUrl && (
              <div className="relative inline-block">
                <img
                  src={mediaUrl}
                  alt="Attachment preview"
                  className="max-h-56 rounded-2xl border border-slate-200 dark:border-[#223047] object-cover"
                />
                <button
                  type="button"
                  onClick={() => setMediaUrl(null)}
                  className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/70 text-white flex items-center justify-center"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#1f2c42]">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#356DF3] cursor-pointer">
                  <ImagePlus className="h-4 w-4" />
                  <span>Photo</span>
                  <input type="file" accept="image/*" onChange={handleImagePick} className="hidden" />
                </label>
                {isMod && (
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPinned}
                      onChange={(e) => setIsPinned(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Pin to top</span>
                  </label>
                )}
              </div>

              <button
                type="submit"
                disabled={posting}
                className="px-5 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{posting ? 'Publishing...' : 'Publish'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Search & Filter Toolbar */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search posts, notices, or authors..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setSavedOnly((v) => !v)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                savedOnly
                  ? 'border-[#356DF3] bg-[#356DF3]/10 text-[#356DF3]'
                  : 'border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-slate-600 dark:text-slate-300'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Saved</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {POST_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterType(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  filterType === t.id
                    ? 'bg-[#101828] text-white dark:bg-white dark:text-[#101828]'
                    : 'bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Feed List */}
        {loading && posts.length === 0 ? (
          <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-8 text-center text-sm text-slate-500">
            Loading community updates...
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-10 text-center space-y-2">
            <Megaphone className="h-8 w-8 text-slate-400 mx-auto" />
            <p className="font-display text-base font-bold text-[#101828] dark:text-white">
              No updates match this filter
            </p>
            <p className="text-xs text-slate-500">
              Start a conversation or publish an announcement for your community.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => {
              const totalVotes = post.pollOptions.reduce((sum, o) => sum + o.votes, 0);
              return (
                <article
                  key={post.id}
                  className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 sm:p-6 space-y-4"
                >
                  {/* Author Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={post.authorAvatar} name={post.authorName} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white truncate">
                          <span className="truncate">{post.authorName}</span>
                          {post.isPinned && (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#356DF3]">
                              <Pin className="h-3 w-3" /> Pinned
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {ROLE_LABELS[post.authorRole]} · {postTypeLabel(post.postType)}
                          {post.groupName ? ` · ${post.groupName}` : ''} ·{' '}
                          {new Date(post.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {post.canPin && (
                        <button
                          type="button"
                          onClick={() => void togglePin(post.id)}
                          aria-label={post.isPinned ? 'Unpin post' : 'Pin post'}
                          className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
                            post.isPinned
                              ? 'text-[#356DF3] bg-[#356DF3]/10'
                              : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-[#172133]'
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {post.canDelete && (
                        <button
                          type="button"
                          onClick={() => void deletePost(post.id)}
                          aria-label="Remove post"
                          className="h-8 w-8 rounded-lg text-slate-400 hover:text-[#E5484D] hover:bg-[#E5484D]/10 flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setReportTarget(post)}
                        aria-label="Report post"
                        className="h-8 w-8 rounded-lg text-slate-400 hover:text-[#F5A623] hover:bg-[#F5A623]/10 flex items-center justify-center"
                      >
                        <Flag className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="space-y-2">
                    {post.title && (
                      <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white leading-snug">
                        {post.title}
                      </h2>
                    )}
                    <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {post.content}
                    </p>
                  </div>

                  {post.postType === 'event' && (post.eventDate || post.eventLocation) && (
                    <div className="rounded-2xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/80 dark:border-[#223047] px-4 py-3 flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-200">
                      {post.eventDate && (
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <Calendar className="h-4 w-4 text-[#356DF3]" />
                          {post.eventDate}
                        </span>
                      )}
                      {post.eventLocation && (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-[#16A36A]" />
                          {post.eventLocation}
                        </span>
                      )}
                    </div>
                  )}

                  {post.mediaUrl && post.mediaType === 'image' && (
                    <img
                      src={post.mediaUrl}
                      alt={post.title || 'Community post photo'}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[420px] object-cover rounded-2xl border border-slate-200/80 dark:border-[#223047]"
                    />
                  )}

                  {/* Interactive Poll */}
                  {post.postType === 'poll' && post.pollOptions.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                        <BarChart2 className="h-3.5 w-3.5 text-[#356DF3]" />
                        <span className="tabular-nums">{totalVotes} vote{totalVotes === 1 ? '' : 's'}</span>
                      </div>
                      {post.pollOptions.map((opt, idx) => {
                        const pct = totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0;
                        const selected = post.myVoteIndex === idx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => void votePoll(post.id, idx)}
                            className={`relative w-full text-left rounded-xl border px-3.5 py-2.5 text-xs overflow-hidden transition-colors ${
                              selected
                                ? 'border-[#356DF3] text-[#101828] dark:text-white font-semibold'
                                : 'border-slate-200 dark:border-[#223047] text-slate-700 dark:text-slate-200 hover:border-[#356DF3]/50'
                            }`}
                          >
                            <div
                              className="absolute inset-y-0 left-0 bg-[#356DF3]/15 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                            <div className="relative flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5">
                                {selected && <Check className="h-3.5 w-3.5 text-[#356DF3]" />}
                                {opt.label}
                              </span>
                              <span className="font-mono tabular-nums text-[11px]">{pct}%</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Actions Bar */}
                  <div className="pt-3 border-t border-slate-100 dark:border-[#1f2c42] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 sm:gap-2 relative">
                      <button
                        type="button"
                        onClick={() => void reactToPost(post, post.myReaction || '❤️')}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setEmojiMenuPostId(emojiMenuPostId === post.id ? null : post.id);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          post.myReaction
                            ? 'bg-[#E5484D]/10 text-[#E5484D]'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172133]'
                        }`}
                      >
                        {post.myReaction ? <span>{post.myReaction}</span> : <Heart className="h-4 w-4" />}
                        <span className="tabular-nums">{post.likesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setEmojiMenuPostId(emojiMenuPostId === post.id ? null : post.id)}
                        className="px-2 py-1.5 rounded-xl text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-[#172133]"
                        title="Choose reaction"
                      >
                        +
                      </button>

                      {emojiMenuPostId === post.id && (
                        <div className="absolute bottom-full left-0 mb-2 flex items-center gap-1 p-1.5 rounded-2xl bg-white dark:bg-[#172133] border border-slate-200 dark:border-[#223047] shadow-xl z-20">
                          {REACTION_EMOJIS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => void reactToPost(post, em)}
                              className="h-8 w-8 rounded-xl hover:bg-slate-100 dark:hover:bg-[#223047] text-base"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void toggleComments(post.id)}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172133] inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span className="tabular-nums">{post.commentsCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void sharePost(post)}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172133] inline-flex items-center gap-1.5"
                      >
                        <Share2 className="h-4 w-4" />
                        <span className="tabular-nums">{post.sharesCount}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void toggleSave(post)}
                      aria-label={post.isSaved ? 'Remove bookmark' : 'Save post'}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                        post.isSaved
                          ? 'text-[#356DF3] bg-[#356DF3]/10'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172133]'
                      }`}
                    >
                      <Bookmark className="h-4 w-4" />
                      <span>{post.isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                  </div>

                  {/* Comments Thread */}
                  {expandedPostId === post.id && (
                    <div className="pt-3 border-t border-slate-100 dark:border-[#1f2c42] space-y-3">
                      <div className="space-y-2.5 max-h-60 overflow-y-auto">
                        {(comments[post.id] ?? []).length === 0 ? (
                          <p className="text-xs text-slate-500">No comments yet. Start the discussion.</p>
                        ) : (
                          (comments[post.id] ?? []).map((c) => (
                            <div key={c.id} className="flex items-start gap-2.5 text-xs">
                              <Avatar src={c.authorAvatar} name={c.authorName} size="sm" />
                              <div className="flex-1 rounded-2xl bg-[#F5F7FB] dark:bg-[#172133] px-3.5 py-2">
                                <span className="font-semibold text-[#101828] dark:text-white">
                                  {c.authorName}
                                </span>
                                <span className="text-[11px] text-slate-400 ml-2">
                                  {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <p className="text-slate-700 dark:text-slate-200 mt-0.5">{c.content}</p>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          value={commentDraft[post.id] ?? ''}
                          onChange={(e) => setCommentDraft((prev) => ({ ...prev, [post.id]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void submitComment(post.id);
                            }
                          }}
                          placeholder="Write a respectful comment..."
                          className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void submitComment(post.id)}
                          className="h-9 px-3.5 rounded-xl bg-[#356DF3] text-white text-xs font-semibold"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Context Rail */}
      <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
        <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[#356DF3]" />
              <span>{isSchool ? 'School Communities' : 'Workplace Groups'}</span>
            </h2>
            {onOpenCommunities && (
              <button
                type="button"
                onClick={onOpenCommunities}
                className="text-xs font-semibold text-[#356DF3] hover:underline"
              >
                View all
              </button>
            )}
          </div>
          <div className="space-y-2">
            {groups.slice(0, 5).map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={onOpenCommunities}
                className="w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 hover:bg-[#F5F7FB] dark:hover:bg-[#172133] text-left transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="h-9 w-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{ backgroundColor: g.iconColor || '#356DF3' }}
                  >
                    {g.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">{g.name}</p>
                    <p className="text-[11px] text-slate-500 capitalize">
                      {g.groupType.replace('_', ' ')} · {g.memberCount} members
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {onOpenChat && (
            <button
              type="button"
              onClick={onOpenChat}
              className="w-full py-2.5 px-4 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] hover:bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-xs font-semibold"
            >
              Open Messages & Group Chats
            </button>
          )}
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#101828] dark:text-white font-display">
            <ShieldCheck className="h-4 w-4 text-[#16A36A]" />
            <span>Community Safety</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {isSchool
              ? 'This private school space protects student privacy. Personal phone numbers, addresses, and attendance records are never shared publicly.'
              : 'This private workplace community is isolated to your organisation. Report any inappropriate posts using the flag button.'}
          </p>
          <div className="flex items-center gap-1.5 text-[11px] text-[#356DF3] dark:text-[#22C7E8] pt-1">
            <BookOpen className="h-3.5 w-3.5" />
            <span>Respectful, moderated communication</span>
          </div>
        </div>
      </aside>

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-[#101828]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={submitReport}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Report Post to Safety Team
              </h3>
              <button type="button" onClick={() => setReportTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Category</label>
              <select
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value as typeof reportCategory)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              >
                <option value="inappropriate">Inappropriate Content</option>
                <option value="bullying">Bullying / Cyberbullying</option>
                <option value="harassment">Harassment</option>
                <option value="safeguarding">Urgent Safeguarding Concern</option>
                <option value="impersonation">Impersonation</option>
                <option value="spam">Spam</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Details *</label>
              <textarea
                required
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Tell our moderators what happened..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#E5484D] text-white text-xs font-semibold"
              >
                Submit Report
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
