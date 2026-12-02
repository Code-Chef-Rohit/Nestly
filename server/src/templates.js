import { hasControlChars, isValidEmailAddress } from "./config.js";

export class TemplateError extends Error {
  constructor(message) {
    super(message);
    this.name = "TemplateError";
    this.code = "VALIDATION_ERROR";
  }
}

export const TEMPLATE_NAMES = Object.freeze([
  "issue_report",
  "service_booking",
  "community_invite",
  "moderation_alert",
  "support_request",
  "generic",
]);

export function escapeHtml(value) {
  if (value === undefined || value === null) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanSingleLine(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  const trimmed = String(value).replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, " ").trim();
  return trimmed || fallback;
}

function cleanMultiline(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  const cleaned = String(value).replace(/\0/g, "").trim();
  return cleaned || fallback;
}

function isSafeLinkUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  return /^(?:https?:\/\/|nestly:\/\/)/i.test(url.trim());
}

function wrapHtmlLayout(title, bodyHtml) {
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    "</head>",
    '<body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px;border:1px solid #e2e8f0;">',
    '<div style="font-size:18px;font-weight:700;color:#0d7a5f;margin-bottom:16px;">Nestly Neighbourhood</div>',
    bodyHtml,
    '<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px;" />',
    '<p style="font-size:12px;color:#64748b;margin:0;">Sent via Nestly transactional email service.</p>',
    "</div>",
    "</body>",
    "</html>",
  ].join("\n");
}

function renderIssueReport(data) {
  const category = cleanSingleLine(data.category);
  const description = cleanMultiline(data.description);
  if (!category) throw new TemplateError("issue_report requires data.category");
  if (!description) throw new TemplateError("issue_report requires data.description");

  const issueId = cleanSingleLine(data.issueId, "N/A");
  const communityName = cleanSingleLine(data.communityName, "Nestly Community");
  const priority = cleanSingleLine(data.priority, "Normal");
  const reporterName = cleanSingleLine(data.reporterName, "Neighbour");

  const priorityTag = priority.toLowerCase() !== "normal" ? ` [${priority.toUpperCase()}]` : "";
  const subject = `[Nestly${priorityTag}] Issue #${issueId}: ${category}`;

  const text = [
    `New issue reported in ${communityName}`,
    `Ticket ID: #${issueId}`,
    `Category: ${category}`,
    `Priority: ${priority}`,
    `Reported by: ${reporterName}`,
    "",
    "Description:",
    description,
  ].join("\n");

  const html = wrapHtmlLayout(
    subject,
    [
      `<h2 style="margin:0 0 12px;font-size:18px;">Issue Report #${escapeHtml(issueId)}</h2>`,
      `<p style="margin:0 0 8px;"><strong>Community:</strong> ${escapeHtml(communityName)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Category:</strong> ${escapeHtml(category)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Priority:</strong> ${escapeHtml(priority)}</p>`,
      `<p style="margin:0 0 16px;"><strong>Reported by:</strong> ${escapeHtml(reporterName)}</p>`,
      '<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">',
      `<strong>Description:</strong><br /><p style="margin:8px 0 0;white-space:pre-wrap;">${escapeHtml(description)}</p>`,
      "</div>",
    ].join("\n")
  );

  return { subject, text, html };
}

