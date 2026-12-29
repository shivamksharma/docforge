const DEFAULT_APP_NAME = "docforge";
const DEFAULT_STORAGE_PREFIX = "docforge";

function readEnv(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

export const appConfig = {
  name: readEnv(import.meta.env.VITE_APP_NAME, DEFAULT_APP_NAME),
  storagePrefix: readEnv(
    import.meta.env.VITE_STORAGE_PREFIX,
    DEFAULT_STORAGE_PREFIX
  ),
} as const;
