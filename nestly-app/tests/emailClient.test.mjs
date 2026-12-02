import test from "node:test";
import assert from "node:assert/strict";
import {
  getEmailEndpoint,
  notifyCommunityInvite,
  notifyIssueReported,
  notifyModerationAlert,
  notifyServiceBooking,
  sendTransactionalEmail,
} from "../src/services/emailClient.js";

test("returns skipped=true immediately when EXPO_PUBLIC_EMAIL_ENDPOINT is unset", async () => {
  const prev = process.env.EXPO_PUBLIC_EMAIL_ENDPOINT;
  delete process.env.EXPO_PUBLIC_EMAIL_ENDPOINT;
  try {
    assert.equal(getEmailEndpoint(), "");
    const res = await sendTransactionalEmail({
      to: "user@example.com",
      subject: "Hello",
      text: "World",
    });
    assert.deepEqual(res, {
      ok: false,
      skipped: true,
      reason: "EMAIL_ENDPOINT_NOT_CONFIGURED",
    });
  } finally {
    if (prev !== undefined) process.env.EXPO_PUBLIC_EMAIL_ENDPOINT = prev;
  }
});

test("posts JSON payload to /api/email/send and returns parsed response", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, messageId: "<msg-123@nestly.test>", accepted: ["a@example.com"] };
      },
    };
  };

  const res = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    { endpoint: "http://localhost:4001/", apiKey: "client-key", fetchImpl: mockFetch }
  );

  assert.equal(res.ok, true);
  assert.equal(res.skipped, false);
  assert.equal(res.messageId, "<msg-123@nestly.test>");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://localhost:4001/api/email/send");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[0].init.headers["x-api-key"], "client-key");
});

test("handles HTTP error responses and network/timeout failures gracefully without throwing", async () => {
  const errorFetch = async () => ({
    ok: false,
    status: 502,
    async json() {
      return { ok: false, error: { code: "SMTP_DELIVERY_FAILED", message: "Upstream rejected" } };
    },
  });

  const httpErr = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    { endpoint: "http://localhost:4001/api/email/send", fetchImpl: errorFetch }
  );
  assert.equal(httpErr.ok, false);
  assert.equal(httpErr.status, 502);
  assert.equal(httpErr.error.code, "SMTP_DELIVERY_FAILED");

  const netErr = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    {
      endpoint: "http://localhost:4001",
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      },
    }
  );
  assert.equal(netErr.ok, false);
  assert.equal(netErr.error.code, "NETWORK_ERROR");

  const timeoutErr = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    {
      endpoint: "http://localhost:4001",
      timeoutMs: 10,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
    }
  );
  assert.equal(timeoutErr.ok, false);
  assert.equal(timeoutErr.error.code, "REQUEST_TIMEOUT");
});

test("domain helpers skip when recipient is missing and build expected template payloads", async () => {
  const skipped = await notifyIssueReported(
    { issueId: "NEST-1", category: "Water", description: "Leak" },
    { endpoint: "http://localhost:4001", fetchImpl: async () => assert.fail("should not fetch") }
  );
  assert.deepEqual(skipped, { ok: false, skipped: true, reason: "NO_RECIPIENT" });

  const sentPayloads = [];
  const captureFetch = async (_url, init) => {
    sentPayloads.push(JSON.parse(init.body));
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, messageId: "ok-1" };
      },
    };
  };

  await notifyIssueReported(
    {
      to: "lead@nestly.test",
      replyTo: "resident@nestly.test",
      issueId: "NEST-2",
      communityName: "Oakridge",
      category: "Lift",
      priority: "Urgent",
      description: "Elevator stuck",
      reporterName: "Asha",
    },
    { endpoint: "http://localhost:4001", fetchImpl: captureFetch }
  );

  await notifyServiceBooking(
    {
      to: "provider@nestly.test",
      serviceName: "Kiran Plumbing",
      category: "Plumber",
      flatNumber: "A-101",
      timeSlot: "Tomorrow 10 AM",
      bookingNote: "Tap replacement",
      providerPhone: "9876543210",
      residentName: "Vikram",
    },
    { endpoint: "http://localhost:4001", fetchImpl: captureFetch }
  );

  await notifyCommunityInvite(
    {
      to: "friend@nestly.test",
      inviterName: "Meera",
      communityName: "Oakridge",
      shareUrl: "https://nestly.app/join?communityId=1",
      deepLink: "nestly://join?communityId=1",
    },
    { endpoint: "http://localhost:4001", fetchImpl: captureFetch }
  );

  await notifyModerationAlert(
    {
      to: "mod@nestly.test",
      postId: "post-99",
      communityName: "Oakridge",
      reason: "Spam or Advertising",
      details: "Promo link",
      reportCount: 3,
      autoHidden: true,
    },
    { endpoint: "http://localhost:4001", fetchImpl: captureFetch }
  );

  assert.equal(sentPayloads.length, 4);
  assert.equal(sentPayloads[0].template, "issue_report");
  assert.equal(sentPayloads[0].data.issueId, "NEST-2");
  assert.equal(sentPayloads[1].template, "service_booking");
  assert.equal(sentPayloads[1].data.flatNumber, "A-101");
  assert.equal(sentPayloads[2].template, "community_invite");
  assert.equal(sentPayloads[2].data.deepLink, "nestly://join?communityId=1");
  assert.equal(sentPayloads[3].template, "moderation_alert");
  assert.equal(sentPayloads[3].data.autoHidden, true);
});

test("rejects HTTP 200 non-JSON HTML responses and JSON ok=false payloads as structured errors", async () => {
  const html200Fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      throw new SyntaxError("Unexpected token '<', \"<html>...\" is not valid JSON");
    },
  });

  const htmlRes = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    { endpoint: "http://localhost:4001", fetchImpl: html200Fetch }
  );
  assert.equal(htmlRes.ok, false);
  assert.equal(htmlRes.skipped, false);
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.error.code, "INVALID_RESPONSE");

  const okFalseFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { ok: false, error: { code: "UPSTREAM_REJECTED", message: "Rejected" } };
    },
  });

  const okFalseRes = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    { endpoint: "http://localhost:4001", fetchImpl: okFalseFetch }
  );
  assert.equal(okFalseRes.ok, false);
  assert.equal(okFalseRes.status, 200);
  assert.equal(okFalseRes.error.code, "UPSTREAM_REJECTED");

  const captivePortalFetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { status: "captive-portal" };
    },
  });

  const captiveRes = await sendTransactionalEmail(
    { to: "a@example.com", subject: "Test", text: "Body" },
    { endpoint: "http://localhost:4001", fetchImpl: captivePortalFetch }
  );
  assert.deepEqual(captiveRes, {
    ok: false,
    skipped: false,
    status: 200,
    error: {
      code: "INVALID_RESPONSE",
      message: "Email endpoint returned an unexpected JSON response.",
    },
  });
});
