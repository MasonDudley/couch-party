"use client";

// Lightweight native WebSocket client for Supabase Realtime broadcast channels.
// Replaces the ~253 KB @supabase/supabase-js browser bundle (Auth/PostgREST/Storage/
// Functions/Realtime) with ~2 KB of Phoenix V1 broadcast framing.

export type BroadcastStatus = "SUBSCRIBED" | "CLOSED";

interface Subscription {
  topic: string;
  event: string;
  onMessage: (payload: unknown) => void;
  onStatus: (status: BroadcastStatus) => void;
  joinRef: string | null;
  subscribed: boolean;
}

interface PhoenixMessage {
  topic?: string;
  event?: string;
  payload?: {
    status?: string;
    event?: string;
    payload?: unknown;
  };
  ref?: string | null;
}

const HEARTBEAT_MS = 25_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;

class BroadcastHub {
  private readonly wsUrl: string;
  private ws: WebSocket | null = null;
  private subs = new Set<Subscription>();
  private refCounter = 0;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private onOnlineBound: (() => void) | null = null;

  constructor(supabaseUrl: string, anonKey: string) {
    const base = supabaseUrl.replace(/^http/i, "ws").replace(/\/+$/, "");
    this.wsUrl = `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
  }

  subscribe(
    channelName: string,
    event: string,
    onMessage: (payload: unknown) => void,
    onStatus: (status: BroadcastStatus) => void,
  ): () => void {
    const sub: Subscription = {
      topic: `realtime:${channelName}`,
      event,
      onMessage,
      onStatus,
      joinRef: null,
      subscribed: false,
    };
    this.subs.add(sub);
    this.ensureConnected();
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.join(sub);
    }
    return () => {
      if (!this.subs.delete(sub)) return;
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send({ topic: sub.topic, event: "phx_leave", payload: {}, ref: this.nextRef() });
      }
      if (this.subs.size === 0) this.teardown();
    };
  }

  private nextRef() {
    this.refCounter += 1;
    return String(this.refCounter);
  }

  private send(frame: Record<string, unknown>) {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(frame));
    } catch {
      // Socket closed mid-send; close handler will schedule reconnect.
    }
  }

  private join(sub: Subscription) {
    const ref = this.nextRef();
    sub.joinRef = ref;
    sub.subscribed = false;
    this.send({
      topic: sub.topic,
      event: "phx_join",
      payload: {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: "" },
        },
      },
      ref,
    });
  }

  private ensureConnected() {
    if (typeof WebSocket === "undefined") return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (typeof window !== "undefined" && !this.onOnlineBound) {
      this.onOnlineBound = () => {
        if (this.subs.size > 0 && (!this.ws || this.ws.readyState === WebSocket.CLOSED)) {
          this.reconnectAttempts = 0;
          this.ensureConnected();
        }
      };
      window.addEventListener("online", this.onOnlineBound);
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;

    socket.addEventListener("open", () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.startHeartbeat();
      for (const sub of this.subs) this.join(sub);
    });

    socket.addEventListener("message", (ev) => {
      if (this.ws !== socket || typeof ev.data !== "string") return;
      let msg: PhoenixMessage;
      try {
        msg = JSON.parse(ev.data) as PhoenixMessage;
      } catch {
        return;
      }
      if (msg.event === "phx_reply" && msg.payload?.status === "ok" && msg.ref) {
        for (const sub of this.subs) {
          if (sub.topic === msg.topic && sub.joinRef === msg.ref && !sub.subscribed) {
            sub.subscribed = true;
            sub.onStatus("SUBSCRIBED");
          }
        }
        return;
      }
      if (msg.event === "broadcast" && msg.topic && msg.payload) {
        for (const sub of this.subs) {
          if (sub.topic === msg.topic && sub.event === msg.payload.event) {
            sub.onMessage(msg.payload.payload);
          }
        }
      }
    });

    const handleDrop = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();
      for (const sub of this.subs) {
        if (sub.subscribed) {
          sub.subscribed = false;
          sub.onStatus("CLOSED");
        }
      }
      if (this.subs.size > 0) this.scheduleReconnect();
    };

    socket.addEventListener("close", handleDrop);
    socket.addEventListener("error", () => {
      try {
        socket.close();
      } catch {}
    });
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      this.send({ topic: "phoenix", event: "heartbeat", payload: {}, ref: this.nextRef() });
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null || this.subs.size === 0) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.subs.size > 0) this.ensureConnected();
    }, delay);
  }

  private teardown() {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (typeof window !== "undefined" && this.onOnlineBound) {
      window.removeEventListener("online", this.onOnlineBound);
      this.onOnlineBound = null;
    }
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try {
        socket.close();
      } catch {}
    }
  }
}

let sharedHub: { key: string; hub: BroadcastHub } | null = null;

/** Subscribe to a Supabase Realtime broadcast channel without pulling in @supabase/supabase-js. */
export function subscribeRoomBroadcast(
  channelName: string,
  event: string,
  onMessage: (payload: unknown) => void,
  onStatus: (status: BroadcastStatus) => void,
): (() => void) | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  const cacheKey = `${url}|${anonKey}`;
  if (!sharedHub || sharedHub.key !== cacheKey) {
    sharedHub = { key: cacheKey, hub: new BroadcastHub(url, anonKey) };
  }
  return sharedHub.hub.subscribe(channelName, event, onMessage, onStatus);
}

/** Tests only. */
export function resetRealtimeHub() {
  sharedHub = null;
}
