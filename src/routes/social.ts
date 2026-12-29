import express, { type Response } from 'express';
import { and, asc, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  communitySettings,
  contentReports,
  conversationParticipants,
  conversations,
  departments,
  groupMemberships,
  messageAttachments,
  messageReactions,
  messages,
  moderationActions,
  notifications,
  organizations,
  pollVotes,
  postComments,
  postReactions,
  savedPosts,
  securityEvents,
  socialEvents,
  socialGroups,
  socialPosts,
  userBlocks,
  userProfiles,
  users,
} from '../db/schema.ts';
import { writeAuditLog } from '../db/service.ts';
import { requireAuth, requireRoles, type AuthRequest, type UserRole } from '../middleware/auth.ts';
import { isOrgAdminRole, isPlatformSecurityRole, isSchoolOrgType, isSuperAdminRole } from '../lib/rbac.ts';
import { createRateLimiter } from '../lib/security.ts';
import {
  canAccessModerationSettings,
  evaluateDirectMessagePolicy,
  isModeratorRole,
  isSafeMediaOrAttachmentUrl,
  isStudentRole,
  parsePollOptions,
} from '../lib/socialPolicy.ts';
import { emitToOrg, emitToUser, emitToUsers, getOnlineUserIds } from '../lib/realtime.ts';

const router = express.Router();

const postLimiter = createRateLimiter({ name: 'social-post', windowMs: 60 * 1000, max: 30 });
const msgLimiter = createRateLimiter({ name: 'social-msg', windowMs: 60 * 1000, max: 90 });
const reportLimiter = createRateLimiter({ name: 'social-report', windowMs: 10 * 60 * 1000, max: 20 });

function resolveOrgId(req: AuthRequest): number | null {
  const qOrg = Number.parseInt(String(req.query.orgId ?? req.body?.organizationId ?? ''), 10);
  if (isSuperAdminRole(req.appUser?.role) && Number.isFinite(qOrg) && qOrg > 0) {
    return qOrg;
  }
  return req.appUser?.organizationId ?? null;
}

function handleErr(res: Response, err: unknown, fallback = 'Social request failed') {
  console.error(fallback, err);
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input data.' });
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: msg });
}

async function ensureUserProfile(user: AuthRequest['appUser']) {
  if (!user) return null;
  const [existing] = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, user.id))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(userProfiles)
    .values({
      userId: user.id,
      organizationId: user.organizationId,
      displayName: user.fullName || user.email.split('@')[0] || 'Member',
      avatarUrl: user.avatarUrl || null,
      isMinor: isStudentRole(user.role),
      allowDirectMessages: true,
      showOnlineStatus: !isStudentRole(user.role),
      showReadReceipts: true,
      isPrivateProfile: isStudentRole(user.role),
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [retry] = await db.select().from(userProfiles).where(eq(userProfiles.userId, user.id)).limit(1);
  return retry ?? null;
}

async function ensureCommunitySetup(orgId: number, creatorUserId: number) {
  let [settings] = await db
    .select()
    .from(communitySettings)
    .where(eq(communitySettings.organizationId, orgId))
    .limit(1);

  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  const isSchool = isSchoolOrgType(org?.type);

  if (!settings) {
    [settings] = await db
      .insert(communitySettings)
      .values({
        organizationId: orgId,
        socialEnabled: true,
        allowStudentPosts: true,
        allowEmployeePosts: true,
        allowStudentDirectMessages: false, // minor protection default
        allowAdultToStudentDm: false, // strict safeguarding default
        allowVoiceNotes: true,
        requirePostApproval: false,
        maxAttachmentMb: 5,
        interOrgEnabled: false,
      })
      .onConflictDoNothing()
      .returning();
    if (!settings) {
      [settings] = await db
        .select()
        .from(communitySettings)
        .where(eq(communitySettings.organizationId, orgId))
        .limit(1);
    }
  }

  // Ensure default communities exist for this organisation
  const existingGroups = await db
    .select({ id: socialGroups.id })
    .from(socialGroups)
    .where(eq(socialGroups.organizationId, orgId))
    .limit(1);

  if (existingGroups.length === 0) {
    const starterGroups = isSchool
      ? [
          {
            name: 'School Noticeboard',
            groupType: 'school_management',
            description: 'Official school announcements, term dates, and campus notices.',
            iconColor: '#101828',
            isPrivate: false,
          },
          {
            name: 'Teachers & Staff Lounge',
            groupType: 'teachers',
            description: 'Private collaboration space for educators and school administrators.',
            iconColor: '#356DF3',
            isPrivate: true,
          },
          {
            name: 'Student Community',
            groupType: 'students',
            description: 'Moderated academic updates, achievements, and student activities.',
            iconColor: '#22C7E8',
            isPrivate: false,
          },
          {
            name: 'Sports & Athletics',
            groupType: 'sports',
            description: 'Fixtures, training schedules, and team updates.',
            iconColor: '#16A36A',
            isPrivate: false,
          },
          {
            name: 'Clubs & Societies',
            groupType: 'club',
            description: 'Debate, robotics, music, drama, and community service clubs.',
            iconColor: '#F5A623',
            isPrivate: false,
          },
        ]
      : [
          {
            name: 'Company Announcements',
            groupType: 'company_management',
            description: 'Official leadership notices, policy updates, and milestones.',
            iconColor: '#101828',
            isPrivate: false,
          },
          {
            name: 'Workplace Community',
            groupType: 'team',
            description: 'Celebrate team achievements, share updates, and connect with colleagues.',
            iconColor: '#356DF3',
            isPrivate: false,
          },
          {
            name: 'Projects & Operations',
            groupType: 'project',
            description: 'Cross-functional project updates and workplace coordination.',
            iconColor: '#16A36A',
            isPrivate: false,
          },
        ];

    for (const g of starterGroups) {
      const [createdGroup] = await db
        .insert(socialGroups)
        .values({
          organizationId: orgId,
          name: g.name,
          groupType: g.groupType,
          description: g.description,
          iconColor: g.iconColor,
          createdByUserId: creatorUserId,
          isPrivate: g.isPrivate,
          requiresApproval: false,
          isDefault: true,
        })
        .returning();

      await db
        .insert(groupMemberships)
        .values({
          organizationId: orgId,
          groupId: createdGroup.id,
          userId: creatorUserId,
          role: 'admin',
          status: 'active',
        })
        .onConflictDoNothing();

      const [conv] = await db
        .insert(conversations)
        .values({
          organizationId: orgId,
          type: g.groupType === 'school_management' || g.groupType === 'company_management' ? 'announcement' : 'group',
          title: createdGroup.name,
          groupId: createdGroup.id,
          createdByUserId: creatorUserId,
          isReadOnly: g.groupType === 'school_management' || g.groupType === 'company_management',
          isMonitored: isSchool,
        })
        .returning();

      await db
        .insert(conversationParticipants)
        .values({
          conversationId: conv.id,
          userId: creatorUserId,
          organizationId: orgId,
          role: 'owner',
        })
        .onConflictDoNothing();
    }

    // Seed one welcome announcement post so the feed is immediately clear & inviting
    await db.insert(socialPosts).values({
      organizationId: orgId,
      authorUserId: creatorUserId,
      postType: 'announcement',
      title: isSchool
        ? `Welcome to ${org?.name ?? 'Your School'} Community`
        : `Welcome to ${org?.name ?? 'Your Workplace'} Community`,
      content: isSchool
        ? 'Stay connected with official notices, academic updates, clubs, and moderated class groups. Individual attendance records remain strictly private and are never posted to the feed.'
        : 'Share approved workplace updates, collaborate in department groups, celebrate team achievements, and stay informed on events. Personal attendance records remain strictly private.',
      isPinned: true,
      isApproved: true,
    });
  }

  return settings!;
}

async function getBlockedUserIds(userId: number, orgId: number): Promise<Set<number>> {
  const rows = await db
    .select({
      blockerUserId: userBlocks.blockerUserId,
      blockedUserId: userBlocks.blockedUserId,
    })
    .from(userBlocks)
    .where(
      and(
        eq(userBlocks.organizationId, orgId),
        or(eq(userBlocks.blockerUserId, userId), eq(userBlocks.blockedUserId, userId)),
      ),
    );
  const blocked = new Set<number>();
  for (const r of rows) {
    if (r.blockerUserId === userId) blocked.add(r.blockedUserId);
    if (r.blockedUserId === userId) blocked.add(r.blockerUserId);
  }
  return blocked;
}

// ---------------------------------------------------------------------
// 1. BOOTSTRAP, PROFILE & DIRECTORY
// ---------------------------------------------------------------------

router.get('/api/social/bootstrap', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const profile = await ensureUserProfile(req.appUser);
    if (!orgId) {
      res.json({
        profile,
        settings: null,
        isSchool: false,
        unreadMessages: 0,
        unreadNotifications: 0,
        openReportsCount: 0,
        onlineUserIds: [],
      });
      return;
    }

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const settings = await ensureCommunitySetup(orgId, req.appUser!.id);

    // Count unread messages across user's conversations in this org
    const participantRows = await db
      .select({
        conversationId: conversationParticipants.conversationId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
      })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.userId, req.appUser!.id),
          eq(conversationParticipants.organizationId, orgId),
        ),
      );

    let unreadMessages = 0;
    for (const p of participantRows) {
      const [c] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, p.conversationId),
            eq(messages.isDeleted, false),
            ne(messages.senderUserId, req.appUser!.id),
            p.lastReadMessageId ? sql`${messages.id} > ${p.lastReadMessageId}` : sql`true`,
          ),
        );
      unreadMessages += c?.count ?? 0;
    }

    const [unreadNotifRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, orgId),
          eq(notifications.isRead, false),
          or(sql`${notifications.targetUserId} is null`, eq(notifications.targetUserId, req.appUser!.id)),
        ),
      );

    let openReportsCount = 0;
    if (isModeratorRole(req.appUser!.role)) {
      const [rep] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(contentReports)
        .where(
          and(
            eq(contentReports.organizationId, orgId),
            inArray(contentReports.status, ['open', 'reviewing', 'escalated']),
          ),
        );
      openReportsCount = rep?.count ?? 0;
    }

    res.json({
      profile,
      settings,
      isSchool: isSchoolOrgType(org?.type),
      unreadMessages,
      unreadNotifications: unreadNotifRow?.count ?? 0,
      openReportsCount,
      onlineUserIds: getOnlineUserIds(orgId),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to initialize SAMS Social');
  }
});