function renderServiceBooking(data) {
  const serviceName = cleanSingleLine(data.serviceName);
  const flatNumber = cleanSingleLine(data.flatNumber);
  if (!serviceName) throw new TemplateError("service_booking requires data.serviceName");
  if (!flatNumber) throw new TemplateError("service_booking requires data.flatNumber");

  const category = cleanSingleLine(data.category, "Home Service");
  const timeSlot = cleanSingleLine(data.timeSlot, "As soon as possible");
  const bookingNote = cleanMultiline(data.bookingNote, "None provided");
  const providerPhone = cleanSingleLine(data.providerPhone, "N/A");
  const residentName = cleanSingleLine(data.residentName, "Neighbour");

  const subject = `[Nestly] Service Booking Request: ${serviceName}`;

  const text = [
    `Service booking request for ${serviceName} (${category})`,
    `Resident: ${residentName}`,
    `Location / Flat: ${flatNumber}`,
    `Preferred Time Slot: ${timeSlot}`,
    `Provider Phone: ${providerPhone}`,
    `Notes: ${bookingNote}`,
  ].join("\n");

  const html = wrapHtmlLayout(
    subject,
    [
      `<h2 style="margin:0 0 12px;font-size:18px;">Service Booking Confirmation</h2>`,
      `<p style="margin:0 0 8px;"><strong>Service:</strong> ${escapeHtml(serviceName)} (${escapeHtml(category)})</p>`,
      `<p style="margin:0 0 8px;"><strong>Resident:</strong> ${escapeHtml(residentName)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Location / Flat:</strong> ${escapeHtml(flatNumber)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Preferred Time:</strong> ${escapeHtml(timeSlot)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Provider Phone:</strong> ${escapeHtml(providerPhone)}</p>`,
      `<p style="margin:12px 0 0;"><strong>Notes:</strong><br />${escapeHtml(bookingNote)}</p>`,
    ].join("\n")
  );

  return { subject, text, html };
}

function renderCommunityInvite(data) {
  const communityName = cleanSingleLine(data.communityName);
  if (!communityName) throw new TemplateError("community_invite requires data.communityName");

  const inviterName = cleanSingleLine(data.inviterName, "A neighbour");
  const shareUrl = cleanSingleLine(data.shareUrl, "");
  const deepLink = cleanSingleLine(data.deepLink, "");

  if (shareUrl && !isSafeLinkUrl(shareUrl)) {
    throw new TemplateError("community_invite shareUrl must use http://, https://, or nestly://");
  }
  if (deepLink && !isSafeLinkUrl(deepLink)) {
    throw new TemplateError("community_invite deepLink must use http://, https://, or nestly://");
  }

  const subject = `${inviterName} invited you to join ${communityName} on Nestly`;

  const lines = [
    `${inviterName} has invited you to join ${communityName} on Nestly.`,
  ];
  if (shareUrl) lines.push(`Web Link: ${shareUrl}`);
  if (deepLink) lines.push(`App Link: ${deepLink}`);
  const text = lines.join("\n\n");

  const linkParts = [];
  if (shareUrl) {
    linkParts.push(
      `<p style="margin:12px 0;"><a href="${escapeHtml(shareUrl)}" style="display:inline-block;padding:10px 16px;background:#0d7a5f;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">Join ${escapeHtml(communityName)}</a></p>`
    );
  }
  if (deepLink) {
    linkParts.push(
      `<p style="margin:8px 0;font-size:13px;color:#475569;">Open in Nestly app: <a href="${escapeHtml(deepLink)}">${escapeHtml(deepLink)}</a></p>`
    );
  }

  const html = wrapHtmlLayout(
    subject,
    [
      `<h2 style="margin:0 0 12px;font-size:18px;">You're invited to ${escapeHtml(communityName)}</h2>`,
      `<p style="margin:0 0 12px;">${escapeHtml(inviterName)} invited you to connect with neighbours, share updates, and access local services on Nestly.</p>`,
      ...linkParts,
    ].join("\n")
  );

  return { subject, text, html };
}

function renderModerationAlert(data) {
  const postId = cleanSingleLine(data.postId);
  const reason = cleanSingleLine(data.reason);
  if (!postId) throw new TemplateError("moderation_alert requires data.postId");
  if (!reason) throw new TemplateError("moderation_alert requires data.reason");

  const communityName = cleanSingleLine(data.communityName, "Nestly Community");
  const details = cleanMultiline(data.details, "No additional details provided.");
  const rawReportCount =
    data.reportCount === "" || data.reportCount === null || data.reportCount === undefined
      ? NaN
      : Number(data.reportCount);
  const reportCount =
    Number.isFinite(rawReportCount) && rawReportCount > 0 ? Math.floor(rawReportCount) : 1;
  const autoHidden = Boolean(data.autoHidden);

  const subject = `[Nestly Moderation${autoHidden ? " - AUTO-HIDDEN" : ""}] Post ${postId} reported`;

  const text = [
    `Moderation alert in ${communityName}`,
    `Post ID: ${postId}`,
    `Reason: ${reason}`,
    `Total Reports: ${reportCount}`,
    `Auto-Hidden: ${autoHidden ? "Yes" : "No"}`,
    "",
    "Reporter Details:",
    details,
  ].join("\n");

  const html = wrapHtmlLayout(
    subject,
    [
      `<h2 style="margin:0 0 12px;font-size:18px;">Community Moderation Alert</h2>`,
      `<p style="margin:0 0 8px;"><strong>Community:</strong> ${escapeHtml(communityName)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Post ID:</strong> ${escapeHtml(postId)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Reason:</strong> ${escapeHtml(reason)}</p>`,
      `<p style="margin:0 0 8px;"><strong>Report Count:</strong> ${escapeHtml(reportCount)}</p>`,
      `<p style="margin:0 0 12px;"><strong>Auto-Hidden:</strong> ${autoHidden ? "Yes" : "No"}</p>`,
      `<p style="margin:0;"><strong>Details:</strong><br />${escapeHtml(details)}</p>`,
    ].join("\n")
  );

  return { subject, text, html };
}

