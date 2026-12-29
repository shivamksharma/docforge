let fallbackCounter = 0;

/**
 * Generates a unique identifier. Uses crypto.randomUUID when available and
 * falls back to a timestamp + counter mix for older/insecure contexts.
 */
export function createId(prefix: string): string {
  const cryptoApi = globalThis.crypto as
    | { randomUUID?: () => string; getRandomValues?: (array: Uint8Array) => Uint8Array }
    | undefined;

  if (cryptoApi?.randomUUID) {
    return `${prefix}_${cryptoApi.randomUUID()}`;
  }

  fallbackCounter += 1;
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${fallbackCounter.toString(36)}_${random}`;
}
