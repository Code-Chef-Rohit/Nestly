const EMAIL_ADDR_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export class ConfigError extends Error {
  constructor(message, { missing = [], invalid = [] } = {}) {
    super(message);
    this.name = "ConfigError";
    this.code = "CONFIG_ERROR";
    this.missing = missing;
    this.invalid = invalid;
  }
}

const UNSAFE_DISPLAY_NAME_REGEX = /[,;:"@<>\\()[\]]/;

export function hasControlChars(value) {
  return typeof value === "string" && /[\x00-\x1f\x7f\u2028\u2029]/.test(value);
}

export function parseSingleMailbox(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || hasControlChars(trimmed)) return null;

  const angleMatch = trimmed.match(/^([^<>]*)<([^<>]+)>$/);
  if (angleMatch) {
    const rawDisplay = angleMatch[1].trim();
    const addr = angleMatch[2].trim();
    if (!EMAIL_ADDR_REGEX.test(addr)) {
      return null;
    }

    if (!rawDisplay) {
      return { name: "", address: addr, formatted: addr };
    }

    let displayName = rawDisplay;
    if (rawDisplay.startsWith('"') || rawDisplay.endsWith('"')) {
      if (rawDisplay.length < 2 || !rawDisplay.startsWith('"') || !rawDisplay.endsWith('"')) {
        return null;
      }
      displayName = rawDisplay.slice(1, -1).trim();
      if (!displayName) return null;
    }

    if (hasControlChars(displayName) || UNSAFE_DISPLAY_NAME_REGEX.test(displayName)) {
      return null;
    }

    return {
      name: displayName,
      address: addr,
      formatted: `"${displayName}" <${addr}>`,
    };
  }

  if (!EMAIL_ADDR_REGEX.test(trimmed)) return null;
  return { name: "", address: trimmed, formatted: trimmed };
}

export function extractEmailAddress(value) {
  const parsed = parseSingleMailbox(value);
  return parsed ? parsed.address : null;
}

export function isValidEmailAddress(value) {
  return extractEmailAddress(value) !== null;
}

function parseIntField(raw, defaultValue, fieldName, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}, invalid = []) {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return defaultValue;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    invalid.push(`${fieldName} must be an integer between ${min} and ${max}`);
    return defaultValue;
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    invalid.push(`${fieldName} must be an integer between ${min} and ${max}`);
    return defaultValue;
  }
  return num;
}

function parseBooleanField(raw, defaultValue, fieldName, invalid = []) {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return defaultValue;
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  invalid.push(`${fieldName} must be a boolean (true/false)`);
  return defaultValue;
}

function formatFromHeader(rawFrom, fromName) {
  const parsed = parseSingleMailbox(rawFrom);
  if (!parsed) return "";
  if (parsed.name) {
    return parsed.formatted;
  }
  if (fromName) {
    return `"${fromName}" <${parsed.address}>`;
  }
  return parsed.address;
}

