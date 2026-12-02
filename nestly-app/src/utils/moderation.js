export const AUTO_HIDE_THRESHOLD = 3;
export const POST_COOLDOWN_MS = 30 * 1000; // 30 seconds between posts
export const BURST_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const BURST_LIMIT = 5; // max 5 posts per 10 minutes
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const REPLY_COOLDOWN_MS = 5 * 1000; // 5 seconds between replies
export const REPLY_DUPLICATE_WINDOW_MS = 60 * 1000; // 1 minute
export const MAX_POST_LENGTH = 2000;
export const MAX_REPLY_LENGTH = 1000;
export const MAX_URLS_PER_POST = 2;

export const REPORT_REASONS = [
  "Spam or Advertising",
  "Harassment or Abusive",
  "Scam or Suspicious Link",
  "Wrong Community / Off-topic",
  "Other",
];

const URL_REGEX = /(?:https?:\/\/|www\.|bit\.ly\/|tinyurl\.com\/|t\.me\/)[^\s,;|]+/gi;
const REPEATED_CHAR_REGEX = /(.)\1{9,}/u;
const SPAM_PHRASE_PATTERNS = [
  /\bcrypto\s*giveaway\b/i,
  /\bearn\s+money\s+fast\b/i,
  /\bguaranteed\s+profit\b/i,
  /\bclick\s+here\s+to\s+claim\b/i,
  /\bfree\s+gift\s+card\b/i,
  /\blottery\s+winner\b/i,
  /\bwhatsapp\s+me\s+for\s+loan\b/i,
  /\bdm\s+for\s+investment\b/i,
  /\b100%\s+guaranteed\s+returns\b/i,
];

export function normalizeContent(text) {
  if (typeof text !== "string") return "";
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function countUrls(text) {
  if (typeof text !== "string" || !text.trim()) return 0;
  const matches = text.match(URL_REGEX);
  return matches ? matches.length : 0;
}

/**
 * Validates post content against spam, link flooding, and recent duplicates.
 * Designed to block automated/unknown spam while allowing genuine neighbourhood posts.
 */
export function validatePostContent(content, recentEntries = [], now = Date.now()) {
  if (typeof content !== "string" || !content.trim()) {
    return {
      valid: false,
      reason: "empty",
      message: "Please write a message before posting.",
    };
  }

  const trimmed = content.trim();
  if (trimmed.length > MAX_POST_LENGTH) {
    return {
      valid: false,
      reason: "too_long",
      message: `Post is too long. Please keep it under ${MAX_POST_LENGTH} characters.`,
    };
  }

  if (REPEATED_CHAR_REGEX.test(trimmed)) {
    return {
      valid: false,
      reason: "repeated_chars",
      message: "Your message contains too many repeated characters and looks like spam.",
    };
  }

  const urlCount = countUrls(trimmed);
  if (urlCount > MAX_URLS_PER_POST) {
    return {
      valid: false,
      reason: "too_many_links",
      message: `Please include at most ${MAX_URLS_PER_POST} links per post so the community feed stays safe from spam.`,
    };
  }

  for (const pattern of SPAM_PHRASE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        valid: false,
        reason: "spam_phrase",
        message: "This message was flagged as potential spam or promotional scam content.",
      };
    }
  }

  const normalized = normalizeContent(trimmed);
  const safeEntries = Array.isArray(recentEntries) ? recentEntries : [];
  const isDuplicate = safeEntries.some((entry) => {
    if (!entry || typeof entry.timestamp !== "number") return false;
    if (now - entry.timestamp > DUPLICATE_WINDOW_MS || entry.timestamp > now) return false;
    const entryNorm = entry.normalizedContent || normalizeContent(entry.content || "");
    return entryNorm === normalized;
  });

  if (isDuplicate) {
    return {
      valid: false,
      reason: "duplicate",
      message: "You already posted this recently. Please wait before posting the same message again.",
    };
  }

  return {
    valid: true,
    normalizedContent: normalized,
  };
}

/**
 * Checks per-user rate limits (cooldown between posts + burst cap in window).
 */
export function checkRateLimit(recentTimestamps = [], now = Date.now(), options = {}) {
  const cooldownMs = options.cooldownMs ?? POST_COOLDOWN_MS;
  const burstWindowMs = options.burstWindowMs ?? BURST_WINDOW_MS;
  const burstLimit = options.burstLimit ?? BURST_LIMIT;

  const validTimestamps = (Array.isArray(recentTimestamps) ? recentTimestamps : [])
    .filter((ts) => typeof ts === "number" && Number.isFinite(ts) && ts <= now)
    .sort((a, b) => a - b);

  if (validTimestamps.length > 0) {
    const latest = validTimestamps[validTimestamps.length - 1];
    const elapsed = now - latest;
    if (elapsed < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
      return {
        allowed: false,
        reason: "cooldown",
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before posting again so everyone's feed stays readable.`,
      };
    }
  }

  const inWindow = validTimestamps.filter((ts) => now - ts < burstWindowMs);
  if (inWindow.length >= burstLimit) {
    const oldestInWindow = inWindow[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((burstWindowMs - (now - oldestInWindow)) / 1000)
    );
    return {
      allowed: false,
      reason: "burst_limit",
      retryAfterSeconds,
      message: `You've posted several times recently. Please wait about ${Math.ceil(
        retryAfterSeconds / 60
      )} min before posting again.`,
    };
  }

  return { allowed: true };
}

