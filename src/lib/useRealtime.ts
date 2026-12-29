import { useEffect, useRef, useState } from 'react';
import { auth } from './firebase.ts';

export interface RealtimeEvent {
  event: string;
  data?: Record<string, unknown>;
  ts?: string;
}

/**
 * Authenticated WebSocket hook for real-time chat, presence, feed updates,
 * and notifications with automatic reconnection.
 */
export function useRealtime(
  enabled: boolean,
  onEvent: (evt: RealtimeEvent) => void,
) {
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<number[]>([]);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = async () => {
      if (closed) return;
      const user = auth.currentUser;
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${window.location.host}/ws`);

        ws.onopen = () => {
          ws?.send(JSON.stringify({ type: 'auth', token }));
          pingTimer = setInterval(() => {
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25_000);
        };

        ws.onmessage = (msg) => {
          try {
            const payload = JSON.parse(String(msg.data)) as RealtimeEvent;
            if (payload.event === 'connected') {
              setConnected(true);
              const ids = payload.data?.onlineUserIds;
              if (Array.isArray(ids)) setOnlineUserIds(ids as number[]);
              return;
            }
            if (payload.event === 'presence:update') {
              const ids = payload.data?.onlineUserIds;
              if (Array.isArray(ids)) setOnlineUserIds(ids as number[]);
              return;
            }
            if (payload.event === 'pong') return;
            onEventRef.current(payload);
          } catch {
            // ignore malformed payload
          }
        };

        ws.onclose = () => {
          setConnected(false);
          if (pingTimer) clearInterval(pingTimer);
          if (!closed) {
            reconnectTimer = setTimeout(() => {
              void connect();
            }, 3500);
          }
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (!closed) {
          reconnectTimer = setTimeout(() => {
            void connect();
          }, 5000);
        }
      }
    };

    void connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      ws?.close();
    };
  }, [enabled]);

  return { connected, onlineUserIds };
}
