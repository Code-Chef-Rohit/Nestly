import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { createMailer } from "./mailer.js";

const MAX_JSON_BODY_BYTES = 64 * 1024; // 64KB
const MAX_PAYLOAD_DRAIN_BYTES = 512 * 1024; // 512KB bounded drain cap on 413
const PAYLOAD_DRAIN_TIMEOUT_MS = 250;
const MAX_RATE_LIMIT_BUCKETS = 5000;

function sendJson(res, statusCode, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

function send413AndDrain(req, res, body) {
  const payload = JSON.stringify(body);
  if (!res.headersSent && !res.writableEnded && !res.destroyed) {
    res.writeHead(413, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload),
      Connection: "close",
    });
    res.write(payload);
  }

  if (req.complete || req.readableEnded || req.destroyed || res.destroyed) {
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
    return;
  }

  let drainedBytes = 0;
  let finished = false;
  let timer = null;

  function finishDrain(pauseReq = false) {
    if (finished) return;
    finished = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    req.off("data", onDiscardData);
    req.off("end", onDrainDone);
    req.off("close", onDrainDone);
    req.off("error", onDrainDone);
    res.off("close", onDrainDone);

    if (pauseReq && !req.destroyed) {
      req.pause();
    }
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  }

  function onDiscardData(chunk) {
    drainedBytes += chunk.length;
    if (drainedBytes >= MAX_PAYLOAD_DRAIN_BYTES) {
      finishDrain(true);
    }
  }

  function onDrainDone() {
    finishDrain(false);
  }

  timer = setTimeout(() => {
    finishDrain(true);
  }, PAYLOAD_DRAIN_TIMEOUT_MS);
  timer.unref();

  req.on("data", onDiscardData);
  req.on("end", onDrainDone);
  req.on("close", onDrainDone);
  req.on("error", onDrainDone);
  res.on("close", onDrainDone);
  req.resume();
}

function constantTimeKeyMatch(expectedKey, providedKey) {
  if (!expectedKey || typeof providedKey !== "string" || !providedKey) {
    return false;
  }
  const expectedDigest = crypto.createHash("sha256").update(expectedKey, "utf8").digest();
  const providedDigest = crypto.createHash("sha256").update(providedKey, "utf8").digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

function extractApiKey(req) {
  const headerKey = req.headers["x-api-key"];
  if (typeof headerKey === "string" && headerKey.trim()) {
    return headerKey.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === "string") {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return "";
}

export function createRateLimiter({
  windowMs,
  maxRequests,
  nowFn = () => Date.now(),
  maxBuckets = MAX_RATE_LIMIT_BUCKETS,
}) {
  const buckets = new Map();
  let lastPruneAt = nowFn();

  return function check(ip) {
    const now = nowFn();
    const cutoff = now - windowMs;

    if (now - lastPruneAt >= windowMs) {
      lastPruneAt = now;
      for (const [key, timestamps] of buckets.entries()) {
        const active = timestamps.filter((ts) => ts > cutoff);
        if (active.length === 0) buckets.delete(key);
        else buckets.set(key, active);
      }
    }

    const existing = buckets.get(ip) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      buckets.delete(ip);
      buckets.set(ip, recent);
      const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfterSeconds };
    }

    recent.push(now);
    buckets.delete(ip);
    buckets.set(ip, recent);

    while (buckets.size > maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      buckets.delete(oldestKey);
    }

    return { allowed: true };
  };
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req.headers["content-length"];
    if (contentLengthHeader !== undefined) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > maxBytes) {
        const err = new Error("Request body exceeds 64KB limit.");
        err.code = "PAYLOAD_TOO_LARGE";
        err.statusCode = 413;
        reject(err);
        return;
      }
    }

    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    function cleanup() {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
    }

    function onData(chunk) {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        chunks.length = 0;
        cleanup();
        const err = new Error("Request body exceeds 64KB limit.");
        err.code = "PAYLOAD_TOO_LARGE";
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    }

    function onEnd() {
      if (settled) return;
      settled = true;
      cleanup();
      const raw = Buffer.concat(chunks).toString("utf8");
      chunks.length = 0;
      if (!raw.trim()) {
        const err = new Error("Request body must be a valid JSON object.");
        err.code = "INVALID_JSON";
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          const err = new Error("Request body must be a valid JSON object.");
          err.code = "INVALID_JSON";
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error("Request body contains invalid JSON.");
        err.code = "INVALID_JSON";
        err.statusCode = 400;
        reject(err);
      }
    }

    function onError(err) {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      cleanup();
      reject(err);
    }

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

