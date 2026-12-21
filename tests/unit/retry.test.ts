import { test } from "node:test";
import assert from "node:assert/strict";
import { isDailyQuotaText, isRateLimitText, rateLimitWaitMs, retryAfterMsFromText } from "../../src/lib/retry.ts";

test("recognises Gemini per-minute 429 bodies as rate limits, not daily quotas", () => {
  const body = `429 [{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 15, model: gemini-3.5-flash-lite, description: Generate content requests per minute limit exceeded on Free Tier.\nPlease retry in 747.377794ms.","status":"RESOURCE_EXHAUSTED"}}]`;
  assert.equal(isRateLimitText(body), true);
  assert.equal(isDailyQuotaText(body), false);
});

test("recognises a daily quota and a non-rate-limit failure", () => {
  assert.equal(isDailyQuotaText('"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"'), true);
  assert.equal(isDailyQuotaText("You have reached your daily limit"), true);
  assert.equal(isRateLimitText("Choose primary credentials in this Provider profile's Authentication settings"), false);
  assert.equal(isRateLimitText("HTTP 500 internal error"), false);
});

test("reads the wait a vendor asks for and never waits below the exponential step", () => {
  assert.equal(retryAfterMsFromText("Please retry in 747.377794ms."), 748);
  assert.equal(retryAfterMsFromText('{"retryDelay":"12s"}'), 12000);
  assert.equal(retryAfterMsFromText("no hint"), undefined);
  assert.equal(rateLimitWaitMs("retry in 100ms", 0), 2000);
  assert.equal(rateLimitWaitMs("retry in 100ms", 1), 5000);
  assert.equal(rateLimitWaitMs('"retryDelay":"12s"', 0), 12000);
  assert.equal(rateLimitWaitMs("retry in 999999ms", 0), 65000);
});
