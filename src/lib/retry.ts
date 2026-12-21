/**
 * Transient model rate limits on the Gemini free tier (15 requests/minute per model).
 *
 * Omega's own retry wrapper classifies any 429 whose body contains "exceeded your current quota"
 * as a spent quota, which matches Gemini's per-minute 429 wording. Both the crew provider and the
 * Tirion child subprocess therefore wait out per-minute limits here, with a bounded backoff, and
 * only give up on a failure that is not a rate limit or names a daily quota.
 */

export const MAX_RATE_LIMIT_RETRIES = 5;

const RATE_LIMIT = /RESOURCE_EXHAUSTED|(?:^|[^0-9])429(?:[^0-9]|$)|rate[ _-]?limit|too many requests|exceeded your current quota/i;
const DAILY_QUOTA = /per\s+day|perday|per[ _-]day|requests?[ _-]?per[ _-]?day|daily\s+(?:limit|quota)/i;

export function isRateLimitText(text: string): boolean {
  return RATE_LIMIT.test(text);
}

export function isDailyQuotaText(text: string): boolean {
  return DAILY_QUOTA.test(text);
}

/** The wait a vendor message asks for, if it names one. */
export function retryAfterMsFromText(text: string): number | undefined {
  const ms = /retry in (\d+(?:\.\d+)?)\s*ms/i.exec(text);
  if (ms) return Math.min(65_000, Math.ceil(Number(ms[1])));
  const seconds = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(text);
  if (seconds) return Math.min(65_000, Math.ceil(Number(seconds[1]) * 1000));
  const after = /retry[- ]after[:= ]+(\d+(?:\.\d+)?)\s*(ms|s)?/i.exec(text);
  if (after) {
    const n = Number(after[1]);
    return Math.min(65_000, Math.ceil(after[2]?.toLowerCase() === "ms" ? n : n * 1000));
  }
  return undefined;
}

const BACKOFF_MS = [2_000, 5_000, 15_000, 30_000, 60_000];

/** Wait before retry number `attempt` (0-based): at least the exponential step, at least what the vendor asked, capped at 65 s. */
export function rateLimitWaitMs(text: string, attempt: number): number {
  const step = BACKOFF_MS[Math.min(Math.max(0, attempt), BACKOFF_MS.length - 1)] ?? 60_000;
  return Math.min(65_000, Math.max(step, retryAfterMsFromText(text) ?? 0));
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
