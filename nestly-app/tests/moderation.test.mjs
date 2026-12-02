import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_HIDE_THRESHOLD,
  BURST_LIMIT,
  BURST_WINDOW_MS,
  DUPLICATE_WINDOW_MS,
  MAX_POST_LENGTH,
  POST_COOLDOWN_MS,
  REPLY_COOLDOWN_MS,
  applyPostReport,
  checkRateLimit,
  countUrls,
  isPostHidden,
  normalizeContent,
  validatePostContent,
  validateReplyContent,
} from "../src/utils/moderation.js";

test("allows genuine neighbourhood posts including short updates and 1-2 helpful links", () => {
  const now = 1_700_000_000_000;

  assert.equal(validatePostContent("Water supply is back in B-Wing!", [], now).valid, true);
  assert.equal(
    validatePostContent("Selling my wooden study table for ₹2500. DM or call.", [], now).valid,
    true
  );
  assert.equal(
    validatePostContent(
      "Here is the municipality water schedule: https://example.com/schedule and map https://maps.google.com/?q=1",
      [],
      now
    ).valid,
    true
  );
});

test("blocks empty, oversized, repeated-char, link-flood, and scam spam posts", () => {
  const now = 1_700_000_000_000;

  assert.equal(validatePostContent("   \n\t ", [], now).reason, "empty");
  assert.equal(validatePostContent(null, [], now).reason, "empty");

  const tooLong = "a ".repeat(MAX_POST_LENGTH);
  assert.equal(validatePostContent(tooLong, [], now).reason, "too_long");

  assert.equal(
    validatePostContent("Join now!!!!!!!!!! best offer", [], now).reason,
    "repeated_chars"
  );

  assert.equal(
    validatePostContent(
      "Visit https://a.com https://b.com https://c.com for deals",
      [],
      now
    ).reason,
    "too_many_links"
  );
  assert.equal(countUrls("Check www.a.com and bit.ly/xyz"), 2);

  assert.equal(
    validatePostContent("Huge crypto giveaway! Click here to claim", [], now).reason,
    "spam_phrase"
  );
});

test("blocks duplicate posts within DUPLICATE_WINDOW_MS (case/whitespace insensitive) and allows after window", () => {
  const now = 1_700_000_000_000;
  const recent = [
    {
      timestamp: now - 60_000,
      normalizedContent: normalizeContent("Plumber needed urgently in Block C"),
    },
  ];

  const dup = validatePostContent("  plumber   NEEDED urgently in block c  ", recent, now);
  assert.equal(dup.valid, false);
  assert.equal(dup.reason, "duplicate");

  const afterWindow = validatePostContent(
    "Plumber needed urgently in Block C",
    recent,
    now + DUPLICATE_WINDOW_MS + 1000
  );
  assert.equal(afterWindow.valid, true);
});

test("enforces post rate limit cooldown and burst cap while allowing normal pacing", () => {
  const now = 1_700_000_000_000;

  // Empty history -> allowed
  assert.equal(checkRateLimit([], now).allowed, true);

  // Within 30s cooldown -> blocked
  const cooldownRes = checkRateLimit([now - 10_000], now);
  assert.equal(cooldownRes.allowed, false);
  assert.equal(cooldownRes.reason, "cooldown");
  assert.equal(cooldownRes.retryAfterSeconds, 20);

  // Just past cooldown -> allowed
  assert.equal(checkRateLimit([now - POST_COOLDOWN_MS], now).allowed, true);

  // Burst limit (5 posts in 10 minutes, spaced by >30s) -> 6th blocked
  const burstTimestamps = Array.from(
    { length: BURST_LIMIT },
    (_, i) => now - (BURST_LIMIT - i) * 60_000
  );
  const burstRes = checkRateLimit(burstTimestamps, now);
  assert.equal(burstRes.allowed, false);
  assert.equal(burstRes.reason, "burst_limit");
  assert.ok(burstRes.retryAfterSeconds > 0);

  // Once oldest falls outside BURST_WINDOW_MS -> allowed
  const expiredTimestamps = [now - BURST_WINDOW_MS - 5000, ...burstTimestamps.slice(1)];
  assert.equal(checkRateLimit(expiredTimestamps, now).allowed, true);
});

