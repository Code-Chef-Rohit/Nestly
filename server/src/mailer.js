import nodemailer from "nodemailer";
import { hasControlChars, parseSingleMailbox } from "./config.js";
import { renderTemplate } from "./templates.js";

export const MAX_RECIPIENTS = 20;
export const MAX_SUBJECT_LENGTH = 250;
export const MAX_BODY_CHARS = 512 * 1024;

function toNodemailerMailbox(parsed) {
  return parsed.name ? { name: parsed.name, address: parsed.address } : parsed.address;
}

function validateRecipients(to) {
  const list = Array.isArray(to) ? to : typeof to === "string" ? [to] : null;
  if (!list || list.length === 0) {
    return { ok: false, message: "Recipient 'to' must be a non-empty email address or array of email addresses." };
  }
  if (list.length > MAX_RECIPIENTS) {
    return { ok: false, message: `Recipient count exceeds maximum of ${MAX_RECIPIENTS}.` };
  }

  const normalized = [];
  for (const entry of list) {
    if (typeof entry !== "string" || !entry.trim()) {
      return { ok: false, message: "All recipients in 'to' must be non-empty email strings." };
    }
    if (hasControlChars(entry)) {
      return { ok: false, message: "Recipient address contains invalid control characters." };
    }
    const parsed = parseSingleMailbox(entry);
    if (!parsed) {
      return { ok: false, message: `Invalid recipient email address: ${entry.trim()}` };
    }
    normalized.push(parsed);
  }

  return { ok: true, recipients: normalized };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function scrubSecrets(text, smtpConfig) {
  let out = typeof text === "string" ? text : "SMTP operation failed.";
  const secrets = [smtpConfig?.pass, smtpConfig?.user].filter(
    (s) => typeof s === "string" && s.length > 0
  );

  // Always redact AUTH PLAIN / AUTH LOGIN payloads
  out = out.replace(/(\bAUTH\s+(?:PLAIN|LOGIN)\s+)\S+/gi, "$1[REDACTED]");

  for (const secret of secrets) {
    if (secret.length >= 3) {
      out = out.split(secret).join("[REDACTED]");
    } else {
      const escaped = escapeRegExp(secret);
      const kvRegex = new RegExp(
        `(\\b(?:pass(?:word)?|pwd|user(?:name)?|secret|token|auth)\\s*[=:]\\s*)(['"]?)${escaped}\\2(?=$|[\\s),;\\]}.!?])`,
        "gi"
      );
      out = out.replace(kvRegex, "$1$2[REDACTED]$2");
      const spacePassRegex = new RegExp(
        `(\\bpass(?:word)?\\s+)(['"]?)${escaped}\\2(?=$|[\\s),;\\]}.!?])`,
        "gi"
      );
      out = out.replace(spacePassRegex, "$1$2[REDACTED]$2");
      const quotedRegex = new RegExp(`(['"\`])${escaped}\\1`, "g");
      out = out.replace(quotedRegex, "$1[REDACTED]$1");
    }
  }
  return out;
}

function sanitizeSmtpError(err, smtpConfig) {
  const rawCode = err?.code ? String(err.code) : "";
  const responseCode = Number(err?.responseCode) || 0;
  const rawMsg = scrubSecrets(err?.message || "SMTP delivery failed.", smtpConfig);

  if (rawCode === "EAUTH" || responseCode === 535 || responseCode === 534) {
    return {
      code: "SMTP_AUTH_FAILED",
      message: "SMTP authentication failed. Verify SMTP_USER and SMTP_PASS.",
      retryable: false,
    };
  }

  if (
    rawCode === "ETIMEDOUT" ||
    rawCode === "ESOCKET" ||
    rawCode === "ECONNREFUSED" ||
    rawCode === "ECONNRESET" ||
    rawCode === "ENOTFOUND" ||
    rawCode === "EAI_AGAIN" ||
    rawCode === "EPIPE"
  ) {
    return {
      code: rawCode || "SMTP_CONNECTION_ERROR",
      message: rawMsg,
      retryable: true,
    };
  }

  if (responseCode >= 400 && responseCode < 500) {
    return {
      code: rawCode || `SMTP_${responseCode}`,
      message: rawMsg,
      retryable: true,
    };
  }

  if (responseCode >= 500 && responseCode < 600) {
    return {
      code: rawCode || `SMTP_${responseCode}`,
      message: rawMsg,
      retryable: false,
    };
  }

  return {
    code: rawCode || "SMTP_DELIVERY_FAILED",
    message: rawMsg,
    retryable: false,
  };
}

export function createMailer({ smtpConfig = null, transport = null } = {}) {
  const hasInjectedTransport = Boolean(transport);
  const smtpConfigured = Boolean(
    smtpConfig &&
      smtpConfig.configured !== false &&
      smtpConfig.host &&
      smtpConfig.port &&
      smtpConfig.from
  );

  let activeTransport = transport;
  if (!activeTransport && smtpConfigured) {
    const transportOptions = {
      host: smtpConfig.host,
      port: smtpConfig.port,
      secure: Boolean(smtpConfig.secure),
      connectionTimeout: smtpConfig.connectionTimeoutMs ?? 10_000,
      greetingTimeout: smtpConfig.connectionTimeoutMs ?? 10_000,
      socketTimeout: smtpConfig.socketTimeoutMs ?? 15_000,
      pool: Boolean(smtpConfig.pool),
      ...(smtpConfig.pool
        ? {
            maxConnections: smtpConfig.maxConnections ?? 5,
            maxMessages: smtpConfig.maxMessages ?? 100,
          }
        : {}),
      tls: {
        rejectUnauthorized: smtpConfig.tlsRejectUnauthorized !== false,
      },
    };

    if (smtpConfig.user && smtpConfig.pass) {
      transportOptions.auth = {
        user: smtpConfig.user,
        pass: smtpConfig.pass,
      };
    }

    activeTransport = nodemailer.createTransport(transportOptions);
  }

  function isConfigured() {
    return hasInjectedTransport || smtpConfigured;
  }

  async function verifyConnection() {
    if (!isConfigured() || !activeTransport) {
      return {
        ok: false,
        error: {
          code: "SMTP_NOT_CONFIGURED",
          message: "SMTP transport is not configured.",
          retryable: false,
        },
      };
    }

    try {
      if (typeof activeTransport.verify === "function") {
        await activeTransport.verify();
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: sanitizeSmtpError(err, smtpConfig),
      };
    }
  }

  async function sendEmail(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Email payload must be a JSON object.",
          retryable: false,
        },
      };
    }

    // Validate recipients
    const recipientCheck = validateRecipients(payload.to);
    if (!recipientCheck.ok) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: recipientCheck.message,
          retryable: false,
        },
      };
    }

    // Validate optional replyTo
    const replyToRaw = payload.replyTo ?? smtpConfig?.replyTo ?? "";
    let replyToParsed = null;
    if (replyToRaw !== undefined && replyToRaw !== null && String(replyToRaw).trim() !== "") {
      if (typeof replyToRaw !== "string" || hasControlChars(replyToRaw)) {
        return {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "replyTo header contains invalid control characters.",
            retryable: false,
          },
        };
      }
      replyToParsed = parseSingleMailbox(replyToRaw);
      if (!replyToParsed) {
        return {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "replyTo must be a valid single email address.",
            retryable: false,
          },
        };
      }
    }

    // Validate optional explicit from override (checked for header injection/smuggling; server prefers smtpConfig.from)
    if (payload.from !== undefined && payload.from !== null && payload.from !== "") {
      if (typeof payload.from !== "string" || hasControlChars(payload.from) || !parseSingleMailbox(payload.from)) {
        return {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "from must be a valid single email address without control characters.",
            retryable: false,
          },
        };
      }
    }

    // Check subject CR/LF before template rendering if provided at top level
    if (payload.subject !== undefined && payload.subject !== null) {
      if (typeof payload.subject !== "string" || hasControlChars(payload.subject)) {
        return {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "subject contains invalid CR/LF/NUL characters.",
            retryable: false,
          },
        };
      }
    }

    // Render template or generic message
    let rendered;
    try {
      if (payload.template !== undefined && payload.template !== null && payload.template !== "") {
        if (payload.template === "generic") {
          const genericData =
            payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
              ? {
                  subject: payload.subject ?? payload.data.subject,
                  text: payload.text ?? payload.data.text,
                  html: payload.html ?? payload.data.html,
                }
              : {
                  subject: payload.subject,
                  text: payload.text,
                  html: payload.html,
                };
          rendered = renderTemplate("generic", genericData);
        } else {
          rendered = renderTemplate(payload.template, payload.data || {});
        }
      } else {
        rendered = renderTemplate("generic", {
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
        });
      }
    } catch (err) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: err.message || "Invalid email template or payload.",
          retryable: false,
        },
      };
    }

    if (hasControlChars(rendered.subject) || rendered.subject.length > MAX_SUBJECT_LENGTH) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: `subject must not exceed ${MAX_SUBJECT_LENGTH} characters or contain CR/LF/NUL.`,
          retryable: false,
        },
      };
    }

    if (
      (rendered.text && rendered.text.length > MAX_BODY_CHARS) ||
      (rendered.html && rendered.html.length > MAX_BODY_CHARS)
    ) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Email body exceeds maximum allowed size.",
          retryable: false,
        },
      };
    }

    if (!isConfigured() || !activeTransport) {
      return {
        ok: false,
        error: {
          code: "SMTP_NOT_CONFIGURED",
          message: "SMTP transport is not configured.",
          retryable: false,
        },
      };
    }

    const fromHeader = smtpConfig?.from || (hasInjectedTransport ? payload.from : "");
    const fromParsed = typeof fromHeader === "string" ? parseSingleMailbox(fromHeader) : null;
    if (!fromParsed) {
      return {
        ok: false,
        error: {
          code: "SMTP_NOT_CONFIGURED",
          message: "Valid sender (SMTP_FROM) is not configured.",
          retryable: false,
        },
      };
    }

    try {
      const info = await activeTransport.sendMail({
        from: toNodemailerMailbox(fromParsed),
        to: recipientCheck.recipients.map(toNodemailerMailbox),
        ...(replyToParsed ? { replyTo: toNodemailerMailbox(replyToParsed) } : {}),
        subject: rendered.subject,
        ...(rendered.text ? { text: rendered.text } : {}),
        ...(rendered.html ? { html: rendered.html } : {}),
      });

      const accepted = Array.isArray(info?.accepted) ? info.accepted : [];
      const rejected = Array.isArray(info?.rejected) ? info.rejected : [];

      if (rejected.length > 0 && accepted.length === 0) {
        return {
          ok: false,
          error: {
            code: "SMTP_RECIPIENT_REJECTED",
            message: "SMTP server rejected all recipients.",
            retryable: false,
          },
          accepted,
          rejected,
        };
      }

      return {
        ok: true,
        messageId: info?.messageId || "",
        accepted,
        rejected,
        response: info?.response || "",
      };
    } catch (err) {
      return {
        ok: false,
        error: sanitizeSmtpError(err, smtpConfig),
      };
    }
  }

  function close() {
    if (activeTransport && typeof activeTransport.close === "function") {
      activeTransport.close();
    }
  }

  return {
    isConfigured,
    verifyConnection,
    sendEmail,
    close,
  };
}
