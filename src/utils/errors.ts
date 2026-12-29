export type AppErrorCode =
  | "QUOTA_EXCEEDED"
  | "STORAGE_UNAVAILABLE"
  | "NOT_FOUND"
  | "VALIDATION"
  | "PROTECTED"
  | "TEMPLATE_INVALID"
  | "EXPORT_FAILED"
  | "UNKNOWN";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly userMessage: string;

  constructor(code: AppErrorCode, userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
    this.name = "AppError";
    this.code = code;
    this.userMessage = userMessage;
  }
}

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  inner?: unknown;
  cause?: unknown;
}

function asErrorLike(error: unknown): ErrorLike | null {
  return error && typeof error === "object" ? (error as ErrorLike) : null;
}

export function isQuotaExceededError(error: unknown): boolean {
  const candidate = asErrorLike(error);
  if (!candidate) return false;
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  if (
    name === "QuotaExceededError" ||
    candidate.code === 22 ||
    candidate.code === "QuotaExceededError" ||
    /quota/i.test(name) ||
    /quota/i.test(message)
  ) {
    return true;
  }
  if (candidate.inner && isQuotaExceededError(candidate.inner)) return true;
  if (candidate.cause && isQuotaExceededError(candidate.cause)) return true;
  return false;
}

export function isStorageUnavailableError(error: unknown): boolean {
  const candidate = asErrorLike(error);
  if (!candidate) return false;
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  return (
    name === "InvalidStateError" ||
    name === "DatabaseClosedError" ||
    name === "UnknownError" ||
    name === "MissingAPIError" ||
    /indexeddb/i.test(message) ||
    /database is closed/i.test(message)
  );
}

/**
 * Maps low-level storage failures to typed, user-facing errors.
 * Existing AppErrors are passed through unchanged.
 */
export function toStorageError(error: unknown, fallbackMessage: string): AppError {
  if (error instanceof AppError) return error;
  if (isQuotaExceededError(error)) {
    return new AppError(
      "QUOTA_EXCEEDED",
      "Browser storage is full. Delete old documents or free up disk space, then try again.",
      { cause: error }
    );
  }
  if (isStorageUnavailableError(error)) {
    return new AppError(
      "STORAGE_UNAVAILABLE",
      "Local storage is unavailable. Check that IndexedDB is enabled for this browser and try again.",
      { cause: error }
    );
  }
  return new AppError("UNKNOWN", fallbackMessage, { cause: error });
}

export function getUserErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AppError) return error.userMessage;
  return fallback;
}
