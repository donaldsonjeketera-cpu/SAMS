import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  organizations,
  platformSettings,
  securityEvents,
  trustedDevices,
  userSessions,
} from '../db/schema.ts';
import { getOrCreateAppUser, type AppUser } from '../db/service.ts';
import { hasMinRole, type UserRole } from '../lib/rbac.ts';
import {
  computeDeviceHash,
  extractClientIp,
  summarizeDeviceLabel,
} from '../lib/security.ts';

export type { UserRole };

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
  sessionHash?: string;
  sessionId?: number;
  deviceLabel?: string;
  clientIp?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const appUser = await getOrCreateAppUser({
      uid: decoded.uid,
      email: decoded.email ?? '',
      fullName: typeof decoded.name === 'string' ? decoded.name : (decoded.email ?? 'User'),
      avatarUrl: typeof decoded.picture === 'string' ? decoded.picture : null,
    });

    if (appUser.status !== 'active') {
      res.status(403).json({
        error:
          appUser.status === 'suspended'
            ? 'Your account has been suspended by a security administrator.'
            : 'Your account has been deactivated. Contact an administrator.',
      });
      return;
    }

    if (appUser.lockedUntil && new Date(appUser.lockedUntil).getTime() > Date.now()) {
      const retryMinutes = Math.max(
        1,
        Math.ceil((new Date(appUser.lockedUntil).getTime() - Date.now()) / 60000),
      );
      res.status(423).json({
        error: `Account temporarily locked for security. Try again in ${retryMinutes} minute(s).`,
      });
      return;
    }

    // Track device / session fingerprint (non-blocking best-effort on metadata writes)
    const userAgent = String(req.headers['user-agent'] ?? 'unknown');
    const acceptLang = String(req.headers['accept-language'] ?? '');
    const clientIp = extractClientIp(req);
    const deviceHash = computeDeviceHash(userAgent, acceptLang);
    const deviceLabel = summarizeDeviceLabel(userAgent);

    req.sessionHash = deviceHash;
    req.deviceLabel = deviceLabel;
    req.clientIp = clientIp;

    // Check session revocation
    const [existingSession] = await db
      .select()
      .from(userSessions)
      .where(and(eq(userSessions.userId, appUser.id), eq(userSessions.sessionHash, deviceHash)))
      .limit(1);

    if (existingSession?.isRevoked) {
      res.status(401).json({
        error: 'This device session has been terminated by an administrator. Please sign in from a trusted device or ask your admin to restore access.',
      });
      return;
    }

    if (existingSession) {
      req.sessionId = existingSession.id;
      // Refresh lastSeenAt at most once every 60 seconds to keep writes light
      if (Date.now() - new Date(existingSession.lastSeenAt).getTime() > 60_000) {
        await db
          .update(userSessions)
          .set({ lastSeenAt: new Date(), ipAddress: clientIp, deviceLabel })
          .where(eq(userSessions.id, existingSession.id));
      }
    } else {
      const [createdSession] = await db
        .insert(userSessions)
        .values({
          userId: appUser.id,
          organizationId: appUser.organizationId,
          sessionHash: deviceHash,
          deviceLabel,
          ipAddress: clientIp,
          mfaVerified: false,
          isRevoked: false,
        })
        .onConflictDoNothing()
        .returning();
      if (createdSession) {
        req.sessionId = createdSession.id;
      }

      // Check trusted device registration and log unrecognized devices
      const [knownDevice] = await db
        .select()
        .from(trustedDevices)
        .where(and(eq(trustedDevices.userId, appUser.id), eq(trustedDevices.deviceHash, deviceHash)))
        .limit(1);

      if (!knownDevice) {
        await db
          .insert(trustedDevices)
          .values({
            userId: appUser.id,
            deviceHash,
            deviceLabel,
            firstIp: clientIp,
            lastIp: clientIp,
            isTrusted: true,
          })
          .onConflictDoNothing();

        await db.insert(securityEvents).values({
          organizationId: appUser.organizationId,
          userId: appUser.id,
          eventType: 'NEW_DEVICE_SESSION',
          severity: 'info',
          ipAddress: clientIp,
          deviceInfo: deviceLabel,
          message: `New device recognized for ${appUser.email}: ${deviceLabel}`,
        });
      }
    }

    // Block non-Super-Admin access to suspended organizations (allow /api/me & /api/mfa so UI can explain cleanly)
    const isExemptPath =
      req.path === '/api/me' ||
      req.path === '/api/health' ||
      req.path.startsWith('/api/mfa');

    if (appUser.role !== 'super_admin' && !isExemptPath && appUser.organizationId) {
      const [org] = await db
        .select({ status: organizations.status, name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, appUser.organizationId))
        .limit(1);

      if (org && org.status === 'suspended') {
        res.status(403).json({
          error: `Organisation "${org.name}" is currently suspended. Contact the platform Super Admin.`,
        });
        return;
      }

      const [settings] = await db.select().from(platformSettings).limit(1);
      if (settings?.maintenanceMode && req.method !== 'GET') {
        res.status(503).json({
          error:
            settings.maintenanceMessage ||
            'Platform is currently in maintenance mode. Write actions are temporarily paused.',
        });
        return;
      }
    }

    req.appUser = appUser;
    next();
  } catch (error) {
    console.error('Authentication check failed:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
  }
};

export const requireRoles = (allowed: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const role = req.appUser?.role as UserRole | undefined;
    if (!role || !allowed.includes(role)) {
      res.status(403).json({ error: 'Forbidden: You do not have permission for this action.' });
      return;
    }
    next();
  };
};

export const requireMinRole = (minRole: UserRole) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!hasMinRole(req.appUser?.role, minRole)) {
      res.status(403).json({ error: 'Forbidden: Insufficient privilege level for this action.' });
      return;
    }
    next();
  };
};
