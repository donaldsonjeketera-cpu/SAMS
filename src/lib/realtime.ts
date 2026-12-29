import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { eq } from 'drizzle-orm';
import { adminAuth } from './firebase-admin.ts';
import { db } from '../db/index.ts';
import { userProfiles, users } from '../db/schema.ts';

interface ClientMeta {
  ws: WebSocket;
  userId: number;
  orgId: number | null;
  role: string;
  showOnlineStatus: boolean;
}

const clientsByUser = new Map<number, Set<ClientMeta>>();
const clientsByOrg = new Map<number, Set<ClientMeta>>();
let wssInstance: WebSocketServer | null = null;

function addClient(meta: ClientMeta) {
  let uSet = clientsByUser.get(meta.userId);
  if (!uSet) {
    uSet = new Set();
    clientsByUser.set(meta.userId, uSet);
  }
  uSet.add(meta);

  if (meta.orgId != null) {
    let oSet = clientsByOrg.get(meta.orgId);
    if (!oSet) {
      oSet = new Set();
      clientsByOrg.set(meta.orgId, oSet);
    }
    oSet.add(meta);
  }
}

function removeClient(meta: ClientMeta) {
  const uSet = clientsByUser.get(meta.userId);
  if (uSet) {
    uSet.delete(meta);
    if (uSet.size === 0) clientsByUser.delete(meta.userId);
  }
  if (meta.orgId != null) {
    const oSet = clientsByOrg.get(meta.orgId);
    if (oSet) {
      oSet.delete(meta);
      if (oSet.size === 0) clientsByOrg.delete(meta.orgId);
    }
  }
}

function safeSend(ws: WebSocket, payload: string) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(payload);
    } catch {
      // ignore closed socket race
    }
  }
}

export function getOnlineUserIds(orgId: number): number[] {
  const set = clientsByOrg.get(orgId);
  if (!set) return [];
  const ids = new Set<number>();
  for (const client of set) {
    if (client.showOnlineStatus) {
      ids.add(client.userId);
    }
  }
  return Array.from(ids);
}

export function emitToUser(userId: number, event: string, data: unknown) {
  const set = clientsByUser.get(userId);
  if (!set || set.size === 0) return;
  const payload = JSON.stringify({ event, data, ts: new Date().toISOString() });
  for (const client of set) {
    safeSend(client.ws, payload);
  }
}

export function emitToUsers(userIds: number[], event: string, data: unknown) {
  const unique = new Set(userIds);
  const payload = JSON.stringify({ event, data, ts: new Date().toISOString() });
  for (const uid of unique) {
    const set = clientsByUser.get(uid);
    if (!set) continue;
    for (const client of set) {
      safeSend(client.ws, payload);
    }
  }
}

export function emitToOrg(orgId: number, event: string, data: unknown) {
  const set = clientsByOrg.get(orgId);
  if (!set || set.size === 0) return;
  const payload = JSON.stringify({ event, data, ts: new Date().toISOString() });
  for (const client of set) {
    safeSend(client.ws, payload);
  }
}

export function attachRealtimeWebSocket(server: HttpServer) {
  if (wssInstance) return wssInstance;

  const wss = new WebSocketServer({ server, path: '/ws' });
  wssInstance = wss;

  wss.on('connection', (ws) => {
    let clientMeta: ClientMeta | null = null;
    const authTimer = setTimeout(() => {
      if (!clientMeta) {
        try {
          ws.close(4001, 'Authentication timeout');
        } catch {
          // ignore
        }
      }
    }, 10_000);

    ws.on('message', async (raw) => {
      try {
        const parsed = JSON.parse(String(raw));
        if (parsed?.type === 'auth' && typeof parsed.token === 'string') {
          const decoded = await adminAuth.verifyIdToken(parsed.token);
          const [appUser] = await db
            .select()
            .from(users)
            .where(eq(users.uid, decoded.uid))
            .limit(1);

          if (!appUser || appUser.status !== 'active') {
            ws.close(4003, 'Unauthorized');
            return;
          }

          const [profile] = await db
            .select({ showOnlineStatus: userProfiles.showOnlineStatus })
            .from(userProfiles)
            .where(eq(userProfiles.userId, appUser.id))
            .limit(1);

          if (clientMeta) {
            removeClient(clientMeta);
          }

          clientMeta = {
            ws,
            userId: appUser.id,
            orgId: appUser.organizationId,
            role: appUser.role,
            showOnlineStatus: profile?.showOnlineStatus ?? true,
          };
          addClient(clientMeta);
          clearTimeout(authTimer);

          safeSend(
            ws,
            JSON.stringify({
              event: 'connected',
              data: {
                userId: appUser.id,
                organizationId: appUser.organizationId,
                onlineUserIds: appUser.organizationId ? getOnlineUserIds(appUser.organizationId) : [],
              },
            }),
          );

          if (appUser.organizationId && clientMeta.showOnlineStatus) {
            emitToOrg(appUser.organizationId, 'presence:update', {
              onlineUserIds: getOnlineUserIds(appUser.organizationId),
            });
          }
          return;
        }

        if (parsed?.type === 'ping') {
          safeSend(ws, JSON.stringify({ event: 'pong', ts: new Date().toISOString() }));
          return;
        }
      } catch {
        if (!clientMeta) {
          try {
            ws.close(4003, 'Invalid auth token');
          } catch {
            // ignore
          }
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      if (clientMeta) {
        const orgId = clientMeta.orgId;
        removeClient(clientMeta);
        if (orgId != null) {
          emitToOrg(orgId, 'presence:update', {
            onlineUserIds: getOnlineUserIds(orgId),
          });
        }
      }
    });

    ws.on('error', () => {
      clearTimeout(authTimer);
      if (clientMeta) removeClient(clientMeta);
    });
  });

  return wss;
}