export function createEmailServer({
  config = loadConfig(process.env, { requireSmtp: false }),
  mailer = null,
  nowFn = () => Date.now(),
  maxRateLimitBuckets = MAX_RATE_LIMIT_BUCKETS,
} = {}) {
  const activeMailer = mailer || createMailer({ smtpConfig: config.smtp });
  const checkRateLimit = createRateLimiter({
    windowMs: config.server.rateLimitWindowMs,
    maxRequests: config.server.rateLimitMax,
    nowFn,
    maxBuckets: maxRateLimitBuckets,
  });

  function applyCorsHeaders(res) {
    res.setHeader("Access-Control-Allow-Origin", config.server.corsOrigin || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-api-key");
  }

  const server = http.createServer(async (req, res) => {
    try {
      applyCorsHeaders(res);

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      let url;
      try {
        url = new URL(req.url || "/", "http://localhost");
      } catch {
        sendJson(res, 400, {
          ok: false,
          error: {
            code: "INVALID_URL",
            message: "Malformed request URL.",
          },
        });
        return;
      }
      const pathname = url.pathname;

      if (req.method === "GET" && pathname === "/health") {
        const verifyParam = url.searchParams.get("verify");
        const shouldVerify = verifyParam === "1" || verifyParam === "true";
        const smtpConfigured = activeMailer.isConfigured();

        if (!shouldVerify) {
          sendJson(res, 200, {
            ok: true,
            service: "nestly-smtp-server",
            smtpConfigured,
          });
          return;
        }

        if (!smtpConfigured) {
          sendJson(res, 503, {
            ok: false,
            service: "nestly-smtp-server",
            smtpConfigured: false,
            error: {
              code: "SMTP_NOT_CONFIGURED",
              message: "SMTP transport is not configured.",
            },
          });
          return;
        }

        const verifyRes = await activeMailer.verifyConnection();
        if (verifyRes.ok) {
          sendJson(res, 200, {
            ok: true,
            service: "nestly-smtp-server",
            smtpConfigured: true,
            verified: true,
          });
        } else {
          sendJson(res, 503, {
            ok: false,
            service: "nestly-smtp-server",
            smtpConfigured: true,
            verified: false,
            error: verifyRes.error,
          });
        }
        return;
      }

      if (req.method === "POST" && pathname === "/api/email/send") {
        // 1. Per-IP sliding-window rate limit (enforced before auth to prevent 401 brute-force bypass)
        const clientIp = req.socket?.remoteAddress || "unknown";
        const rateRes = checkRateLimit(clientIp);
        if (!rateRes.allowed) {
          sendJson(
            res,
            429,
            {
              ok: false,
              error: {
                code: "RATE_LIMITED",
                message: "Too many email requests. Please try again later.",
              },
            },
            { "Retry-After": String(rateRes.retryAfterSeconds) }
          );
          return;
        }

        // 2. Optional API key auth
        if (config.server.apiKey) {
          const provided = extractApiKey(req);
          if (!constantTimeKeyMatch(config.server.apiKey, provided)) {
            sendJson(res, 401, {
              ok: false,
              error: {
                code: "UNAUTHORIZED",
                message: "Missing or invalid API key.",
              },
            });
            return;
          }
        }

        // 3. Enforce strict Content-Type: application/json (or application/*+json)
        const rawContentType = String(req.headers["content-type"] || "");
        const mediaType = rawContentType.split(";")[0].trim().toLowerCase();
        const isJsonMediaType =
          mediaType === "application/json" ||
          (mediaType.startsWith("application/") && mediaType.endsWith("+json"));
        if (!isJsonMediaType) {
          sendJson(res, 415, {
            ok: false,
            error: {
              code: "UNSUPPORTED_MEDIA_TYPE",
              message: "Content-Type must be application/json.",
            },
          });
          return;
        }

        // 4. Parse JSON with 64KB limit
        let payload;
        try {
          payload = await readJsonBody(req, MAX_JSON_BODY_BYTES);
        } catch (err) {
          const status = err.statusCode || 400;
          const errorBody = {
            ok: false,
            error: {
              code: err.code || "INVALID_JSON",
              message: err.message || "Invalid request payload.",
            },
          };
          if (status === 413) {
            send413AndDrain(req, res, errorBody);
            return;
          }
          sendJson(res, status, errorBody);
          return;
        }

        // 5. Send via mailer
        const result = await activeMailer.sendEmail(payload);
        if (result.ok) {
          sendJson(res, 200, {
            ok: true,
            messageId: result.messageId,
            accepted: result.accepted,
            rejected: result.rejected,
          });
          return;
        }

        const errorCode = result.error?.code;
        if (errorCode === "VALIDATION_ERROR") {
          sendJson(res, 400, { ok: false, error: result.error });
          return;
        }
        if (errorCode === "SMTP_NOT_CONFIGURED") {
          sendJson(res, 503, { ok: false, error: result.error });
          return;
        }
        sendJson(res, 502, { ok: false, error: result.error });
        return;
      }

      sendJson(res, 404, {
        ok: false,
        error: {
          code: "NOT_FOUND",
          message: "Route not found.",
        },
      });
    } catch {
      if (!res.headersSent && !res.writableEnded) {
        sendJson(res, 500, {
          ok: false,
          error: {
            code: "INTERNAL_ERROR",
            message: "Internal server error.",
          },
        });
      } else if (!res.destroyed) {
        res.destroy();
      }
    }
  });

  server.on("close", () => {
    activeMailer.close?.();
  });

  return server;
}

function loadLocalEnvIfPresent() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(__dirname, "..", ".env");
  if (!fs.existsSync(envPath)) return;
  try {
    if (typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envPath);
    }
  } catch (err) {
    console.warn("Warning: unable to load local .env file:", err.message);
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  loadLocalEnvIfPresent();
  const config = loadConfig(process.env, { requireSmtp: false });
  const mailer = createMailer({ smtpConfig: config.smtp });
  const server = createEmailServer({ config, mailer });

  server.listen(config.server.port, config.server.host, () => {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : config.server.port;
    console.log(
      `[nestly-smtp-server] listening on http://${config.server.host}:${port} (smtpConfigured=${mailer.isConfigured()})`
    );
  });

  let shuttingDown = false;
  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[nestly-smtp-server] received ${signal}, shutting down...`);
    const forceTimer = setTimeout(() => process.exit(1), 5000);
    forceTimer.unref();
    server.close(() => {
      clearTimeout(forceTimer);
      process.exit(0);
    });
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
