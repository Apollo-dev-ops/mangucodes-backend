import { describe, expect, it } from "vitest";
import {
  CATEGORY_MESSAGES,
  categoryForTrpcCode,
  isRetryableCategory,
  isRetryableError,
  isRetryableHttpStatus,
  looksTechnical,
  readErrorFacts,
  type ErrorCategory,
} from "../shared/errors";
import {
  errorShapeWithTaxonomy,
  requestIdForError,
  sanitizeTrpcMessage,
  tagErrorWithRequestId,
} from "../server/_core/safeErrors";

const CATEGORIES = Object.keys(CATEGORY_MESSAGES) as ErrorCategory[];

function retryForStatus(status: number | null | undefined): boolean {
  return isRetryableHttpStatus(status);
}

describe("shared error taxonomy", () => {
  it("gives every category a specific, human message", () => {
    for (const category of CATEGORIES) {
      const message = CATEGORY_MESSAGES[category];
      expect(message.length).toBeGreaterThan(20);
      expect(looksTechnical(message)).toBe(false);
      expect(message).not.toMatch(/HTTP|status code|reference:/i);
    }
  });

  it("does not reuse one generic message for the specific categories", () => {
    const generic = CATEGORY_MESSAGES.unexpected;
    for (const category of CATEGORIES.filter((value) => value !== "unexpected")) {
      expect(CATEGORY_MESSAGES[category]).not.toBe(generic);
    }
  });

  it("maps every tRPC code to a category", () => {
    expect(categoryForTrpcCode("UNAUTHORIZED")).toBe("auth");
    expect(categoryForTrpcCode("FORBIDDEN")).toBe("permission");
    expect(categoryForTrpcCode("NOT_FOUND")).toBe("not_found");
    expect(categoryForTrpcCode("BAD_REQUEST")).toBe("validation");
    expect(categoryForTrpcCode("VALIDATION_ERROR")).toBe("validation");
    expect(categoryForTrpcCode("TOO_MANY_REQUESTS")).toBe("rate_limit");
    expect(categoryForTrpcCode("TIMEOUT")).toBe("timeout");
    expect(categoryForTrpcCode("PAYLOAD_TOO_LARGE")).toBe("upload");
    expect(categoryForTrpcCode("INTERNAL_SERVER_ERROR")).toBe("unexpected");
    expect(categoryForTrpcCode("SOMETHING_NEW")).toBe("unexpected");
  });
});

describe("retry policy", () => {
  it("retries only answers that can change on a second try", () => {
    expect(retryForStatus(0)).toBe(true);
    expect(retryForStatus(408)).toBe(true);
    expect(retryForStatus(425)).toBe(true);
    expect(retryForStatus(429)).toBe(true);
    expect(retryForStatus(500)).toBe(true);
    expect(retryForStatus(503)).toBe(true);
    expect(retryForStatus(504)).toBe(true);
  });

  it("never retries a request that the server rejected", () => {
    for (const status of [400, 401, 403, 404, 409, 413, 422]) {
      expect(retryForStatus(status)).toBe(false);
    }
    expect(retryForStatus(undefined)).toBe(false);
  });

  it("marks transient categories as retryable and user mistakes as not", () => {
    expect(isRetryableCategory("network")).toBe(true);
    expect(isRetryableCategory("server")).toBe(true);
    expect(isRetryableCategory("timeout")).toBe(true);
    expect(isRetryableCategory("rate_limit")).toBe(false);
    expect(isRetryableCategory("validation")).toBe(false);
    expect(isRetryableCategory("auth")).toBe(false);
  });

  it("reads the retry rule from a tRPC client error", () => {
    const tooMany = { message: "Too many requests", data: { code: "TOO_MANY_REQUESTS", httpStatus: 429 } };
    const badInput = { message: "Bad input", data: { code: "BAD_REQUEST", httpStatus: 400 } };
    const missing = { message: "Nope", data: { code: "NOT_FOUND", httpStatus: 404 } };
    expect(isRetryableError(tooMany)).toBe(true);
    expect(isRetryableError(badInput)).toBe(false);
    expect(isRetryableError(missing)).toBe(false);
  });

  it("retries a lost connection but not an HTTP error", () => {
    expect(isRetryableError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRetryableError({ message: "Server had a problem", status: 503 })).toBe(true);
    expect(isRetryableError({ message: "Check the details", status: 400 })).toBe(false);
    expect(isRetryableError({ message: "Offline", status: 0 })).toBe(true);
  });
});

describe("error facts", () => {
  it("carries the correlation ID and category from the server", () => {
    const facts = readErrorFacts({
      message: "This course could not be found.",
      data: { code: "NOT_FOUND", httpStatus: 404, requestId: "rid-123", category: "not_found", retryable: false },
    });
    expect(facts.message).toBe("This course could not be found.");
    expect(facts.category).toBe("not_found");
    expect(facts.requestId).toBe("rid-123");
    expect(facts.retryable).toBe(false);
    expect(facts.status).toBe(404);
  });

  it("replaces a technical message with the category message", () => {
    const facts = readErrorFacts({ message: 'select * from "users" where id = $1', data: { code: "INTERNAL_SERVER_ERROR" } });
    expect(facts.message).toBe(CATEGORY_MESSAGES.unexpected);
    expect(facts.message).not.toContain("select");
  });

  it("uses the screen fallback when the error has no message", () => {
    expect(readErrorFacts({}, "This deck is missing or private.").message).toBe("This deck is missing or private.");
  });
});

describe("server error shape", () => {
  it("tags an error and exposes the ID to the client", () => {
    const shape: { message: string; data: Record<string, unknown> } = {
      message: "raw",
      data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500, stack: "at x" },
    };
    const error = { code: "INTERNAL_SERVER_ERROR", message: "connection to postgres failed" };
    tagErrorWithRequestId(error, "rid-9");
    expect(requestIdForError(error)).toBe("rid-9");

    const out = errorShapeWithTaxonomy(shape, error);
    expect(out.data.requestId).toBe("rid-9");
    expect(out.data.category).toBe("unexpected");
    expect(out.data.retryable).toBe(true);
    expect(out.message).toBe(CATEGORY_MESSAGES.unexpected);
    expect(out.message).not.toContain("postgres");
  });

  it("keeps a clean message and marks a 4xx answer as not retryable", () => {
    const out = errorShapeWithTaxonomy(
      { message: "raw", data: { code: "FORBIDDEN", httpStatus: 403 } as Record<string, unknown> },
      { code: "FORBIDDEN", message: "Verify your email before this action." },
    );
    expect(out.message).toBe("Verify your email before this action.");
    expect(out.data.retryable).toBe(false);
    expect(out.data.requestId).toBeNull();
  });

  it("sanitizes a leaked SQL message", () => {
    expect(sanitizeTrpcMessage("BAD_REQUEST", "syntax error at or near select")).toBe(CATEGORY_MESSAGES.validation);
  });
});
