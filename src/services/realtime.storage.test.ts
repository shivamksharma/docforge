// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "@/config/env";
import {
  publishRealtime,
  resetRealtimeForTests,
  subscribeRealtime,
  type RealtimeMessage,
} from "./realtime";

const STORAGE_KEY = `${appConfig.storagePrefix}:realtime-event`;

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("BroadcastChannel", undefined);
  resetRealtimeForTests();
});

afterEach(() => {
  resetRealtimeForTests();
  vi.unstubAllGlobals();
});

function dispatchStorage(newValue: string | null, key = STORAGE_KEY) {
  window.dispatchEvent(
    new StorageEvent("storage", {
      key,
      newValue,
      oldValue: null,
      storageArea: window.localStorage,
    })
  );
}

describe("realtime storage-event fallback", () => {
  it("delivers valid storage events from other tabs", () => {
    const received: RealtimeMessage[] = [];
    const unsubscribe = subscribeRealtime(message => received.push(message));

    dispatchStorage(
      JSON.stringify({
        entity: "templates",
        id: "tpl_1",
        origin: "other-tab",
        timestamp: 99,
      })
    );

    expect(received).toEqual([
      { entity: "templates", id: "tpl_1", origin: "other-tab", timestamp: 99 },
    ]);
    unsubscribe();
  });

  it("ignores unrelated keys, cleared values, and malformed payloads", () => {
    const received: RealtimeMessage[] = [];
    const unsubscribe = subscribeRealtime(message => received.push(message));

    dispatchStorage(
      JSON.stringify({ entity: "templates", origin: "other", timestamp: 1 }),
      "unrelated"
    );
    dispatchStorage(null);
    dispatchStorage("{broken json");
    dispatchStorage(JSON.stringify({ entity: "documents", origin: "other", timestamp: "x" }));

    expect(received).toHaveLength(0);
    unsubscribe();
  });

  it("publishes via localStorage when BroadcastChannel is unavailable", () => {
    const received: RealtimeMessage[] = [];
    const unsubscribe = subscribeRealtime(message => received.push(message));

    publishRealtime("preferences", "theme");

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      entity: "preferences",
      id: "theme",
    });
    const stored = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? "null"
    ) as RealtimeMessage;
    expect(stored).toMatchObject({ entity: "preferences", id: "theme" });
    expect(stored.origin).toBe(received[0].origin);
    unsubscribe();
  });
});