router.get('/api/social/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await ensureUserProfile(req.appUser);
    const dept = req.appUser?.assignedDepartmentId
      ? (await db.select({ name: departments.name }).from(departments).where(eq(departments.id, req.appUser.assignedDepartmentId)).limit(1))[0]
      : null;
    res.json({
      profile,
      departmentName: dept?.name ?? null,
      memberSince: req.appUser!.createdAt.toISOString(),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load profile');
  }
});

const profilePatchSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  avatarUrl: z.string().max(700000).optional().nullable(),
  coverColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  bio: z.string().trim().max(300).optional().nullable(),
  interests: z.string().trim().max(240).optional().nullable(),
  allowDirectMessages: z.boolean().optional(),
  showOnlineStatus: z.boolean().optional(),
  showReadReceipts: z.boolean().optional(),
  isPrivateProfile: z.boolean().optional(),
  notifyMessages: z.boolean().optional(),
  notifySocial: z.boolean().optional(),
  notifyAnnouncements: z.boolean().optional(),
  notifyEvents: z.boolean().optional(),
});

router.patch('/api/social/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = profilePatchSchema.parse(req.body);
    if (data.avatarUrl && !isSafeMediaOrAttachmentUrl(data.avatarUrl)) {
      res.status(400).json({ error: 'Profile photo must be a valid image upload or HTTPS link.' });
      return;
    }

    const current = await ensureUserProfile(req.appUser);
    const isMinorStudent = Boolean(current?.isMinor || isStudentRole(req.appUser!.role));

    const [updated] = await db
      .update(userProfiles)
      .set({
        ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl || null } : {}),
        ...(data.coverColor !== undefined ? { coverColor: data.coverColor } : {}),
        ...(data.bio !== undefined ? { bio: data.bio || null } : {}),
        ...(data.interests !== undefined ? { interests: data.interests || null } : {}),
        ...(data.allowDirectMessages !== undefined ? { allowDirectMessages: data.allowDirectMessages } : {}),
        ...(data.showOnlineStatus !== undefined ? { showOnlineStatus: data.showOnlineStatus } : {}),
        ...(data.showReadReceipts !== undefined ? { showReadReceipts: data.showReadReceipts } : {}),
        // Minor/student profiles are always private for safeguarding
        isPrivateProfile: isMinorStudent ? true : (data.isPrivateProfile ?? current?.isPrivateProfile ?? false),
        ...(data.notifyMessages !== undefined ? { notifyMessages: data.notifyMessages } : {}),
        ...(data.notifySocial !== undefined ? { notifySocial: data.notifySocial } : {}),
        ...(data.notifyAnnouncements !== undefined ? { notifyAnnouncements: data.notifyAnnouncements } : {}),
        ...(data.notifyEvents !== undefined ? { notifyEvents: data.notifyEvents } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userProfiles.userId, req.appUser!.id))
      .returning();

    if (data.displayName || data.avatarUrl !== undefined) {
      await db
        .update(users)
        .set({
          ...(data.displayName ? { fullName: data.displayName } : {}),
          ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl || null } : {}),
        })
        .where(eq(users.id, req.appUser!.id));
    }

    res.json({ profile: updated });
  } catch (err) {
    handleErr(res, err, 'Failed to update social profile');
  }
});

// Authorised members inside the same organisation (never exposes private phone/email for minors!)
router.get('/api/social/members', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ members: [] });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const blocked = await getBlockedUserIds(req.appUser!.id, orgId);
    const onlineSet = new Set(getOnlineUserIds(orgId));

    const rows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        avatarUrl: users.avatarUrl,
        role: users.role,
        departmentId: users.assignedDepartmentId,
        departmentName: departments.name,
        profileDisplayName: userProfiles.displayName,
        profileAvatarUrl: userProfiles.avatarUrl,
        bio: userProfiles.bio,
        interests: userProfiles.interests,
        isMinor: userProfiles.isMinor,
        showOnlineStatus: userProfiles.showOnlineStatus,
        allowDirectMessages: userProfiles.allowDirectMessages,
        isPrivateProfile: userProfiles.isPrivateProfile,
        createdAt: users.createdAt,
      })
      .from(users)
      .leftJoin(departments, eq(users.assignedDepartmentId, departments.id))
      .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
      .where(and(eq(users.organizationId, orgId), eq(users.status, 'active')))
      .orderBy(asc(users.fullName));

    const viewerIsAdmin = isOrgAdminRole(req.appUser!.role);

    const members = rows
      .filter((r) => !blocked.has(r.id))
      .filter((r) => {
        if (!q) return true;
        const name = (r.profileDisplayName || r.fullName || '').toLowerCase();
        const dept = (r.departmentName || '').toLowerCase();
        return name.includes(q) || dept.includes(q) || r.role.toLowerCase().includes(q);
      })
      .map((r) => {
        const hideContact = Boolean(r.isMinor || isStudentRole(r.role)) && !viewerIsAdmin;
        return {
          id: r.id,
          displayName: r.profileDisplayName || r.fullName || (hideContact ? 'Student' : r.email.split('@')[0]),
          avatarUrl: r.profileAvatarUrl || r.avatarUrl,
          role: r.role,
          departmentId: r.departmentId,
          departmentName: r.departmentName,
          bio: r.bio,
          interests: r.interests,
          isMinor: Boolean(r.isMinor || isStudentRole(r.role)),
          allowDirectMessages: r.allowDirectMessages ?? true,
          isOnline: (r.showOnlineStatus ?? true) && onlineSet.has(r.id),
          isSelf: r.id === req.appUser!.id,
          memberSince: r.createdAt.toISOString(),
          // Only expose email to org admins for non-student staff management; NEVER expose student phone/address
          email: viewerIsAdmin && !isStudentRole(r.role) ? r.email : undefined,
        };
      });

    res.json({ members });
  } catch (err) {
    handleErr(res, err, 'Failed to list members');
  }
});

// ---------------------------------------------------------------------
// 2. SOCIAL HOME FEED, POSTS, REACTIONS, COMMENTS, POLLS, SAVES
// ---------------------------------------------------------------------