function renderSupportRequest(data) {
  const message = cleanMultiline(data.message);
  if (!message) throw new TemplateError("support_request requires data.message");

  const senderName = cleanSingleLine(data.senderName, "Nestly Resident");
  const senderEmail = cleanSingleLine(data.senderEmail, "");
  if (senderEmail && !isValidEmailAddress(senderEmail)) {
    throw new TemplateError("support_request data.senderEmail must be a valid email address");
  }
  const communityName = cleanSingleLine(data.communityName, "Nestly Community");
  const userSubject = cleanSingleLine(data.subject, "Resident Support Request");
  const subject = `[Nestly Support] ${userSubject}`;

  const text = [
    `Support request from ${senderName}${senderEmail ? ` (${senderEmail})` : ""}`,
    `Community: ${communityName}`,
    `Topic: ${userSubject}`,
    "",
    "Message:",
    message,
  ].join("\n");

  const html = wrapHtmlLayout(
    subject,
    [
      `<h2 style="margin:0 0 12px;font-size:18px;">Resident Support Request</h2>`,
      `<p style="margin:0 0 8px;"><strong>From:</strong> ${escapeHtml(senderName)}${senderEmail ? ` (${escapeHtml(senderEmail)})` : ""}</p>`,
      `<p style="margin:0 0 8px;"><strong>Community:</strong> ${escapeHtml(communityName)}</p>`,
      `<p style="margin:0 0 12px;"><strong>Topic:</strong> ${escapeHtml(userSubject)}</p>`,
      `<div style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;"><p style="margin:0;white-space:pre-wrap;">${escapeHtml(message)}</p></div>`,
    ].join("\n")
  );

  return { subject, text, html };
}

function renderGeneric(data) {
  const rawSubject = data.subject;
  if (typeof rawSubject !== "string" || !rawSubject.trim()) {
    throw new TemplateError("generic template requires a non-empty subject");
  }
  if (hasControlChars(rawSubject)) {
    throw new TemplateError("subject contains invalid control characters");
  }

  const text = typeof data.text === "string" && data.text.trim() ? data.text : "";
  const html = typeof data.html === "string" && data.html.trim() ? data.html : "";
  if (!text && !html) {
    throw new TemplateError("generic template requires non-empty text or html content");
  }

  return {
    subject: rawSubject.trim(),
    ...(text ? { text } : {}),
    ...(html ? { html } : {}),
  };
}

export function renderTemplate(templateName, data = {}) {
  if (typeof templateName !== "string" || !templateName.trim()) {
    throw new TemplateError("Template name is required");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new TemplateError("Template data must be a plain object");
  }

  switch (templateName.trim()) {
    case "issue_report":
      return renderIssueReport(data);
    case "service_booking":
      return renderServiceBooking(data);
    case "community_invite":
      return renderCommunityInvite(data);
    case "moderation_alert":
      return renderModerationAlert(data);
    case "support_request":
      return renderSupportRequest(data);
    case "generic":
      return renderGeneric(data);
    default:
      throw new TemplateError(
        `Unknown email template "${templateName}". Supported templates: ${TEMPLATE_NAMES.join(", ")}`
      );
  }
}
