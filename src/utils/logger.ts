export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: unknown;
  timestamp: number;
}

type LogSink = (entry: LogEntry) => void;

const isDev = Boolean(import.meta.env?.DEV);

let sink: LogSink | null = null;

/** Registers an optional telemetry/error-reporting sink (used by tests). */
export function setLogSink(next: LogSink | null): void {
  sink = next;
}

function emit(level: LogLevel, message: string, context?: unknown): void {
  const entry: LogEntry = { level, message, context, timestamp: Date.now() };
  if (sink) {
    try {
      sink(entry);
    } catch {
      // A broken sink must never break the app.
    }
  }
  // Production builds are silent by default; only the optional sink receives logs.
  if (!isDev) return;
  /* eslint-disable no-console */
  const consoleMethod =
    level === "debug"
      ? console.debug
      : level === "info"
        ? console.info
        : level === "warn"
          ? console.warn
          : console.error;
  if (context === undefined) consoleMethod(`[docforge] ${message}`);
  else consoleMethod(`[docforge] ${message}`, context);
  /* eslint-enable no-console */
}

/** Central application logger. No module should call console.* directly. */
export const logger = {
  debug(message: string, context?: unknown): void {
    emit("debug", message, context);
  },
  info(message: string, context?: unknown): void {
    emit("info", message, context);
  },
  warn(message: string, context?: unknown): void {
    emit("warn", message, context);
  },
  error(message: string, context?: unknown): void {
    emit("error", message, context);
  },
};