router.get('/api/social/feed', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ posts: [] });
      return;
    }

    await ensureCommunitySetup(orgId, req.appUser!.id);

    const postType = typeof req.query.type === 'string' ? req.query.type : 'all';
    const groupId = Number.parseInt(String(req.query.groupId ?? ''), 10);
    const savedOnly = req.query.saved === 'true';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const blocked = await getBlockedUserIds(req.appUser!.id, orgId);
    const viewerIsMod = isModeratorRole(req.appUser!.role);

    const rows = await db
      .select({
        post: socialPosts,
        authorName: users.fullName,
        authorEmail: users.email,
        authorAvatar: users.avatarUrl,
        authorRole: users.role,
        profileDisplayName: userProfiles.displayName,
        profileAvatar: userProfiles.avatarUrl,
        groupName: socialGroups.name,
        groupColor: socialGroups.iconColor,
        groupIsPrivate: socialGroups.isPrivate,
      })
      .from(socialPosts)
      .innerJoin(users, eq(socialPosts.authorUserId, users.id))
      .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
      .leftJoin(socialGroups, eq(socialPosts.groupId, socialGroups.id))
      .where(and(eq(socialPosts.organizationId, orgId), eq(socialPosts.isRemoved, false)))
      .orderBy(desc(socialPosts.isPinned), desc(socialPosts.createdAt))
      .limit(80);

    // Determine which private groups current user belongs to
    const myMemberships = await db
      .select({ groupId: groupMemberships.groupId })
      .from(groupMemberships)
      .where(
        and(
          eq(groupMemberships.organizationId, orgId),
          eq(groupMemberships.userId, req.appUser!.id),
          eq(groupMemberships.status, 'active'),
        ),
      );
    const myGroupIds = new Set(myMemberships.map((m) => m.groupId));

    const visibleRows = rows.filter((r) => {
      if (blocked.has(r.post.authorUserId)) return false;
      if (!r.post.isApproved && !viewerIsMod && r.post.authorUserId !== req.appUser!.id) return false;
      if (r.groupIsPrivate && r.post.groupId && !viewerIsMod && !myGroupIds.has(r.post.groupId)) return false;
      if (postType !== 'all' && r.post.postType !== postType) return false;
      if (Number.isFinite(groupId) && groupId > 0 && r.post.groupId !== groupId) return false;
      if (search) {
        const hay = `${r.post.title ?? ''} ${r.post.content} ${r.profileDisplayName || r.authorName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const postIds = visibleRows.map((r) => r.post.id);
    const myReactionsMap = new Map<number, string>();
    const savedSet = new Set<number>();
    const reactionSummaryMap = new Map<number, Record<string, number>>();
    const pollCountsMap = new Map<number, number[]>();
    const myVoteMap = new Map<number, number>();

    if (postIds.length > 0) {
      const reactions = await db
        .select()
        .from(postReactions)
        .where(inArray(postReactions.postId, postIds));
      for (const rx of reactions) {
        if (rx.userId === req.appUser!.id) myReactionsMap.set(rx.postId, rx.emoji);
        const bucket = reactionSummaryMap.get(rx.postId) ?? {};
        bucket[rx.emoji] = (bucket[rx.emoji] ?? 0) + 1;
        reactionSummaryMap.set(rx.postId, bucket);
      }

      const saves = await db
        .select({ postId: savedPosts.postId })
        .from(savedPosts)
        .where(and(eq(savedPosts.userId, req.appUser!.id), inArray(savedPosts.postId, postIds)));
      for (const s of saves) savedSet.add(s.postId);

      const votes = await db
        .select()
        .from(pollVotes)
        .where(inArray(pollVotes.postId, postIds));
      for (const v of votes) {
        if (v.userId === req.appUser!.id) myVoteMap.set(v.postId, v.optionIndex);
        const arr = pollCountsMap.get(v.postId) ?? [];
        arr[v.optionIndex] = (arr[v.optionIndex] ?? 0) + 1;
        pollCountsMap.set(v.postId, arr);
      }
    }

    const posts = visibleRows
      .filter((r) => !savedOnly || savedSet.has(r.post.id))
      .map((r) => {
        const pollOptions = parsePollOptions(r.post.pollOptionsJson);
        const rawCounts = pollCountsMap.get(r.post.id) ?? [];
        const pollResults = pollOptions.map((label, idx) => ({
          label,
          votes: rawCounts[idx] ?? 0,
        }));
        return {
          id: r.post.id,
          organizationId: r.post.organizationId,
          authorUserId: r.post.authorUserId,
          authorName: r.profileDisplayName || r.authorName || r.authorEmail.split('@')[0],
          authorAvatar: r.profileAvatar || r.authorAvatar,
          authorRole: r.authorRole,
          groupId: r.post.groupId,
          groupName: r.groupName,
          groupColor: r.groupColor,
          postType: r.post.postType,
          title: r.post.title,
          content: r.post.content,
          mediaUrl: r.post.mediaUrl,
          mediaType: r.post.mediaType,
          pollOptions: pollResults,
          myVoteIndex: myVoteMap.has(r.post.id) ? myVoteMap.get(r.post.id)! : null,
          isPinned: r.post.isPinned,
          isApproved: r.post.isApproved,
          eventDate: r.post.eventDate,
          eventLocation: r.post.eventLocation,
          likesCount: r.post.likesCount,
          commentsCount: r.post.commentsCount,
          sharesCount: r.post.sharesCount,
          myReaction: myReactionsMap.get(r.post.id) ?? null,
          reactionBreakdown: reactionSummaryMap.get(r.post.id) ?? {},
          isSaved: savedSet.has(r.post.id),
          canDelete: viewerIsMod || r.post.authorUserId === req.appUser!.id,
          canPin: viewerIsMod,
          createdAt: r.post.createdAt.toISOString(),
        };
      });

    res.json({ posts });
  } catch (err) {
    handleErr(res, err, 'Failed to load social feed');
  }
});

const createPostSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  groupId: z.number().int().positive().optional().nullable(),
  postType: z
    .enum(['post', 'announcement', 'news', 'event', 'educational', 'staff_notice', 'activity', 'poll'])
    .default('post'),
  title: z.string().trim().max(140).optional().nullable(),
  content: z.string().trim().min(1).max(3000),
  mediaUrl: z.string().max(1500000).optional().nullable(),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  pollOptions: z.array(z.string().trim().min(1).max(80)).max(6).optional(),
  eventDate: z.string().max(20).optional().nullable(),
  eventLocation: z.string().max(160).optional().nullable(),
  isPinned: z.boolean().optional(),
});

router.post('/api/social/posts', requireAuth, postLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation selected.' });
      return;
    }
    const data = createPostSchema.parse(req.body);
    if (data.mediaUrl && !isSafeMediaOrAttachmentUrl(data.mediaUrl)) {
      res.status(400).json({ error: 'Invalid media attachment URL or file type.' });
      return;
    }

    const settings = await ensureCommunitySetup(orgId, req.appUser!.id);
    if (!settings.socialEnabled && !isOrgAdminRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Social posting is currently paused by your administrator.' });
      return;
    }

    const role = req.appUser!.role;
    const isMod = isModeratorRole(role);

    if (isStudentRole(role) && !settings.allowStudentPosts) {
      res.status(403).json({ error: 'Student posts are disabled by your school administrator.' });
      return;
    }
    if (role === 'employee' && !settings.allowEmployeePosts) {
      res.status(403).json({ error: 'Employee posts are disabled by your administrator.' });
      return;
    }
    if (
      (data.postType === 'announcement' || data.postType === 'staff_notice') &&
      !isMod
    ) {
      res.status(403).json({ error: 'Only teachers, supervisors, or administrators can post official announcements.' });
      return;
    }

    if (data.groupId) {
      const [grp] = await db
        .select()
        .from(socialGroups)
        .where(and(eq(socialGroups.id, data.groupId), eq(socialGroups.organizationId, orgId)))
        .limit(1);
      if (!grp) {
        res.status(404).json({ error: 'Group not found in this organisation.' });
        return;
      }
    }

    const isApproved = isMod || !settings.requirePostApproval;
    const pollOptionsJson =
      data.postType === 'poll' && data.pollOptions && data.pollOptions.length >= 2
        ? JSON.stringify(data.pollOptions)
        : null;

    const [created] = await db
      .insert(socialPosts)
      .values({
        organizationId: orgId,
        authorUserId: req.appUser!.id,
        groupId: data.groupId ?? null,
        postType: data.postType,
        title: data.title || null,
        content: data.content,
        mediaUrl: data.mediaUrl || null,
        mediaType: data.mediaUrl ? (data.mediaType === 'video' ? 'video' : 'image') : 'none',
        pollOptionsJson,
        isPinned: isMod ? Boolean(data.isPinned) : false,
        isApproved,
        eventDate: data.eventDate || null,
        eventLocation: data.eventLocation || null,
      })
      .returning();

    if (isApproved && (data.postType === 'announcement' || data.postType === 'event' || data.postType === 'staff_notice')) {
      await db.insert(notifications).values({
        organizationId: orgId,
        category: data.postType === 'event' ? 'event' : 'announcement',
        linkView: 'social_feed',
        linkId: String(created.id),
        recipientLabel: 'Community',
        title: created.title || `New ${data.postType.replace('_', ' ')}`,
        message: `${req.appUser!.fullName || req.appUser!.email}: ${created.content.slice(0, 140)}`,
      });
    }

    emitToOrg(orgId, 'feed:updated', { postId: created.id, action: 'created' });
    res.status(201).json({ post: { ...created, createdAt: created.createdAt.toISOString() }, awaitingApproval: !isApproved });
  } catch (err) {
    handleErr(res, err, 'Failed to publish post');
  }
});

router.delete('/api/social/posts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }

    const [post] = await db
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId)))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    if (post.authorUserId !== req.appUser!.id && !isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'You do not have permission to delete this post.' });
      return;
    }

    await db.update(socialPosts).set({ isRemoved: true }).where(eq(socialPosts.id, id));
    if (post.authorUserId !== req.appUser!.id) {
      await db.insert(moderationActions).values({
        organizationId: orgId,
        moderatorUserId: req.appUser!.id,
        actionType: 'remove_post',
        targetType: 'post',
        targetId: String(id),
        reason: 'Removed by moderator',
      });
    }
    emitToOrg(orgId, 'feed:updated', { postId: id, action: 'removed' });
    res.json({ deleted: true });
  } catch (err) {
    handleErr(res, err, 'Failed to remove post');
  }
});

router.post('/api/social/posts/:id/pin', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Only moderators can pin posts.' });
      return;
    }
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const [updated] = await db
      .update(socialPosts)
      .set({ isPinned: !existing.isPinned })
      .where(eq(socialPosts.id, id))
      .returning();
    emitToOrg(orgId, 'feed:updated', { postId: id, action: 'pinned' });
    res.json({ isPinned: updated.isPinned });
  } catch (err) {
    handleErr(res, err, 'Failed to pin post');
  }
});

router.post('/api/social/posts/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    const { emoji } = z.object({ emoji: z.string().trim().min(1).max(8).default('❤️') }).parse(req.body ?? {});
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }

    const [post] = await db
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId), eq(socialPosts.isRemoved, false)))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(postReactions)
      .where(and(eq(postReactions.postId, id), eq(postReactions.userId, req.appUser!.id)))
      .limit(1);

    let myReaction: string | null = emoji;
    if (existing && existing.emoji === emoji) {
      await db.delete(postReactions).where(eq(postReactions.id, existing.id));
      myReaction = null;
    } else if (existing) {
      await db.update(postReactions).set({ emoji }).where(eq(postReactions.id, existing.id));
    } else {
      await db.insert(postReactions).values({ postId: id, userId: req.appUser!.id, emoji });
      if (post.authorUserId !== req.appUser!.id) {
        await db.insert(notifications).values({
          organizationId: orgId,
          targetUserId: post.authorUserId,
          category: 'social',
          linkView: 'social_feed',
          linkId: String(id),
          title: 'New reaction on your post',
          message: `${req.appUser!.fullName || req.appUser!.email} reacted ${emoji} to your post.`,
        });
        emitToUser(post.authorUserId, 'notification:new', { title: 'New reaction' });
      }
    }

    const [cnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(postReactions)
      .where(eq(postReactions.postId, id));
    const likesCount = cnt?.count ?? 0;
    await db.update(socialPosts).set({ likesCount }).where(eq(socialPosts.id, id));
    emitToOrg(orgId, 'feed:updated', { postId: id, action: 'reacted' });
    res.json({ myReaction, likesCount });
  } catch (err) {
    handleErr(res, err, 'Failed to react to post');
  }
});

router.post('/api/social/posts/:id/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(savedPosts)
      .where(and(eq(savedPosts.postId, id), eq(savedPosts.userId, req.appUser!.id)))
      .limit(1);
    if (existing) {
      await db.delete(savedPosts).where(eq(savedPosts.id, existing.id));
      res.json({ isSaved: false });
      return;
    }
    await db.insert(savedPosts).values({ postId: id, userId: req.appUser!.id });
    res.json({ isSaved: true });
  } catch (err) {
    handleErr(res, err, 'Failed to save post');
  }
});

router.post('/api/social/posts/:id/share', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }
    const [updated] = await db
      .update(socialPosts)
      .set({ sharesCount: sql`${socialPosts.sharesCount} + 1` })
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    res.json({ sharesCount: updated.sharesCount });
  } catch (err) {
    handleErr(res, err, 'Failed to share post');
  }
});

router.post('/api/social/posts/:id/vote', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    const { optionIndex } = z.object({ optionIndex: z.number().int().min(0).max(5) }).parse(req.body);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid poll ID.' });
      return;
    }
    const [post] = await db
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId), eq(socialPosts.postType, 'poll')))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: 'Poll not found.' });
      return;
    }
    const options = parsePollOptions(post.pollOptionsJson);
    if (optionIndex >= options.length) {
      res.status(400).json({ error: 'Invalid poll choice.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(pollVotes)
      .where(and(eq(pollVotes.postId, id), eq(pollVotes.userId, req.appUser!.id)))
      .limit(1);
    if (existing) {
      await db.update(pollVotes).set({ optionIndex }).where(eq(pollVotes.id, existing.id));
    } else {
      await db.insert(pollVotes).values({ postId: id, userId: req.appUser!.id, optionIndex });
    }

    const allVotes = await db.select().from(pollVotes).where(eq(pollVotes.postId, id));
    const counts = options.map(() => 0);
    for (const v of allVotes) {
      if (v.optionIndex < counts.length) counts[v.optionIndex]++;
    }
    emitToOrg(orgId, 'feed:updated', { postId: id, action: 'voted' });
    res.json({
      myVoteIndex: optionIndex,
      pollOptions: options.map((label, idx) => ({ label, votes: counts[idx] })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to vote in poll');
  }
});

router.get('/api/social/posts/:id/comments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }
    const blocked = await getBlockedUserIds(req.appUser!.id, orgId);
    const viewerIsMod = isModeratorRole(req.appUser!.role);

    const rows = await db
      .select({
        comment: postComments,
        authorName: users.fullName,
        authorEmail: users.email,
        authorAvatar: users.avatarUrl,
        authorRole: users.role,
        profileDisplayName: userProfiles.displayName,
        profileAvatar: userProfiles.avatarUrl,
      })
      .from(postComments)
      .innerJoin(users, eq(postComments.authorUserId, users.id))
      .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
      .where(
        and(
          eq(postComments.postId, id),
          eq(postComments.organizationId, orgId),
          eq(postComments.isRemoved, false),
        ),
      )
      .orderBy(asc(postComments.createdAt));

    res.json({
      comments: rows
        .filter((r) => !blocked.has(r.comment.authorUserId))
        .map((r) => ({
          id: r.comment.id,
          postId: r.comment.postId,
          authorUserId: r.comment.authorUserId,
          authorName: r.profileDisplayName || r.authorName || r.authorEmail.split('@')[0],
          authorAvatar: r.profileAvatar || r.authorAvatar,
          authorRole: r.authorRole,
          content: r.comment.content,
          canDelete: viewerIsMod || r.comment.authorUserId === req.appUser!.id,
          createdAt: r.comment.createdAt.toISOString(),
        })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load comments');
  }
});

router.post('/api/social/posts/:id/comments', requireAuth, postLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    const { content } = z.object({ content: z.string().trim().min(1).max(1200) }).parse(req.body);
    if (!Number.isFinite(id) || !orgId) {
      res.status(400).json({ error: 'Invalid post ID.' });
      return;
    }

    const [post] = await db
      .select()
      .from(socialPosts)
      .where(and(eq(socialPosts.id, id), eq(socialPosts.organizationId, orgId), eq(socialPosts.isRemoved, false)))
      .limit(1);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const [created] = await db
      .insert(postComments)
      .values({
        postId: id,
        organizationId: orgId,
        authorUserId: req.appUser!.id,
        content,
      })
      .returning();

    const [cnt] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(postComments)
      .where(and(eq(postComments.postId, id), eq(postComments.isRemoved, false)));
    const commentsCount = cnt?.count ?? 0;
    await db.update(socialPosts).set({ commentsCount }).where(eq(socialPosts.id, id));

    if (post.authorUserId !== req.appUser!.id) {
      await db.insert(notifications).values({
        organizationId: orgId,
        targetUserId: post.authorUserId,
        category: 'social',
        linkView: 'social_feed',
        linkId: String(id),
        title: 'New comment on your post',
        message: `${req.appUser!.fullName || req.appUser!.email}: ${content.slice(0, 120)}`,
      });
      emitToUser(post.authorUserId, 'notification:new', { title: 'New comment' });
    }

    emitToOrg(orgId, 'feed:comment', { postId: id, commentsCount });
    res.status(201).json({ comment: { ...created, createdAt: created.createdAt.toISOString() }, commentsCount });
  } catch (err) {
    handleErr(res, err, 'Failed to post comment');
  }
});

// ---------------------------------------------------------------------
// 3. COMMUNITIES & GROUP MANAGEMENT
// ---------------------------------------------------------------------

router.get('/api/social/groups', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ groups: [] });
      return;
    }
    await ensureCommunitySetup(orgId, req.appUser!.id);

    const rows = await db
      .select()
      .from(socialGroups)
      .where(eq(socialGroups.organizationId, orgId))
      .orderBy(desc(socialGroups.isDefault), asc(socialGroups.name));

    const memberships = await db
      .select()
      .from(groupMemberships)
      .where(eq(groupMemberships.organizationId, orgId));

    const memberCountMap = new Map<number, number>();
    const myStatusMap = new Map<number, { role: string; status: string }>();
    for (const m of memberships) {
      if (m.status === 'active') {
        memberCountMap.set(m.groupId, (memberCountMap.get(m.groupId) ?? 0) + 1);
      }
      if (m.userId === req.appUser!.id) {
        myStatusMap.set(m.groupId, { role: m.role, status: m.status });
      }
    }

    const convs = await db
      .select({ id: conversations.id, groupId: conversations.groupId })
      .from(conversations)
      .where(and(eq(conversations.organizationId, orgId), sql`${conversations.groupId} is not null`));
    const convByGroup = new Map<number, number>();
    for (const c of convs) {
      if (c.groupId) convByGroup.set(c.groupId, c.id);
    }

    res.json({
      groups: rows.map((g) => ({
        ...g,
        memberCount: memberCountMap.get(g.id) ?? 0,
        myRole: myStatusMap.get(g.id)?.role ?? null,
        myStatus: myStatusMap.get(g.id)?.status ?? null,
        conversationId: convByGroup.get(g.id) ?? null,
        createdAt: g.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to list communities');
  }
});

const createGroupSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  name: z.string().trim().min(2).max(100),
  groupType: z
    .enum([
      'class',
      'department',
      'teachers',
      'students',
      'sports',
      'club',
      'project',
      'school_management',
      'company_management',
      'team',
    ])
    .default('team'),
  description: z.string().trim().max(300).optional().nullable(),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#356DF3'),
  isPrivate: z.boolean().default(false),
  requiresApproval: z.boolean().default(false),
  departmentId: z.number().int().positive().optional().nullable(),
  memberUserIds: z.array(z.number().int().positive()).max(100).optional(),
});

router.post('/api/social/groups', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Only teachers, supervisors, or administrators can create groups.' });
      return;
    }
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }
    const data = createGroupSchema.parse(req.body);
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);

    const [grp] = await db
      .insert(socialGroups)
      .values({
        organizationId: orgId,
        departmentId: data.departmentId ?? null,
        name: data.name,
        groupType: data.groupType,
        description: data.description || null,
        iconColor: data.iconColor,
        createdByUserId: req.appUser!.id,
        isPrivate: data.isPrivate,
        requiresApproval: data.requiresApproval,
        isDefault: false,
      })
      .returning();

    await db.insert(groupMemberships).values({
      organizationId: orgId,
      groupId: grp.id,
      userId: req.appUser!.id,
      role: 'admin',
      status: 'active',
    });

    const [conv] = await db
      .insert(conversations)
      .values({
        organizationId: orgId,
        type: data.groupType === 'class' ? 'class' : data.groupType === 'department' ? 'department' : 'group',
        title: grp.name,
        groupId: grp.id,
        createdByUserId: req.appUser!.id,
        isMonitored: isSchoolOrgType(org?.type),
      })
      .returning();

    await db.insert(conversationParticipants).values({
      conversationId: conv.id,
      userId: req.appUser!.id,
      organizationId: orgId,
      role: 'owner',
    });

    // Only add members who belong to the SAME organisation
    if (data.memberUserIds && data.memberUserIds.length > 0) {
      const validUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.organizationId, orgId), inArray(users.id, data.memberUserIds)));
      for (const u of validUsers) {
        if (u.id === req.appUser!.id) continue;
        await db
          .insert(groupMemberships)
          .values({
            organizationId: orgId,
            groupId: grp.id,
            userId: u.id,
            role: 'member',
            status: 'active',
          })
          .onConflictDoNothing();
        await db
          .insert(conversationParticipants)
          .values({
            conversationId: conv.id,
            userId: u.id,
            organizationId: orgId,
            role: 'member',
          })
          .onConflictDoNothing();
      }
    }

    emitToOrg(orgId, 'groups:updated', { groupId: grp.id });
    res.status(201).json({ group: { ...grp, conversationId: conv.id, createdAt: grp.createdAt.toISOString() } });
  } catch (err) {
    handleErr(res, err, 'Failed to create group');
  }
});

router.post('/api/social/groups/:id/join', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const groupId = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    if (!Number.isFinite(groupId) || !orgId) {
      res.status(400).json({ error: 'Invalid group ID.' });
      return;
    }

    const [grp] = await db
      .select()
      .from(socialGroups)
      .where(and(eq(socialGroups.id, groupId), eq(socialGroups.organizationId, orgId)))
      .limit(1);
    if (!grp) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }

    const isMod = isModeratorRole(req.appUser!.role);
    const nextStatus = grp.requiresApproval && !isMod ? 'pending' : 'active';

    const [existing] = await db
      .select()
      .from(groupMemberships)
      .where(and(eq(groupMemberships.groupId, groupId), eq(groupMemberships.userId, req.appUser!.id)))
      .limit(1);

    if (existing) {
      if (existing.status === 'active') {
        res.json({ status: 'active' });
        return;
      }
      await db.update(groupMemberships).set({ status: nextStatus }).where(eq(groupMemberships.id, existing.id));
    } else {
      await db.insert(groupMemberships).values({
        organizationId: orgId,
        groupId,
        userId: req.appUser!.id,
        role: 'member',
        status: nextStatus,
      });
    }

    if (nextStatus === 'active') {
      const [conv] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.groupId, groupId), eq(conversations.organizationId, orgId)))
        .limit(1);
      if (conv) {
        await db
          .insert(conversationParticipants)
          .values({
            conversationId: conv.id,
            userId: req.appUser!.id,
            organizationId: orgId,
            role: 'member',
          })
          .onConflictDoNothing();
      }
    }

    res.json({ status: nextStatus });
  } catch (err) {
    handleErr(res, err, 'Failed to join group');
  }
});

// ---------------------------------------------------------------------
// 4. PRIVATE & GROUP CHAT / MESSAGING
// ---------------------------------------------------------------------

router.get('/api/social/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ conversations: [] });
      return;
    }
    await ensureCommunitySetup(orgId, req.appUser!.id);

    const myParts = await db
      .select()
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.userId, req.appUser!.id),
          eq(conversationParticipants.organizationId, orgId),
        ),
      );

    if (myParts.length === 0) {
      res.json({ conversations: [] });
      return;
    }

    const convIds = myParts.map((p) => p.conversationId);
    const partMap = new Map(myParts.map((p) => [p.conversationId, p]));

    const convRows = await db
      .select()
      .from(conversations)
      .where(and(inArray(conversations.id, convIds), eq(conversations.organizationId, orgId)))
      .orderBy(desc(conversations.lastMessageAt), desc(conversations.createdAt));

    const allParts = await db
      .select({
        conversationId: conversationParticipants.conversationId,
        userId: conversationParticipants.userId,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        role: users.role,
        displayName: userProfiles.displayName,
        profileAvatar: userProfiles.avatarUrl,
        showOnlineStatus: userProfiles.showOnlineStatus,
      })
      .from(conversationParticipants)
      .innerJoin(users, eq(conversationParticipants.userId, users.id))
      .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
      .where(inArray(conversationParticipants.conversationId, convIds));

    const onlineSet = new Set(getOnlineUserIds(orgId));
    const membersByConv = new Map<number, typeof allParts>();
    for (const p of allParts) {
      const list = membersByConv.get(p.conversationId) ?? [];
      list.push(p);
      membersByConv.set(p.conversationId, list);
    }

    const result = [];
    for (const c of convRows) {
      const myPart = partMap.get(c.id);
      const participants = membersByConv.get(c.id) ?? [];
      const other = c.type === 'direct' ? participants.find((p) => p.userId !== req.appUser!.id) : null;

      const [unreadRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, c.id),
            eq(messages.isDeleted, false),
            ne(messages.senderUserId, req.appUser!.id),
            myPart?.lastReadMessageId ? sql`${messages.id} > ${myPart.lastReadMessageId}` : sql`true`,
          ),
        );

      result.push({
        id: c.id,
        type: c.type,
        title: c.type === 'direct' ? (other?.displayName || other?.fullName || 'Direct Message') : (c.title || 'Group Chat'),
        avatarUrl: c.type === 'direct' ? (other?.profileAvatar || other?.avatarUrl || null) : null,
        otherUserId: other?.userId ?? null,
        otherUserRole: other?.role ?? null,
        isOnline: other ? (other.showOnlineStatus ?? true) && onlineSet.has(other.userId) : false,
        groupId: c.groupId,
        isReadOnly: c.isReadOnly,
        isMonitored: c.isMonitored,
        isMuted: myPart?.isMuted ?? false,
        participantCount: participants.length,
        unreadCount: unreadRow?.count ?? 0,
        lastMessagePreview: c.lastMessagePreview,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? c.createdAt.toISOString(),
      });
    }

    res.json({ conversations: result });
  } catch (err) {
    handleErr(res, err, 'Failed to load conversations');
  }
});

router.post('/api/social/conversations/direct', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const { recipientUserId } = z.object({ recipientUserId: z.number().int().positive() }).parse(req.body);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }
    if (recipientUserId === req.appUser!.id) {
      res.status(400).json({ error: 'You cannot start a direct message with yourself.' });
      return;
    }

    const [recipient] = await db.select().from(users).where(eq(users.id, recipientUserId)).limit(1);
    if (!recipient || recipient.status !== 'active') {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const settings = await ensureCommunitySetup(orgId, req.appUser!.id);
    const senderProfile = await ensureUserProfile(req.appUser);
    const [recipientProfile] = await db
      .select()
      .from(userProfiles)
      .where(eq(userProfiles.userId, recipient.id))
      .limit(1);

    const blocked = await getBlockedUserIds(req.appUser!.id, orgId);
    const decision = evaluateDirectMessagePolicy({
      senderRole: req.appUser!.role,
      senderIsMinor: Boolean(senderProfile?.isMinor || isStudentRole(req.appUser!.role)),
      recipientRole: recipient.role,
      recipientIsMinor: Boolean(recipientProfile?.isMinor || isStudentRole(recipient.role)),
      sameOrganization: recipient.organizationId === orgId,
      isBlocked: blocked.has(recipient.id),
      recipientAllowsDm: recipientProfile?.allowDirectMessages ?? true,
      orgAllowsStudentDm: settings.allowStudentDirectMessages,
      orgAllowsAdultToStudentDm: settings.allowAdultToStudentDm,
      orgInterOrgEnabled: settings.interOrgEnabled,
    });

    if (!decision.allowed) {
      res.status(403).json({ error: decision.reason });
      return;
    }

    // Reuse existing 1:1 conversation if present
    const myDirect = await db
      .select({ conversationId: conversationParticipants.conversationId })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversationParticipants.conversationId, conversations.id))
      .where(
        and(
          eq(conversationParticipants.userId, req.appUser!.id),
          eq(conversations.organizationId, orgId),
          eq(conversations.type, 'direct'),
        ),
      );
    for (const row of myDirect) {
      const [otherMatch] = await db
        .select({ id: conversationParticipants.id })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, row.conversationId),
            eq(conversationParticipants.userId, recipient.id),
          ),
        )
        .limit(1);
      if (otherMatch) {
        res.json({ conversationId: row.conversationId, reused: true });
        return;
      }
    }

    const [created] = await db
      .insert(conversations)
      .values({
        organizationId: orgId,
        type: 'direct',
        title: null,
        createdByUserId: req.appUser!.id,
      })
      .returning();

    await db.insert(conversationParticipants).values([
      {
        conversationId: created.id,
        userId: req.appUser!.id,
        organizationId: orgId,
        role: 'owner',
      },
      {
        conversationId: created.id,
        userId: recipient.id,
        organizationId: orgId,
        role: 'member',
      },
    ]);

    emitToUsers([req.appUser!.id, recipient.id], 'conversation:created', { conversationId: created.id });
    res.status(201).json({ conversationId: created.id, reused: false });
  } catch (err) {
    handleErr(res, err, 'Failed to start conversation');
  }
});

router.post('/api/social/conversations/group', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const data = z
      .object({
        title: z.string().trim().min(2).max(100),
        participantUserIds: z.array(z.number().int().positive()).min(1).max(60),
      })
      .parse(req.body);

    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }

    const validUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.organizationId, orgId),
          eq(users.status, 'active'),
          inArray(users.id, data.participantUserIds),
        ),
      );
    const uniqueMemberIds = Array.from(new Set([req.appUser!.id, ...validUsers.map((u) => u.id)]));

    const [created] = await db
      .insert(conversations)
      .values({
        organizationId: orgId,
        type: 'group',
        title: data.title,
        createdByUserId: req.appUser!.id,
      })
      .returning();

    await db.insert(conversationParticipants).values(
      uniqueMemberIds.map((uid) => ({
        conversationId: created.id,
        userId: uid,
        organizationId: orgId,
        role: uid === req.appUser!.id ? 'owner' : 'member',
      })),
    );

    emitToUsers(uniqueMemberIds, 'conversation:created', { conversationId: created.id });
    res.status(201).json({ conversationId: created.id });
  } catch (err) {
    handleErr(res, err, 'Failed to create group chat');
  }
});

router.get('/api/social/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    // Strict privacy: by default even Super Admin CANNOT read private conversations unless participant
    const [participant] = await db
      .select()
      .from(conversationParticipants)
      .where(and(eq(conversationParticipants.conversationId, convId), eq(conversationParticipants.userId, req.appUser!.id)))
      .limit(1);

    if (!participant) {
      res.status(403).json({
        error: 'Access denied. Private conversations are restricted to participants. Authorized safeguarding reviews must use the audited Investigation flow.',
      });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const msgRows = await db
      .select({
        msg: messages,
        senderName: users.fullName,
        senderEmail: users.email,
        senderAvatar: users.avatarUrl,
        senderRole: users.role,
        profileDisplayName: userProfiles.displayName,
        profileAvatar: userProfiles.avatarUrl,
      })
      .from(messages)
      .innerJoin(users, eq(messages.senderUserId, users.id))
      .leftJoin(userProfiles, eq(users.id, userProfiles.userId))
      .where(eq(messages.conversationId, convId))
      .orderBy(asc(messages.createdAt))
      .limit(200);

    const msgIds = msgRows.map((m) => m.msg.id);
    const attachmentsByMsg = new Map<number, Array<{ id: number; fileName: string; mimeType: string; sizeBytes: number; dataUrl: string }>>();
    const reactionsByMsg = new Map<number, Array<{ emoji: string; count: number; mine: boolean }>>();

    if (msgIds.length > 0) {
      const atts = await db
        .select()
        .from(messageAttachments)
        .where(inArray(messageAttachments.messageId, msgIds));
      for (const a of atts) {
        const list = attachmentsByMsg.get(a.messageId) ?? [];
        list.push({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, dataUrl: a.dataUrl });
        attachmentsByMsg.set(a.messageId, list);
      }

      const rxRows = await db
        .select()
        .from(messageReactions)
        .where(inArray(messageReactions.messageId, msgIds));
      const grouped = new Map<number, Map<string, { count: number; mine: boolean }>>();
      for (const rx of rxRows) {
        let g = grouped.get(rx.messageId);
        if (!g) {
          g = new Map();
          grouped.set(rx.messageId, g);
        }
        const entry = g.get(rx.emoji) ?? { count: 0, mine: false };
        entry.count++;
        if (rx.userId === req.appUser!.id) entry.mine = true;
        g.set(rx.emoji, entry);
      }
      for (const [mid, g] of grouped.entries()) {
        reactionsByMsg.set(
          mid,
          Array.from(g.entries()).map(([emoji, info]) => ({ emoji, ...info })),
        );
      }
    }

    const otherReads = await db
      .select({
        userId: conversationParticipants.userId,
        lastReadMessageId: conversationParticipants.lastReadMessageId,
        showReadReceipts: userProfiles.showReadReceipts,
      })
      .from(conversationParticipants)
      .leftJoin(userProfiles, eq(conversationParticipants.userId, userProfiles.userId))
      .where(and(eq(conversationParticipants.conversationId, convId), ne(conversationParticipants.userId, req.appUser!.id)));

    const maxOtherReadId = Math.max(
      0,
      ...otherReads.filter((r) => r.showReadReceipts !== false).map((r) => r.lastReadMessageId ?? 0),
    );

    const byId = new Map(msgRows.map((r) => [r.msg.id, r]));

    const formatted = msgRows
      .filter((r) => !q || (!r.msg.isDeleted && r.msg.body.toLowerCase().includes(q)))
      .map((r) => {
        const replyTarget = r.msg.replyToMessageId ? byId.get(r.msg.replyToMessageId) : null;
        return {
          id: r.msg.id,
          conversationId: r.msg.conversationId,
          senderUserId: r.msg.senderUserId,
          senderName: r.profileDisplayName || r.senderName || r.senderEmail.split('@')[0],
          senderAvatar: r.profileAvatar || r.senderAvatar,
          senderRole: r.senderRole,
          isMine: r.msg.senderUserId === req.appUser!.id,
          body: r.msg.isDeleted ? 'This message was removed.' : r.msg.body,
          messageType: r.msg.messageType,
          isDeleted: r.msg.isDeleted,
          replyTo: replyTarget
            ? {
                id: replyTarget.msg.id,
                senderName: replyTarget.profileDisplayName || replyTarget.senderName,
                body: replyTarget.msg.isDeleted ? 'Removed message' : replyTarget.msg.body.slice(0, 90),
              }
            : null,
          attachments: r.msg.isDeleted ? [] : (attachmentsByMsg.get(r.msg.id) ?? []),
          reactions: reactionsByMsg.get(r.msg.id) ?? [],
          status: r.msg.senderUserId === req.appUser!.id ? (maxOtherReadId >= r.msg.id ? 'read' : 'delivered') : 'received',
          createdAt: r.msg.createdAt.toISOString(),
        };
      });

    res.json({ messages: formatted });
  } catch (err) {
    handleErr(res, err, 'Failed to load messages');
  }
});

const sendMsgSchema = z.object({
  body: z.string().trim().max(4000).default(''),
  messageType: z.enum(['text', 'image', 'document', 'voice']).default('text'),
  replyToMessageId: z.number().int().positive().optional().nullable(),
  attachment: z
    .object({
      fileName: z.string().trim().min(1).max(160),
      mimeType: z.string().trim().min(1).max(120),
      sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
      dataUrl: z.string().min(10).max(7 * 1024 * 1024),
    })
    .optional()
    .nullable(),
});

router.post('/api/social/conversations/:id/messages', requireAuth, msgLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number.parseInt(req.params.id, 10);
    const data = sendMsgSchema.parse(req.body);
    if (!Number.isFinite(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    if (!data.body && !data.attachment) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    if (data.attachment && !isSafeMediaOrAttachmentUrl(data.attachment.dataUrl)) {
      res.status(400).json({ error: 'Unsupported file type. Allowed: images, PDF, plain text, and audio.' });
      return;
    }

    const [participant] = await db
      .select()
      .from(conversationParticipants)
      .where(and(eq(conversationParticipants.conversationId, convId), eq(conversationParticipants.userId, req.appUser!.id)))
      .limit(1);
    if (!participant) {
      res.status(403).json({ error: 'You are not a participant in this conversation.' });
      return;
    }

    const [conv] = await db.select().from(conversations).where(eq(conversations.id, convId)).limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (conv.isReadOnly && !isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Only administrators or teachers can post in this announcement channel.' });
      return;
    }

    if (data.messageType === 'voice') {
      const settings = await ensureCommunitySetup(conv.organizationId, req.appUser!.id);
      if (!settings.allowVoiceNotes) {
        res.status(403).json({ error: 'Voice notes are disabled by your organisation safety policy.' });
        return;
      }
    }

    const [created] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        organizationId: conv.organizationId,
        senderUserId: req.appUser!.id,
        body: data.body || (data.attachment ? data.attachment.fileName : ''),
        messageType: data.attachment ? data.messageType : 'text',
        replyToMessageId: data.replyToMessageId ?? null,
      })
      .returning();

    let savedAttachment = null;
    if (data.attachment) {
      [savedAttachment] = await db
        .insert(messageAttachments)
        .values({
          messageId: created.id,
          organizationId: conv.organizationId,
          fileName: data.attachment.fileName,
          mimeType: data.attachment.mimeType,
          sizeBytes: data.attachment.sizeBytes,
          dataUrl: data.attachment.dataUrl,
        })
        .returning();
    }

    const preview =
      data.body || (data.attachment ? `Attachment: ${data.attachment.fileName}` : '');
    await db
      .update(conversations)
      .set({
        lastMessageAt: new Date(),
        lastMessagePreview: preview.slice(0, 120),
      })
      .where(eq(conversations.id, convId));

    // Advance sender's read receipt
    await db
      .update(conversationParticipants)
      .set({ lastReadMessageId: created.id, lastReadAt: new Date() })
      .where(eq(conversationParticipants.id, participant.id));

    // Push real-time WebSocket event to all conversation participants
    const allParticipants = await db
      .select({ userId: conversationParticipants.userId, isMuted: conversationParticipants.isMuted })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, convId));

    const recipientIds = allParticipants.map((p) => p.userId);
    emitToUsers(recipientIds, 'message:new', {
      conversationId: convId,
      messageId: created.id,
      senderUserId: req.appUser!.id,
      senderName: req.appUser!.fullName || req.appUser!.email,
      preview: preview.slice(0, 120),
    });

    // In-app notifications for non-muted recipients
    for (const p of allParticipants) {
      if (p.userId === req.appUser!.id || p.isMuted) continue;
      await db.insert(notifications).values({
        organizationId: conv.organizationId,
        targetUserId: p.userId,
        category: 'message',
        linkView: 'chat',
        linkId: String(convId),
        title: conv.title ? `${conv.title}` : `${req.appUser!.fullName || req.appUser!.email}`,
        message: preview.slice(0, 120),
      });
    }

    res.status(201).json({
      message: {
        ...created,
        attachments: savedAttachment ? [savedAttachment] : [],
        createdAt: created.createdAt.toISOString(),
      },
    });
  } catch (err) {
    handleErr(res, err, 'Failed to send message');
  }
});

router.post('/api/social/messages/:id/react', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const messageId = Number.parseInt(req.params.id, 10);
    const { emoji } = z.object({ emoji: z.string().trim().min(1).max(8) }).parse(req.body);
    if (!Number.isFinite(messageId)) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }

    const [msg] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const [participant] = await db
      .select()
      .from(conversationParticipants)
      .where(and(eq(conversationParticipants.conversationId, msg.conversationId), eq(conversationParticipants.userId, req.appUser!.id)))
      .limit(1);
    if (!participant) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const [existing] = await db
      .select()
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, req.appUser!.id), eq(messageReactions.emoji, emoji)))
      .limit(1);

    if (existing) {
      await db.delete(messageReactions).where(eq(messageReactions.id, existing.id));
    } else {
      await db.insert(messageReactions).values({ messageId, userId: req.appUser!.id, emoji });
    }

    const parts = await db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, msg.conversationId));
    emitToUsers(parts.map((p) => p.userId), 'message:reaction', { conversationId: msg.conversationId, messageId });
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err, 'Failed to react to message');
  }
});

router.post('/api/social/conversations/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number.parseInt(req.params.id, 10);
    const { lastMessageId } = z.object({ lastMessageId: z.number().int().positive().optional() }).parse(req.body ?? {});
    if (!Number.isFinite(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    let readId = lastMessageId ?? 0;
    if (!readId) {
      const [latest] = await db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.conversationId, convId))
        .orderBy(desc(messages.id))
        .limit(1);
      readId = latest?.id ?? 0;
    }

    await db
      .update(conversationParticipants)
      .set({ lastReadMessageId: readId, lastReadAt: new Date() })
      .where(and(eq(conversationParticipants.conversationId, convId), eq(conversationParticipants.userId, req.appUser!.id)));

    const parts = await db
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(eq(conversationParticipants.conversationId, convId));
    emitToUsers(parts.map((p) => p.userId), 'message:read', { conversationId: convId, userId: req.appUser!.id, lastReadMessageId: readId });

    res.json({ ok: true, lastReadMessageId: readId });
  } catch (err) {
    handleErr(res, err, 'Failed to mark conversation read');
  }
});

router.post('/api/social/conversations/:id/mute', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const [part] = await db
      .select()
      .from(conversationParticipants)
      .where(and(eq(conversationParticipants.conversationId, convId), eq(conversationParticipants.userId, req.appUser!.id)))
      .limit(1);
    if (!part) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const [updated] = await db
      .update(conversationParticipants)
      .set({ isMuted: !part.isMuted })
      .where(eq(conversationParticipants.id, part.id))
      .returning();
    res.json({ isMuted: updated.isMuted });
  } catch (err) {
    handleErr(res, err, 'Failed to toggle mute');
  }
});

// ---------------------------------------------------------------------
// 5. EVENTS, NOTIFICATIONS, BLOCKS & REPORTING
// ---------------------------------------------------------------------

router.get('/api/social/events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ events: [] });
      return;
    }
    const rows = await db
      .select()
      .from(socialEvents)
      .where(eq(socialEvents.organizationId, orgId))
      .orderBy(asc(socialEvents.eventDate), asc(socialEvents.eventTime))
      .limit(50);
    res.json({ events: rows.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })) });
  } catch (err) {
    handleErr(res, err, 'Failed to load events');
  }
});

router.post('/api/social/events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Only teachers, supervisors, or administrators can publish events.' });
      return;
    }
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }
    const data = z
      .object({
        title: z.string().trim().min(2).max(120),
        description: z.string().trim().max(500).optional().nullable(),
        eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        eventTime: z.string().max(10).optional().nullable(),
        location: z.string().trim().max(160).optional().nullable(),
        category: z.enum(['academic', 'sports', 'club', 'company', 'meeting', 'holiday', 'general']).default('general'),
        groupId: z.number().int().positive().optional().nullable(),
      })
      .parse(req.body);

    const [created] = await db
      .insert(socialEvents)
      .values({
        organizationId: orgId,
        groupId: data.groupId ?? null,
        createdByUserId: req.appUser!.id,
        title: data.title,
        description: data.description || null,
        eventDate: data.eventDate,
        eventTime: data.eventTime || null,
        location: data.location || null,
        category: data.category,
      })
      .returning();

    await db.insert(notifications).values({
      organizationId: orgId,
      category: 'event',
      linkView: 'communities',
      linkId: String(created.id),
      title: `Upcoming Event: ${created.title}`,
      message: `${created.eventDate}${created.eventTime ? ` at ${created.eventTime}` : ''}${created.location ? ` · ${created.location}` : ''}`,
    });

    emitToOrg(orgId, 'events:updated', { eventId: created.id });
    res.status(201).json({ event: { ...created, createdAt: created.createdAt.toISOString() } });
  } catch (err) {
    handleErr(res, err, 'Failed to create event');
  }
});

router.get('/api/social/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ notifications: [] });
      return;
    }
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, orgId),
          or(sql`${notifications.targetUserId} is null`, eq(notifications.targetUserId, req.appUser!.id)),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(80);
    res.json({ notifications: rows.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })) });
  } catch (err) {
    handleErr(res, err, 'Failed to fetch notifications');
  }
});

router.post('/api/social/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ ok: true });
      return;
    }
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.organizationId, orgId),
          or(sql`${notifications.targetUserId} is null`, eq(notifications.targetUserId, req.appUser!.id)),
        ),
      );
    res.json({ ok: true });
  } catch (err) {
    handleErr(res, err, 'Failed to mark notifications read');
  }
});

router.post('/api/social/blocks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const { blockedUserId, reason } = z
      .object({ blockedUserId: z.number().int().positive(), reason: z.string().trim().max(240).optional() })
      .parse(req.body);
    if (!orgId || blockedUserId === req.appUser!.id) {
      res.status(400).json({ error: 'Invalid block request.' });
      return;
    }
    await db
      .insert(userBlocks)
      .values({
        organizationId: orgId,
        blockerUserId: req.appUser!.id,
        blockedUserId,
        reason: reason || null,
      })
      .onConflictDoNothing();
    res.json({ blocked: true });
  } catch (err) {
    handleErr(res, err, 'Failed to block user');
  }
});

router.get('/api/social/blocks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ blocks: [] });
      return;
    }
    const rows = await db
      .select({
        id: userBlocks.id,
        blockedUserId: userBlocks.blockedUserId,
        reason: userBlocks.reason,
        createdAt: userBlocks.createdAt,
        fullName: users.fullName,
        role: users.role,
      })
      .from(userBlocks)
      .innerJoin(users, eq(userBlocks.blockedUserId, users.id))
      .where(and(eq(userBlocks.organizationId, orgId), eq(userBlocks.blockerUserId, req.appUser!.id)));
    res.json({ blocks: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
  } catch (err) {
    handleErr(res, err, 'Failed to load blocked users');
  }
});

router.delete('/api/social/blocks/:blockedUserId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const blockedUserId = Number.parseInt(req.params.blockedUserId, 10);
    await db
      .delete(userBlocks)
      .where(and(eq(userBlocks.blockerUserId, req.appUser!.id), eq(userBlocks.blockedUserId, blockedUserId)));
    res.json({ unblocked: true });
  } catch (err) {
    handleErr(res, err, 'Failed to unblock user');
  }
});

router.post('/api/social/reports', requireAuth, reportLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }
    const data = z
      .object({
        targetType: z.enum(['post', 'comment', 'message', 'user', 'group']),
        targetId: z.number().int().positive(),
        reportedUserId: z.number().int().positive().optional().nullable(),
        category: z
          .enum(['harassment', 'bullying', 'inappropriate', 'spam', 'impersonation', 'safeguarding', 'other'])
          .default('inappropriate'),
        description: z.string().trim().min(5).max(800),
      })
      .parse(req.body);

    const severity =
      data.category === 'safeguarding'
        ? 'critical'
        : data.category === 'harassment' || data.category === 'bullying'
          ? 'high'
          : 'medium';

    const [created] = await db
      .insert(contentReports)
      .values({
        organizationId: orgId,
        reporterUserId: req.appUser!.id,
        targetType: data.targetType,
        targetId: data.targetId,
        reportedUserId: data.reportedUserId ?? null,
        category: data.category,
        severity,
        description: data.description,
        status: severity === 'critical' ? 'escalated' : 'open',
      })
      .returning();

    if (severity === 'critical' || severity === 'high') {
      await db.insert(securityEvents).values({
        organizationId: orgId,
        userId: req.appUser!.id,
        eventType: severity === 'critical' ? 'SAFEGUARDING_REPORT' : 'CONTENT_REPORT_HIGH',
        severity,
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${data.category.toUpperCase()} report filed on ${data.targetType} #${data.targetId}`,
      });
    }

    await db.insert(notifications).values({
      organizationId: orgId,
      category: 'safeguarding',
      linkView: 'moderation',
      linkId: String(created.id),
      recipientLabel: 'Moderation Team',
      title: `${severity === 'critical' ? 'Urgent Safeguarding Alert' : 'New Safety Report'}`,
      message: `Report (${data.category}) submitted for ${data.targetType} #${data.targetId}.`,
    });

    res.status(201).json({ report: { ...created, createdAt: created.createdAt.toISOString() } });
  } catch (err) {
    handleErr(res, err, 'Failed to submit safety report');
  }
});

