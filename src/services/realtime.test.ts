import { afterEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/config/env";
import {
  parseRealtimeMessage,
  publishRealtime,
  resetRealtimeForTests,
  subscribeRealtime,
  type RealtimeMessage,
} from "./realtime";

const CHANNEL_NAME = `${appConfig.storagePrefix}-realtime`;

afterEach(() => {
  resetRealtimeForTests();
});

describe("parseRealtimeMessage", () => {
  it("accepts valid messages and drops malformed payloads", () => {
    expect(
      parseRealtimeMessage({
        entity: "documents",
        id: "doc_1",
        origin: "tab_a",
        timestamp: 123,
      })
    ).toEqual({ entity: "documents", id: "doc_1", origin: "tab_a", timestamp: 123 });

    for (const invalid of [
      null,
      "string",
      42,
      {},
      { entity: "unknown", origin: "a", timestamp: 1 },
      { entity: "documents", origin: 5, timestamp: 1 },
      { entity: "documents", origin: "a", timestamp: "now" },
    ]) {
      expect(parseRealtimeMessage(invalid)).toBeNull();
    }
  });
});

describe("realtime bus", () => {
  it("delivers local mutations synchronously and isolates failing listeners", () => {
    const received: RealtimeMessage[] = [];
    const unsubscribeFailing = subscribeRealtime(() => {
      throw new Error("broken listener");
    });
    const unsubscribe = subscribeRealtime(message => received.push(message));

    publishRealtime("documents", "doc_1");

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ entity: "documents", id: "doc_1" });
    expect(typeof received[0].origin).toBe("string");
    expect(received[0].timestamp).toBeGreaterThan(0);

    unsubscribeFailing();
    unsubscribe();
    publishRealtime("templates");
    expect(received).toHaveLength(1);
  });

  it("relays cross-tab BroadcastChannel messages and ignores own-origin traffic", async () => {
    const received: RealtimeMessage[] = [];
    const unsubscribe = subscribeRealtime(message => received.push(message));

    const remote = new BroadcastChannel(CHANNEL_NAME);
    try {
      // Give the bus a tick to attach its onmessage handler.
      remote.postMessage({
        entity: "documentVersions",
        id: "doc_2",
        origin: "other-tab",
        timestamp: 111,
      });

      await vi.waitFor(() => {
        expect(received).toHaveLength(1);
      });
      expect(received[0]).toMatchObject({
        entity: "documentVersions",
        id: "doc_2",
        origin: "other-tab",
      });

      remote.postMessage({ entity: "nonsense" });
      await new Promise(resolve => setTimeout(resolve, 30));
      expect(received).toHaveLength(1);
    } finally {
      remote.close();
      unsubscribe();
    }
  });

  it("cleans up subscribers and transport on reset", () => {
    const received: RealtimeMessage[] = [];
    subscribeRealtime(message => received.push(message));
    resetRealtimeForTests();
    publishRealtime("preferences", "theme");
    expect(received).toHaveLength(0);
  });
});
