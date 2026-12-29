import { liveQuery } from "dexie";
import { appConfig } from "@/config/env";
import { createId } from "@/utils/id";

export type RealtimeEntity =
  | "documents"
  | "documentVersions"
  | "templates"
  | "preferences"
  | "publicTemplates";

export interface RealtimeMessage {
  entity: RealtimeEntity;
  id?: string;
  origin: string;
  timestamp: number;
}

type RealtimeListener = (message: RealtimeMessage) => void;

const CHANNEL_NAME = `${appConfig.storagePrefix}-realtime`;
const STORAGE_KEY = `${appConfig.storagePrefix}:realtime-event`;
const ORIGIN = createId("tab");
/** Dexie liveQuery already propagates most cross-tab changes; skip redundant refreshes. */
const LIVE_QUERY_DEDUPE_MS = 150;
const BUS_REFRESH_DELAY_MS = 30;

const listeners = new Set<RealtimeListener>();
let channel: BroadcastChannel | null = null;
let transportInitialized = false;

function hasWindow(): boolean {
  return typeof window !== "undefined";
}

export function parseRealtimeMessage(value: unknown): RealtimeMessage | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const entity = candidate.entity;
  if (
    entity !== "documents" &&
    entity !== "documentVersions" &&
    entity !== "templates" &&
    entity !== "preferences" &&
    entity !== "publicTemplates"
  ) {
    return null;
  }
  if (typeof candidate.origin !== "string") return null;
  if (typeof candidate.timestamp !== "number") return null;
  return {
    entity,
    id: typeof candidate.id === "string" ? candidate.id : undefined,
    origin: candidate.origin,
    timestamp: candidate.timestamp,
  };
}

function deliver(message: RealtimeMessage): void {
  listeners.forEach(listener => {
    try {
      listener(message);
    } catch {
      // Listener failures must not break other subscribers.
    }
  });
}

function handleStorageEvent(event: StorageEvent): void {
  if (channel) return; // BroadcastChannel is the primary transport.
  if (event.key !== STORAGE_KEY || !event.newValue) return;
  try {
    const message = parseRealtimeMessage(JSON.parse(event.newValue));
    if (message && message.origin !== ORIGIN) deliver(message);
  } catch {
    // Ignore malformed pings.
  }
}

function ensureTransport(): void {
  if (transportInitialized) return;
  transportInitialized = true;

  const BroadcastChannelCtor = (
    globalThis as { BroadcastChannel?: typeof BroadcastChannel }
  ).BroadcastChannel;

  if (typeof BroadcastChannelCtor === "function") {
    try {
      channel = new BroadcastChannelCtor(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent) => {
        const message = parseRealtimeMessage(event.data);
        if (message && message.origin !== ORIGIN) deliver(message);
      };
      // Node's BroadcastChannel keeps the event loop alive without unref().
      (channel as unknown as { unref?: () => void }).unref?.();
    } catch {
      channel = null;
    }
  }

  if (hasWindow()) {
    window.addEventListener("storage", handleStorageEvent);
  }
}

/** Subscribes to mutation pings from this tab and other open tabs. */
export function subscribeRealtime(listener: RealtimeListener): () => void {
  ensureTransport();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Announces a committed mutation to local and cross-tab subscribers. */
export function publishRealtime(entity: RealtimeEntity, id?: string): void {
  ensureTransport();
  const message: RealtimeMessage = {
    entity,
    id,
    origin: ORIGIN,
    timestamp: Date.now(),
  };
  deliver(message);

  if (channel) {
    try {
      channel.postMessage(message);
      return;
    } catch {
      channel = null;
    }
  }

  if (hasWindow()) {
    try {
      // storage events are the cross-tab fallback when BroadcastChannel is unavailable.
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(message));
    } catch {
      // Storage is optional; Dexie liveQuery remains the primary local source.
    }
  }
}

export interface RepositoryQueryOptions<T> {
  query: () => Promise<T>;
  entities: readonly RealtimeEntity[];
  onValue: (value: T) => void;
  onError?: (error: unknown) => void;
}

/**
 * Bridges a Dexie liveQuery with the realtime bus. Local and cross-tab writes
 * refresh the query without polling or manual invalidation.
 */
export function observeRepositoryQuery<T>(
  options: RepositoryQueryOptions<T>
): () => void {
  const { query, entities, onValue, onError } = options;
  ensureTransport();
  let active = true;
  let lastLiveEmission = 0;
  let pendingBusRefresh: ReturnType<typeof setTimeout> | null = null;

  const runQuery = async (): Promise<void> => {
    try {
      const value = await query();
      if (active) onValue(value);
    } catch (error) {
      if (active) onError?.(error);
    }
  };

  let subscription: { unsubscribe: () => void } | null = null;
  try {
    subscription = liveQuery(query).subscribe({
      next: value => {
        if (!active) return;
        lastLiveEmission = Date.now();
        onValue(value);
      },
      error: error => {
        if (active) onError?.(error);
      },
    });
  } catch (error) {
    if (active) onError?.(error);
  }

  const unsubscribeBus = subscribeRealtime(message => {
    if (!entities.includes(message.entity)) return;
    if (Date.now() - lastLiveEmission < LIVE_QUERY_DEDUPE_MS) return;
    if (pendingBusRefresh) return;
    pendingBusRefresh = setTimeout(() => {
      pendingBusRefresh = null;
      if (active && Date.now() - lastLiveEmission >= LIVE_QUERY_DEDUPE_MS) {
        void runQuery();
      }
    }, BUS_REFRESH_DELAY_MS);
  });

  return () => {
    active = false;
    if (pendingBusRefresh) clearTimeout(pendingBusRefresh);
    unsubscribeBus();
    subscription?.unsubscribe();
  };
}

/** Test helper: closes the transport so each test starts cleanly. */
export function resetRealtimeForTests(): void {
  listeners.clear();
  if (channel) {
    try {
      channel.close();
    } catch {
      // Ignore close failures.
    }
    channel = null;
  }
  if (hasWindow()) {
    window.removeEventListener("storage", handleStorageEvent);
  }
  transportInitialized = false;
}