// ---------------------------------------------------------------------
// 6. MODERATION & SAFETY CENTRE + SUPER ADMIN SOCIAL CONTROL
// ---------------------------------------------------------------------

router.get('/api/social/moderation/overview', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Forbidden: Moderators only.' });
      return;
    }
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ openReports: 0, escalatedReports: 0, resolvedReports: 0, removedPosts: 0, settings: null });
      return;
    }
    const settings = await ensureCommunitySetup(orgId, req.appUser!.id);
    const [rStats] = await db
      .select({
        openReports: sql<number>`count(*) filter (where ${contentReports.status} in ('open', 'reviewing'))::int`,
        escalatedReports: sql<number>`count(*) filter (where ${contentReports.status} = 'escalated')::int`,
        resolvedReports: sql<number>`count(*) filter (where ${contentReports.status} in ('resolved', 'dismissed'))::int`,
      })
      .from(contentReports)
      .where(eq(contentReports.organizationId, orgId));

    const [pStats] = await db
      .select({
        removedPosts: sql<number>`count(*) filter (where ${socialPosts.isRemoved} = true)::int`,
        pendingPosts: sql<number>`count(*) filter (where ${socialPosts.isApproved} = false and ${socialPosts.isRemoved} = false)::int`,
      })
      .from(socialPosts)
      .where(eq(socialPosts.organizationId, orgId));

    res.json({
      openReports: rStats?.openReports ?? 0,
      escalatedReports: rStats?.escalatedReports ?? 0,
      resolvedReports: rStats?.resolvedReports ?? 0,
      removedPosts: pStats?.removedPosts ?? 0,
      pendingPosts: pStats?.pendingPosts ?? 0,
      settings,
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load moderation overview');
  }
});

