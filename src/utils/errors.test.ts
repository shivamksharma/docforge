import { describe, expect, it } from "vitest";
import {
  AppError,
  getUserErrorMessage,
  isQuotaExceededError,
  isStorageUnavailableError,
  toStorageError,
} from "./errors";

describe("AppError", () => {
  it("stores code, user message, and cause", () => {
    const cause = new Error("root cause");
    const error = new AppError("VALIDATION", "Friendly message", { cause });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("AppError");
    expect(error.code).toBe("VALIDATION");
    expect(error.userMessage).toBe("Friendly message");
    expect(error.message).toBe("Friendly message");
    expect(error.cause).toBe(cause);
  });
});

describe("isQuotaExceededError", () => {
  it("recognises quota errors by name, code, or message", () => {
    expect(
      isQuotaExceededError(new DOMException("full", "QuotaExceededError"))
    ).toBe(true);
    expect(isQuotaExceededError({ name: "QuotaExceededError" })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: "QuotaExceededError" })).toBe(true);
    expect(isQuotaExceededError({ name: "CustomQuotaIssue" })).toBe(true);
    expect(
      isQuotaExceededError({ message: "The quota has been exceeded." })
    ).toBe(true);
  });

  it("follows nested inner and cause errors", () => {
    expect(
      isQuotaExceededError({
        name: "UnknownError",
        inner: { name: "QuotaExceededError" },
      })
    ).toBe(true);
    expect(
      isQuotaExceededError({
        name: "TransactionError",
        cause: { message: "storage quota reached" },
      })
    ).toBe(true);
  });

  it("returns false for unrelated values", () => {
    expect(isQuotaExceededError(null)).toBe(false);
    expect(isQuotaExceededError(undefined)).toBe(false);
    expect(isQuotaExceededError("quota")).toBe(false);
    expect(isQuotaExceededError(new Error("network failed"))).toBe(false);
    expect(isQuotaExceededError({ name: "AbortError", code: 20 })).toBe(false);
  });
});

describe("isStorageUnavailableError", () => {
  it("recognises unavailable-storage names and messages", () => {
    for (const name of [
      "InvalidStateError",
      "DatabaseClosedError",
      "UnknownError",
      "MissingAPIError",
    ]) {
      expect(isStorageUnavailableError({ name })).toBe(true);
    }
    expect(isStorageUnavailableError({ message: "IndexedDB is blocked" })).toBe(
      true
    );
    expect(isStorageUnavailableError({ message: "Database is closed" })).toBe(
      true
    );
  });

  it("returns false for unrelated values", () => {
    expect(isStorageUnavailableError(null)).toBe(false);
    expect(isStorageUnavailableError("DatabaseClosedError")).toBe(false);
    expect(isStorageUnavailableError(new Error("validation failed"))).toBe(
      false
    );
  });
});

describe("toStorageError", () => {
  const fallback = "Could not save changes.";

  it("passes existing AppErrors through unchanged", () => {
    const existing = new AppError("PROTECTED", "Protected");
    expect(toStorageError(existing, fallback)).toBe(existing);
  });

  it("maps quota errors to QUOTA_EXCEEDED", () => {
    const mapped = toStorageError(
      new DOMException("full", "QuotaExceededError"),
      fallback
    );
    expect(mapped).toBeInstanceOf(AppError);
    expect(mapped.code).toBe("QUOTA_EXCEEDED");
    expect(mapped.userMessage).toContain("Browser storage is full");
    expect(mapped.cause).toBeInstanceOf(DOMException);
  });

  it("maps unavailable storage to STORAGE_UNAVAILABLE", () => {
    const cause = new Error("IndexedDB connection failed");
    const mapped = toStorageError(cause, fallback);
    expect(mapped.code).toBe("STORAGE_UNAVAILABLE");
    expect(mapped.userMessage).toContain("Local storage is unavailable");
    expect(mapped.cause).toBe(cause);
  });

  it("falls back to UNKNOWN with the supplied message", () => {
    const cause = new Error("boom");
    const mapped = toStorageError(cause, fallback);
    expect(mapped.code).toBe("UNKNOWN");
    expect(mapped.userMessage).toBe(fallback);
    expect(mapped.cause).toBe(cause);
  });
});

describe("getUserErrorMessage", () => {
  it("returns the user message for AppErrors", () => {
    expect(
      getUserErrorMessage(new AppError("NOT_FOUND", "Missing"), "Fallback")
    ).toBe("Missing");
  });

  it("returns the fallback for other errors and non-errors", () => {
    expect(getUserErrorMessage(new Error("raw message"), "Fallback")).toBe(
      "Fallback"
    );
    expect(getUserErrorMessage("raw string", "Fallback")).toBe("Fallback");
    expect(getUserErrorMessage(null, "Fallback")).toBe("Fallback");
  });
});