test("validates replies for cooldown, duplicates, and spam links", () => {
  const now = 1_700_000_000_000;

  assert.equal(validateReplyContent("Thanks for sharing!", [], now).valid, true);

  const tooFast = validateReplyContent(
    "Another reply",
    [{ timestamp: now - (REPLY_COOLDOWN_MS - 1000), content: "First reply" }],
    now
  );
  assert.equal(tooFast.valid, false);
  assert.equal(tooFast.reason, "cooldown");

  const dupReply = validateReplyContent(
    "Same reply",
    [{ timestamp: now - 10_000, content: "  same   reply " }],
    now
  );
  assert.equal(dupReply.valid, false);
  assert.equal(dupReply.reason, "duplicate");

  const spamReply = validateReplyContent(
    "https://a.com https://b.com https://c.com",
    [],
    now
  );
  assert.equal(spamReply.valid, false);
  assert.equal(spamReply.reason, "too_many_links");
});

test("post reporting prevents duplicate reports per user and auto-hides at threshold", () => {
  let reportsMap = {};
  const post = { id: "post-123", content: "Unwanted spam" };

  // Initially visible
  assert.equal(isPostHidden(post, reportsMap, "user-1"), false);

  // 1st report: hidden for reporter (user-1), still visible to user-2
  const r1 = applyPostReport(reportsMap, post.id, "user-1", "Spam or Advertising");
  reportsMap = r1.nextReportsMap;
  assert.equal(r1.alreadyReported, false);
  assert.equal(r1.autoHidden, false);
  assert.equal(r1.reportCount, 1);
  assert.equal(isPostHidden(post, reportsMap, "user-1"), true);
  assert.equal(isPostHidden(post, reportsMap, "user-2"), false);

  // Duplicate report by user-1 is ignored
  const dup = applyPostReport(reportsMap, post.id, "user-1", "Spam or Advertising");
  assert.equal(dup.alreadyReported, true);
  assert.equal(dup.reportCount, 1);

  // 2nd report
  const r2 = applyPostReport(reportsMap, post.id, "user-2", "Scam or Suspicious Link");
  reportsMap = r2.nextReportsMap;
  assert.equal(r2.autoHidden, false);
  assert.equal(isPostHidden(post, reportsMap, "user-3"), false);

  // 3rd report reaches AUTO_HIDE_THRESHOLD -> hidden for everyone
  const r3 = applyPostReport(reportsMap, post.id, "user-3", "Spam or Advertising");
  reportsMap = r3.nextReportsMap;
  assert.equal(r3.reportCount, AUTO_HIDE_THRESHOLD);
  assert.equal(r3.autoHidden, true);
  assert.equal(isPostHidden(post, reportsMap, "user-4"), true);
  assert.equal(isPostHidden(post, reportsMap, null), true);

  // Server-flagged is_hidden post is always hidden
  assert.equal(isPostHidden({ id: "post-999", is_hidden: true }, {}, "user-4"), true);

  // Server report_count >= AUTO_HIDE_THRESHOLD hides even with null reportsMap
  assert.equal(isPostHidden({ id: "post-998", report_count: AUTO_HIDE_THRESHOLD }, null, "user-4"), true);
  assert.equal(isPostHidden(null, {}, "user-4"), true);

  // Missing postId or reporterId is a safe no-op
  const noop = applyPostReport({}, null, "user-1", "Other");
  assert.equal(noop.alreadyReported, false);
  assert.equal(noop.reportCount, 0);
});

test("catches delimiter-separated URL floods and repeated Unicode emojis", () => {
  const now = 1_700_000_000_000;

  assert.equal(countUrls("https://www.example.com/path?a=1&b=2"), 1);
  assert.equal(countUrls("https://a.com,https://b.com,https://c.com"), 3);
  assert.equal(
    validatePostContent("Check https://a.com;https://b.com;https://c.com", [], now).reason,
    "too_many_links"
  );
  assert.equal(
    validatePostContent("Hot deal 🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥", [], now).reason,
    "repeated_chars"
  );
});