router.get('/api/social/moderation/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.json({ reports: [] });
      return;
    }
    const rows = await db
      .select({
        report: contentReports,
        reporterName: users.fullName,
        reporterEmail: users.email,
      })
      .from(contentReports)
      .innerJoin(users, eq(contentReports.reporterUserId, users.id))
      .where(eq(contentReports.organizationId, orgId))
      .orderBy(desc(contentReports.createdAt))
      .limit(100);

    res.json({
      reports: rows.map((r) => ({
        ...r.report,
        reporterName: r.reporterName || r.reporterEmail.split('@')[0],
        createdAt: r.report.createdAt.toISOString(),
        resolvedAt: r.report.resolvedAt?.toISOString() ?? null,
      })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load safety reports');
  }
});

router.patch('/api/social/moderation/reports/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isModeratorRole(req.appUser!.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const id = Number.parseInt(req.params.id, 10);
    const orgId = resolveOrgId(req);
    const data = z
      .object({
        status: z.enum(['open', 'reviewing', 'escalated', 'resolved', 'dismissed']),
        resolutionNote: z.string().trim().max(500).optional(),
        removeContent: z.boolean().optional(),
        suspendReportedUser: z.boolean().optional(),
      })
      .parse(req.body);

    const [report] = await db
      .select()
      .from(contentReports)
      .where(and(eq(contentReports.id, id), ...(orgId && !isSuperAdminRole(req.appUser!.role) ? [eq(contentReports.organizationId, orgId)] : [])))
      .limit(1);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const [updated] = await db
      .update(contentReports)
      .set({
        status: data.status,
        resolutionNote: data.resolutionNote || report.resolutionNote,
        assignedModeratorId: req.appUser!.id,
        resolvedAt: ['resolved', 'dismissed'].includes(data.status) ? new Date() : null,
      })
      .where(eq(contentReports.id, id))
      .returning();

    if (data.removeContent) {
      if (report.targetType === 'post') {
        await db.update(socialPosts).set({ isRemoved: true }).where(eq(socialPosts.id, report.targetId));
      } else if (report.targetType === 'comment') {
        await db.update(postComments).set({ isRemoved: true }).where(eq(postComments.id, report.targetId));
      } else if (report.targetType === 'message') {
        await db.update(messages).set({ isDeleted: true }).where(eq(messages.id, report.targetId));
      }
    }

    if (data.suspendReportedUser && report.reportedUserId && canAccessModerationSettings(req.appUser!.role)) {
      const [targetUser] = await db.select().from(users).where(eq(users.id, report.reportedUserId)).limit(1);
      if (targetUser && targetUser.role !== 'super_admin') {
        await db.update(users).set({ status: 'suspended' }).where(eq(users.id, targetUser.id));
      }
    }

    await db.insert(moderationActions).values({
      organizationId: report.organizationId,
      moderatorUserId: req.appUser!.id,
      reportId: report.id,
      actionType: data.status === 'escalated' ? 'escalate_safeguarding' : data.removeContent ? `remove_${report.targetType}` : 'warn_user',
      targetType: report.targetType,
      targetId: String(report.targetId),
      reason: data.resolutionNote || `Marked report ${data.status}`,
    });

    res.json({ report: { ...updated, createdAt: updated.createdAt.toISOString() } });
  } catch (err) {
    handleErr(res, err, 'Failed to update report');
  }
});