export function loadConfig(env = process.env, options = {}) {
  const sourceEnv = env && typeof env === "object" ? env : {};
  const requireSmtp = options.requireSmtp !== false;

  const invalid = [];
  const missing = [];

  // Server settings
  const port = parseIntField(sourceEnv.PORT, 4001, "PORT", { min: 0, max: 65535 }, invalid);
  const host = String(sourceEnv.HOST ?? "0.0.0.0").trim() || "0.0.0.0";
  const corsOrigin = String(sourceEnv.CORS_ORIGIN ?? "*").trim() || "*";
  const apiKey = typeof sourceEnv.EMAIL_API_KEY === "string" ? sourceEnv.EMAIL_API_KEY.trim() : "";
  const rateLimitWindowMs = parseIntField(
    sourceEnv.RATE_LIMIT_WINDOW_MS,
    60_000,
    "RATE_LIMIT_WINDOW_MS",
    { min: 1000, max: 86_400_000 },
    invalid
  );
  const rateLimitMax = parseIntField(
    sourceEnv.RATE_LIMIT_MAX,
    30,
    "RATE_LIMIT_MAX",
    { min: 1, max: 100_000 },
    invalid
  );

  if (hasControlChars(host)) invalid.push("HOST contains invalid control characters");
  if (hasControlChars(corsOrigin)) invalid.push("CORS_ORIGIN contains invalid control characters");

  // SMTP settings (provider-agnostic)
  const smtpHost = typeof sourceEnv.SMTP_HOST === "string" ? sourceEnv.SMTP_HOST.trim() : "";
  const smtpPort = parseIntField(sourceEnv.SMTP_PORT, 587, "SMTP_PORT", { min: 1, max: 65535 }, invalid);
  const smtpSecure = parseBooleanField(sourceEnv.SMTP_SECURE, smtpPort === 465, "SMTP_SECURE", invalid);
  const smtpUser = typeof sourceEnv.SMTP_USER === "string" ? sourceEnv.SMTP_USER.trim() : "";

  const rawPass = sourceEnv.SMTP_PASS ?? sourceEnv.SMTP_PASSWORD ?? "";
  const smtpPass = typeof rawPass === "string" ? rawPass : String(rawPass);

  const rawFrom =
    typeof sourceEnv.SMTP_FROM === "string" && sourceEnv.SMTP_FROM.trim()
      ? sourceEnv.SMTP_FROM.trim()
      : typeof sourceEnv.SMTP_FROM_EMAIL === "string"
        ? sourceEnv.SMTP_FROM_EMAIL.trim()
        : "";
  const smtpFromName =
    typeof sourceEnv.SMTP_FROM_NAME === "string" ? sourceEnv.SMTP_FROM_NAME.trim() : "";
  const smtpReplyTo =
    typeof sourceEnv.SMTP_REPLY_TO === "string" ? sourceEnv.SMTP_REPLY_TO.trim() : "";
  const smtpAdminEmail =
    typeof sourceEnv.SMTP_ADMIN_EMAIL === "string" ? sourceEnv.SMTP_ADMIN_EMAIL.trim() : "";

  const connectionTimeoutMs = parseIntField(
    sourceEnv.SMTP_CONNECTION_TIMEOUT_MS,
    10_000,
    "SMTP_CONNECTION_TIMEOUT_MS",
    { min: 100, max: 120_000 },
    invalid
  );
  const socketTimeoutMs = parseIntField(
    sourceEnv.SMTP_SOCKET_TIMEOUT_MS,
    15_000,
    "SMTP_SOCKET_TIMEOUT_MS",
    { min: 100, max: 300_000 },
    invalid
  );
  const tlsRejectUnauthorized = parseBooleanField(
    sourceEnv.SMTP_TLS_REJECT_UNAUTHORIZED,
    true,
    "SMTP_TLS_REJECT_UNAUTHORIZED",
    invalid
  );
  const authOptional = parseBooleanField(
    sourceEnv.SMTP_AUTH_OPTIONAL,
    false,
    "SMTP_AUTH_OPTIONAL",
    invalid
  );

  if (hasControlChars(smtpHost)) invalid.push("SMTP_HOST contains invalid control characters");
  if (hasControlChars(smtpUser)) invalid.push("SMTP_USER contains invalid control characters");
  if (hasControlChars(smtpFromName) || UNSAFE_DISPLAY_NAME_REGEX.test(smtpFromName)) {
    invalid.push("SMTP_FROM_NAME contains invalid characters");
  }

  let smtpFrom = "";
  if (rawFrom) {
    if (!isValidEmailAddress(rawFrom)) {
      invalid.push("SMTP_FROM must be a valid email address");
    } else {
      smtpFrom = formatFromHeader(rawFrom, smtpFromName);
    }
  }

  if (smtpReplyTo && !isValidEmailAddress(smtpReplyTo)) {
    invalid.push("SMTP_REPLY_TO must be a valid email address");
  }
  if (smtpAdminEmail && !isValidEmailAddress(smtpAdminEmail)) {
    invalid.push("SMTP_ADMIN_EMAIL must be a valid email address");
  }

  if (!smtpHost) missing.push("SMTP_HOST");
  if (!authOptional) {
    if (!smtpUser) missing.push("SMTP_USER");
    if (!smtpPass || !smtpPass.trim()) missing.push("SMTP_PASS");
  }
  if (!rawFrom) missing.push("SMTP_FROM");

  if (invalid.length > 0 || (requireSmtp && missing.length > 0)) {
    const parts = [];
    if (missing.length > 0 && requireSmtp) {
      parts.push(`missing required environment variable(s): ${missing.join(", ")}`);
    }
    if (invalid.length > 0) {
      parts.push(`invalid setting(s): ${invalid.join("; ")}`);
    }
    throw new ConfigError(`Invalid SMTP/server configuration (${parts.join(" | ")})`, {
      missing,
      invalid,
    });
  }

  return {
    server: {
      port,
      host,
      corsOrigin,
      apiKey,
      rateLimitWindowMs,
      rateLimitMax,
    },
    smtp: {
      configured: missing.length === 0,
      missing,
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      user: smtpUser,
      pass: smtpPass,
      from: smtpFrom,
      fromEmail: extractEmailAddress(rawFrom) || "",
      fromName: smtpFromName,
      replyTo: smtpReplyTo,
      adminEmail: smtpAdminEmail,
      connectionTimeoutMs,
      socketTimeoutMs,
      tlsRejectUnauthorized,
      authOptional,
    },
  };
}
