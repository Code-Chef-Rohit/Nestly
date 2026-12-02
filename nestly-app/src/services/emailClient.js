const DEFAULT_TIMEOUT_MS = 5000;

export function getEmailEndpoint(overrideEndpoint) {
  const raw =
    overrideEndpoint !== undefined
      ? overrideEndpoint
      : typeof process !== "undefined" && process.env
        ? process.env.EXPO_PUBLIC_EMAIL_ENDPOINT
        : "";
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\/+$/, "");
}

function buildSendUrl(endpoint) {
  if (/\/api\/email\/send$/i.test(endpoint)) {
    return endpoint;
  }
  return `${endpoint}/api/email/send`;
}

function hasValidRecipient(to) {
  if (typeof to === "string") return Boolean(to.trim());
  if (Array.isArray(to)) return to.some((entry) => typeof entry === "string" && entry.trim());
  return false;
}

export async function sendTransactionalEmail(payload, options = {}) {
  const endpoint = getEmailEndpoint(options.endpoint);
  if (!endpoint) {
    return {
      ok: false,
      skipped: true,
      reason: "EMAIL_ENDPOINT_NOT_CONFIGURED",
    };
  }

  const fetchImpl =
    options.fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) {
    return {
      ok: false,
      skipped: true,
      reason: "FETCH_UNAVAILABLE",
    };
  }

  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : DEFAULT_TIMEOUT_MS;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const headers = {
      "Content-Type": "application/json",
      ...(options.apiKey ? { "x-api-key": options.apiKey } : {}),
    };

    const response = await fetchImpl(buildSendUrl(endpoint), {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      return {
        ok: false,
        skipped: false,
        status: response.status,
        error: data?.error || {
          code: "HTTP_ERROR",
          message: `Email service responded with status ${response.status}`,
        },
      };
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return {
        ok: false,
        skipped: false,
        status: response.status,
        error: {
          code: "INVALID_RESPONSE",
          message: "Email service returned an invalid non-JSON response.",
        },
      };
    }

    if (data.ok === false) {
      return {
        ok: false,
        skipped: false,
        status: response.status,
        error: data.error || {
          code: "INVALID_RESPONSE",
          message: "Email service reported failure.",
        },
      };
    }

    if (data.ok !== true) {
      return {
        ok: false,
        skipped: false,
        status: response.status,
        error: {
          code: "INVALID_RESPONSE",
          message: "Email endpoint returned an unexpected JSON response.",
        },
      };
    }

    return {
      ok: true,
      skipped: false,
      ...data,
    };
  } catch (err) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      skipped: false,
      error: {
        code: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
        message: err?.message || "Failed to reach email service.",
      },
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function notifyIssueReported(
  {
    to,
    replyTo,
    issueId,
    communityName,
    category,
    priority,
    description,
    reporterName,
  } = {},
  options = {}
) {
  if (!hasValidRecipient(to)) {
    return { ok: false, skipped: true, reason: "NO_RECIPIENT" };
  }
  return sendTransactionalEmail(
    {
      template: "issue_report",
      to,
      ...(replyTo ? { replyTo } : {}),
      data: {
        issueId,
        communityName,
        category,
        priority,
        description,
        reporterName,
      },
    },
    options
  );
}

export async function notifyServiceBooking(
  {
    to,
    replyTo,
    serviceName,
    category,
    flatNumber,
    timeSlot,
    bookingNote,
    providerPhone,
    residentName,
  } = {},
  options = {}
) {
  if (!hasValidRecipient(to)) {
    return { ok: false, skipped: true, reason: "NO_RECIPIENT" };
  }
  return sendTransactionalEmail(
    {
      template: "service_booking",
      to,
      ...(replyTo ? { replyTo } : {}),
      data: {
        serviceName,
        category,
        flatNumber,
        timeSlot,
        bookingNote,
        providerPhone,
        residentName,
      },
    },
    options
  );
}

export async function notifyCommunityInvite(
  { to, replyTo, inviterName, communityName, shareUrl, deepLink } = {},
  options = {}
) {
  if (!hasValidRecipient(to)) {
    return { ok: false, skipped: true, reason: "NO_RECIPIENT" };
  }
  return sendTransactionalEmail(
    {
      template: "community_invite",
      to,
      ...(replyTo ? { replyTo } : {}),
      data: {
        inviterName,
        communityName,
        shareUrl,
        deepLink,
      },
    },
    options
  );
}

export async function notifyModerationAlert(
  {
    to,
    replyTo,
    postId,
    communityName,
    reason,
    details,
    reportCount,
    autoHidden,
  } = {},
  options = {}
) {
  if (!hasValidRecipient(to)) {
    return { ok: false, skipped: true, reason: "NO_RECIPIENT" };
  }
  return sendTransactionalEmail(
    {
      template: "moderation_alert",
      to,
      ...(replyTo ? { replyTo } : {}),
      data: {
        postId,
        communityName,
        reason,
        details,
        reportCount,
        autoHidden,
      },
    },
    options
  );
}