router.get('/api/social/moderation/logs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!canAccessModerationSettings(req.appUser!.role)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const orgId = resolveOrgId(req);
    const rows = await db
      .select({
        action: moderationActions,
        moderatorName: users.fullName,
        moderatorEmail: users.email,
      })
      .from(moderationActions)
      .innerJoin(users, eq(moderationActions.moderatorUserId, users.id))
      .where(orgId && !isSuperAdminRole(req.appUser!.role) ? eq(moderationActions.organizationId, orgId) : sql`true`)
      .orderBy(desc(moderationActions.createdAt))
      .limit(80);
    res.json({
      logs: rows.map((r) => ({
        ...r.action,
        moderatorName: r.moderatorName || r.moderatorEmail,
        createdAt: r.action.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load moderation audit logs');
  }
});

router.patch('/api/social/moderation/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!canAccessModerationSettings(req.appUser!.role)) {
      res.status(403).json({ error: 'Only administrators can update community safety settings.' });
      return;
    }
    const orgId = resolveOrgId(req);
    if (!orgId) {
      res.status(400).json({ error: 'No active organisation.' });
      return;
    }
    await ensureCommunitySetup(orgId, req.appUser!.id);
    const data = z
      .object({
        socialEnabled: z.boolean().optional(),
        allowStudentPosts: z.boolean().optional(),
        allowEmployeePosts: z.boolean().optional(),
        allowStudentDirectMessages: z.boolean().optional(),
        allowAdultToStudentDm: z.boolean().optional(),
        allowVoiceNotes: z.boolean().optional(),
        requirePostApproval: z.boolean().optional(),
        maxAttachmentMb: z.number().int().min(1).max(20).optional(),
        guidelinesText: z.string().trim().min(10).max(1200).optional(),
      })
      .parse(req.body);

    const [updated] = await db
      .update(communitySettings)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(communitySettings.organizationId, orgId))
      .returning();

    await db.insert(moderationActions).values({
      organizationId: orgId,
      moderatorUserId: req.appUser!.id,
      actionType: 'update_policy',
      targetType: 'community_settings',
      targetId: String(orgId),
      reason: 'Updated community & safeguarding policies',
    });

    await writeAuditLog({
      organizationId: orgId,
      actorUserId: req.appUser!.id,
      actorEmail: req.appUser!.email,
      action: 'COMMUNITY_POLICY_UPDATED',
      entityType: 'community_settings',
      entityId: orgId,
      details: 'Updated community moderation & safeguarding settings',
    });

    res.json({ settings: updated });
  } catch (err) {
    handleErr(res, err, 'Failed to update community settings');
  }
});