/**
 * Validates reply/comment content with lighter cooldown and duplicate checks.
 */
export function validateReplyContent(content, recentReplies = [], now = Date.now()) {
  if (typeof content !== "string" || !content.trim()) {
    return {
      valid: false,
      reason: "empty",
      message: "Please write a reply before sending.",
    };
  }

  const trimmed = content.trim();
  if (trimmed.length > MAX_REPLY_LENGTH) {
    return {
      valid: false,
      reason: "too_long",
      message: `Reply is too long. Please keep it under ${MAX_REPLY_LENGTH} characters.`,
    };
  }

  if (REPEATED_CHAR_REGEX.test(trimmed)) {
    return {
      valid: false,
      reason: "repeated_chars",
      message: "Your reply contains too many repeated characters.",
    };
  }

  if (countUrls(trimmed) > MAX_URLS_PER_POST) {
    return {
      valid: false,
      reason: "too_many_links",
      message: `Please include at most ${MAX_URLS_PER_POST} links in a reply.`,
    };
  }

  for (const pattern of SPAM_PHRASE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        valid: false,
        reason: "spam_phrase",
        message: "This reply was flagged as potential spam.",
      };
    }
  }

  const safeReplies = Array.isArray(recentReplies) ? recentReplies : [];
  const timestamps = safeReplies
    .map((r) => r?.timestamp)
    .filter((ts) => typeof ts === "number" && Number.isFinite(ts) && ts <= now)
    .sort((a, b) => a - b);

  if (timestamps.length > 0) {
    const elapsed = now - timestamps[timestamps.length - 1];
    if (elapsed < REPLY_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((REPLY_COOLDOWN_MS - elapsed) / 1000));
      return {
        valid: false,
        reason: "cooldown",
        message: `Please wait ${waitSec}s before sending another reply.`,
      };
    }
  }

  const normalized = normalizeContent(trimmed);
  const isDuplicate = safeReplies.some((r) => {
    if (!r || typeof r.timestamp !== "number") return false;
    if (now - r.timestamp > REPLY_DUPLICATE_WINDOW_MS || r.timestamp > now) return false;
    return (r.normalizedContent || normalizeContent(r.content || "")) === normalized;
  });

  if (isDuplicate) {
    return {
      valid: false,
      reason: "duplicate",
      message: "You just sent this exact reply.",
    };
  }

  return { valid: true, normalizedContent: normalized };
}

/**
 * Pure reducer that records a user's report on a post and computes auto-hide status.
 */
export function applyPostReport(reportsMap = {}, postId, reporterId, reason, details = "") {
  if (!postId || !reporterId) {
    return {
      nextReportsMap: reportsMap || {},
      alreadyReported: false,
      autoHidden: false,
      reportCount: 0,
    };
  }

  const safeMap = reportsMap && typeof reportsMap === "object" ? reportsMap : {};
  const existing = safeMap[postId] || { count: 0, reporters: [], reasons: [] };
  const reporters = Array.isArray(existing.reporters) ? existing.reporters : [];

  if (reporters.includes(reporterId)) {
    return {
      nextReportsMap: safeMap,
      alreadyReported: true,
      autoHidden: reporters.length >= AUTO_HIDE_THRESHOLD,
      reportCount: reporters.length,
    };
  }

  const nextReporters = [...reporters, reporterId];
  const nextReasons = [
    ...(Array.isArray(existing.reasons) ? existing.reasons : []),
    {
      reporterId,
      reason: reason || "Other",
      details: typeof details === "string" ? details.trim() : "",
      createdAt: new Date().toISOString(),
    },
  ];

  const nextEntry = {
    count: nextReporters.length,
    reporters: nextReporters,
    reasons: nextReasons,
    updatedAt: new Date().toISOString(),
  };

  return {
    nextReportsMap: {
      ...safeMap,
      [postId]: nextEntry,
    },
    alreadyReported: false,
    autoHidden: nextReporters.length >= AUTO_HIDE_THRESHOLD,
    reportCount: nextReporters.length,
  };
}

/**
 * Determines whether a post should be hidden from the feed:
 * - Already marked `is_hidden` on the server/post
 * - Reached `AUTO_HIDE_THRESHOLD` unique community reports
 * - Reported by the current user (immediate personal hide)
 */
export function isPostHidden(post, reportsMap = {}, currentUserId = null) {
  if (!post) return true;
  if (post.is_hidden === true) return true;

  const entry = reportsMap && post.id ? reportsMap[post.id] : null;
  const reporters = Array.isArray(entry?.reporters) ? entry.reporters : [];
  const count = Math.max(Number(post.report_count) || 0, reporters.length);

  if (count >= AUTO_HIDE_THRESHOLD) return true;
  if (currentUserId && reporters.includes(currentUserId)) return true;

  return false;
}
