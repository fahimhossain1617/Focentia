export interface OcrClientError {
  code: string;
  message: string;
  status: number;
  retryable?: boolean;
}

const CLIENT_MAX_AUTO_RETRIES = 2; // 1 initial attempt + 2 silent retries = 3 total
const CLIENT_TIMEOUT_MS = 70_000;

export function isClientRetryableError(status: number, code: string): boolean {
  if (status === 400 || status === 401 || status === 403 || status === 413) return false;
  if (code === "INVALID_IMAGE" || code === "IMAGE_TOO_LARGE") return false;
  if (code === "OCR_NOT_CONFIGURED" || code === "OCR_DENSE_TRUNCATED") return false;
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status < 600);
}

export function computeClientRetryDelayMs(retryIndex: number, rand = Math.random): number {
  const base = retryIndex === 1 ? 800 : 1800;
  const jitter = Math.round(base * 0.2 * (rand() * 2 - 1));
  return Math.max(300, base + jitter);
}

/**
 * Produces strictly user-friendly, bilingual error messages.
 * NEVER exposes environment variable names, stack traces, or internal server details.
 */
export function buildFriendlyOcrError(
  status: number,
  code: string,
  lang: "en" | "bn"
): string {
  if (status === 429 || code === "RATE_LIMITED") {
    return lang === "bn"
      ? "সার্ভার এখন একটু ব্যস্ত। কিছুক্ষণ পর আবার চেষ্টা করুন।"
      : "The service is a bit busy right now. Please try again in a moment.";
  }
  if (code === "IMAGE_TOO_LARGE" || status === 413) {
    return lang === "bn"
      ? "ছবিটি অনেক বড়। একটু ছোট ছবি দিয়ে আবার চেষ্টা করুন।"
      : "This photo is too large. Please try again with a smaller image.";
  }
  if (code === "NETWORK_ERROR" || code === "OCR_TIMEOUT" || status === 0 || status === 504) {
    return lang === "bn"
      ? "ইন্টারনেট সংযোগে সমস্যা হয়েছে। নেটওয়ার্ক ঠিক হলে আবার চেষ্টা করুন।"
      : "Connection interrupted. Please check your internet and try again.";
  }
  if (code === "OCR_NOT_CONFIGURED" || code === "HIGH_DEMAND" || status === 503) {
    return lang === "bn"
      ? "রূপান্তর সেবা সাময়িকভাবে অনুপলব্ধ। একটু পর আবার চেষ্টা করুন।"
      : "Conversion service is temporarily unavailable. Please try again shortly.";
  }
  return lang === "bn"
    ? "পৃষ্ঠাটি রূপান্তর করা যায়নি। আবার চেষ্টা করুন।"
    : "Could not convert this page right now. Please try again.";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithSilentRetry<T>(
  url: string,
  body: Record<string, unknown>,
  lang: "en" | "bn",
  options?: {
    maxRetries?: number;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    sleepImpl?: (ms: number) => Promise<void>;
  }
): Promise<T> {
  const maxRetries = options?.maxRetries ?? CLIENT_MAX_AUTO_RETRIES;
  const timeoutMs = options?.timeoutMs ?? CLIENT_TIMEOUT_MS;
  const fetchFn = options?.fetchImpl ?? fetch;
  const sleepFn = options?.sleepImpl ?? sleep;

  let lastErr: OcrClientError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const res = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller?.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as T & {
        error?: string;
        code?: string;
      };

      if (res.ok) {
        return payload;
      }

      const code = typeof payload.code === "string" && payload.code ? payload.code : "OCR_ERROR";
      const retryable = isClientRetryableError(res.status, code);
      lastErr = {
        code,
        status: res.status,
        retryable,
        message: buildFriendlyOcrError(res.status, code, lang),
      };

      if (!retryable || attempt >= maxRetries) {
        throw lastErr;
      }
    } catch (err: unknown) {
      if (err && typeof err === "object" && "code" in err && "status" in err && "message" in err) {
        const typed = err as OcrClientError;
        if (!typed.retryable || attempt >= maxRetries) {
          throw typed;
        }
        lastErr = typed;
      } else {
        const isAbort =
          err instanceof Error && (err.name === "AbortError" || /abort|timeout/i.test(err.message));
        const code = isAbort ? "OCR_TIMEOUT" : "NETWORK_ERROR";
        const status = isAbort ? 504 : 0;
        lastErr = {
          code,
          status,
          retryable: true,
          message: buildFriendlyOcrError(status, code, lang),
        };
        if (attempt >= maxRetries) {
          throw lastErr;
        }
      }
    } finally {
      if (timer) clearTimeout(timer);
    }

    await sleepFn(computeClientRetryDelayMs(attempt + 1));
  }

  throw (
    lastErr || {
      code: "OCR_ERROR",
      status: 500,
      retryable: true,
      message: buildFriendlyOcrError(500, "OCR_ERROR", lang),
    }
  );
}