// Audited safeguarding investigation access ONLY (Super Admin / Platform Security Admin)
router.post('/api/social/moderation/investigate-conversation', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!isPlatformSecurityRole(req.appUser!.role)) {
      res.status(403).json({
        error: 'Forbidden: Only authorized platform safeguarding officers may request an audited investigation.',
      });
      return;
    }
    const data = z
      .object({
        conversationId: z.number().int().positive(),
        reportId: z.number().int().positive().optional(),
        justification: z.string().trim().min(20, 'Provide a documented safeguarding/legal justification (at least 20 characters).').max(600),
      })
      .parse(req.body);

    const [conv] = await db.select().from(conversations).where(eq(conversations.id, data.conversationId)).limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    await db.insert(moderationActions).values({
      organizationId: conv.organizationId,
      moderatorUserId: req.appUser!.id,
      reportId: data.reportId ?? null,
      actionType: 'access_private_chat',
      targetType: 'conversation',
      targetId: String(conv.id),
      reason: 'Authorized safeguarding/security investigation',
      justification: data.justification,
    });

    await db.insert(securityEvents).values({
      organizationId: conv.organizationId,
      userId: req.appUser!.id,
      eventType: 'AUDITED_CHAT_INVESTIGATION',
      severity: 'high',
      ipAddress: req.clientIp,
      deviceInfo: req.deviceLabel,
      message: `${req.appUser!.email} opened conversation #${conv.id} under documented safeguarding investigation.`,
    });

    const msgRows = await db
      .select({
        id: messages.id,
        senderUserId: messages.senderUserId,
        senderName: users.fullName,
        body: messages.body,
        messageType: messages.messageType,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(users, eq(messages.senderUserId, users.id))
      .where(eq(messages.conversationId, conv.id))
      .orderBy(asc(messages.createdAt))
      .limit(100);

    res.json({
      auditLogged: true,
      conversationId: conv.id,
      messages: msgRows.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
    });
  } catch (err) {
    handleErr(res, err, 'Investigation access denied');
  }
});

// Super Admin Platform-Wide Social Overview (Aggregate Metrics ONLY — ZERO private message content)
router.get(
  '/api/platform/social/overview',
  requireAuth,
  requireRoles(['super_admin', 'platform_security_admin'] as UserRole[]),
  async (_req: AuthRequest, res: Response) => {
    try {
      const [counts] = await db
        .select({
          totalPosts: sql<number>`(select count(*)::int from social_posts where is_removed = false)`,
          totalGroups: sql<number>`(select count(*)::int from social_groups)`,
          totalConversations: sql<number>`(select count(*)::int from conversations)`,
          totalMessages: sql<number>`(select count(*)::int from messages where is_deleted = false)`,
          totalEvents: sql<number>`(select count(*)::int from social_events)`,
          openReports: sql<number>`(select count(*)::int from content_reports where status in ('open', 'reviewing'))`,
          escalatedSafeguarding: sql<number>`(select count(*)::int from content_reports where status = 'escalated')`,
        })
        .from(organizations)
        .limit(1);

      res.json({
        overview: counts ?? {
          totalPosts: 0,
          totalGroups: 0,
          totalConversations: 0,
          totalMessages: 0,
          totalEvents: 0,
          openReports: 0,
          escalatedSafeguarding: 0,
        },
        privacyPolicy:
          'Private conversations are hidden from platform administrators by default. Access requires a documented safeguarding investigation with permanent audit logging.',
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load platform social overview');
    }
  },
);

export default router;
