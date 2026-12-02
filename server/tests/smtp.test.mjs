import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { loadConfig, ConfigError } from "../src/config.js";
import { renderTemplate, escapeHtml, TEMPLATE_NAMES } from "../src/templates.js";
import { createMailer } from "../src/mailer.js";
import { createEmailServer, createRateLimiter } from "../src/server.js";

/**
 * Minimal RFC-compliant in-process TCP SMTP test server using node:net.
 * Supports EHLO/HELO, AUTH PLAIN, AUTH LOGIN, MAIL FROM, RCPT TO, DATA, RSET, NOOP, QUIT.
 */
function startLocalSmtpServer(options = {}) {
  const receivedMessages = [];
  const rcptCommands = [];
  let mode = options.mode || "accept"; // "accept" | "rejectAuth" | "rejectRecipient"
  const expectedUser = options.expectedUser || "test-user";
  const expectedPass = options.expectedPass || "test-pass";

  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let state = "COMMAND"; // COMMAND | AUTH_LOGIN_USER | AUTH_LOGIN_PASS | DATA
    let authUser = "";
    let mailFrom = "";
    let rcptTo = [];
    let dataLines = [];

    const writeLine = (line) => {
      if (!socket.destroyed) socket.write(`${line}\r\n`);
    };

    writeLine("220 localhost ESMTP NestlyTestSMTP");

    socket.on("data", (chunk) => {
      buffer += chunk;
      while (true) {
        const idx = buffer.indexOf("\r\n");
        if (idx === -1) break;
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (state === "DATA") {
          if (line === ".") {
            state = "COMMAND";
            const rawMessage = dataLines.join("\r\n");
            receivedMessages.push({
              mailFrom,
              rcptTo: [...rcptTo],
              raw: rawMessage,
            });
            dataLines = [];
            writeLine("250 2.0.0 OK queued as test-msg-001");
          } else {
            dataLines.push(line.startsWith("..") ? line.slice(1) : line);
          }
          continue;
        }

        if (state === "AUTH_LOGIN_USER") {
          authUser = Buffer.from(line.trim(), "base64").toString("utf8");
          state = "AUTH_LOGIN_PASS";
          writeLine("334 UGFzc3dvcmQ6");
          continue;
        }

        if (state === "AUTH_LOGIN_PASS") {
          const pass = Buffer.from(line.trim(), "base64").toString("utf8");
          state = "COMMAND";
          if (mode === "rejectAuth" || authUser !== expectedUser || pass !== expectedPass) {
            writeLine("535 5.7.8 Authentication credentials invalid");
          } else {
            writeLine("235 2.7.0 Authentication successful");
          }
          continue;
        }

        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) {
          writeLine("250-localhost");
          writeLine("250-SIZE 10485760");
          writeLine("250 AUTH PLAIN LOGIN");
        } else if (upper.startsWith("HELO")) {
          writeLine("250 localhost");
        } else if (upper.startsWith("AUTH PLAIN")) {
          const token = line.slice("AUTH PLAIN".length).trim();
          const decoded = Buffer.from(token, "base64").toString("utf8");
          const parts = decoded.split("\0");
          const user = parts[1] ?? "";
          const pass = parts[2] ?? "";
          if (mode === "rejectAuth" || user !== expectedUser || pass !== expectedPass) {
            writeLine("535 5.7.8 Authentication credentials invalid");
          } else {
            writeLine("235 2.7.0 Authentication successful");
          }
        } else if (upper === "AUTH LOGIN") {
          state = "AUTH_LOGIN_USER";
          writeLine("334 VXNlcm5hbWU6");
        } else if (upper.startsWith("MAIL FROM:")) {
          mailFrom = line.slice("MAIL FROM:".length).trim();
          rcptTo = [];
          writeLine("250 2.1.0 Ok");
        } else if (upper.startsWith("RCPT TO:")) {
          const rcptArg = line.slice("RCPT TO:".length).trim();
          rcptCommands.push(rcptArg);
          if (mode === "rejectRecipient") {
            writeLine("550 5.1.1 Recipient address rejected: User unknown");
          } else {
            rcptTo.push(rcptArg);
            writeLine("250 2.1.5 Ok");
          }
        } else if (upper === "DATA") {
          state = "DATA";
          dataLines = [];
          writeLine("354 End data with <CR><LF>.<CR><LF>");
        } else if (upper === "RSET") {
          mailFrom = "";
          rcptTo = [];
          dataLines = [];
          writeLine("250 2.0.0 Ok");
        } else if (upper === "NOOP") {
          writeLine("250 2.0.0 Ok");
        } else if (upper === "QUIT") {
          writeLine("221 2.0.0 Bye");
          socket.end();
        } else {
          writeLine("502 5.5.2 Error: command not recognized");
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        receivedMessages,
        rcptCommands,
        setMode(nextMode) {
          mode = nextMode;
        },
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

function listenHttp(server) {
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

// ---------------------------------------------------------------------------
// 1. Config parsing & validation tests
// ---------------------------------------------------------------------------
test("loadConfig validates missing SMTP env vars without leaking secret values", () => {
  const secretPass = "super-secret-smtp-password-123";
  const secretApiKey = "super-secret-api-key-456";

  assert.throws(
    () =>
      loadConfig({
        SMTP_PASS: secretPass,
        EMAIL_API_KEY: secretApiKey,
      }),
    (err) => {
      assert.ok(err instanceof ConfigError);
      assert.match(err.message, /SMTP_HOST/);
      assert.match(err.message, /SMTP_USER/);
      assert.match(err.message, /SMTP_FROM/);
      assert.ok(!err.message.includes(secretPass), "Must never leak SMTP_PASS");
      assert.ok(!err.message.includes(secretApiKey), "Must never leak EMAIL_API_KEY");
      return true;
    }
  );
});

test("loadConfig rejects invalid ports and non-boolean SMTP_SECURE without leaking pass", () => {
  const secretPass = "my-secret-pass-987";

  for (const badPort of ["abc", "0", "65536", "-5", "58.7"]) {
    assert.throws(
      () =>
        loadConfig({
          SMTP_HOST: "smtp.example.com",
          SMTP_PORT: badPort,
          SMTP_USER: "mailer@example.com",
          SMTP_PASS: secretPass,
          SMTP_FROM: "noreply@example.com",
        }),
      (err) => {
        assert.match(err.message, /SMTP_PORT/);
        assert.ok(!err.message.includes(secretPass));
        return true;
      }
    );
  }

  assert.throws(
    () =>
      loadConfig({
        SMTP_HOST: "smtp.example.com",
        SMTP_PORT: "587",
        SMTP_SECURE: "maybe",
        SMTP_USER: "mailer@example.com",
        SMTP_PASS: secretPass,
        SMTP_FROM: "noreply@example.com",
      }),
    /SMTP_SECURE/
  );
});

test("loadConfig infers SMTP_SECURE=true for port 465, supports aliases and from-name", () => {
  const cfg465 = loadConfig({
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "465",
    SMTP_USER: "user@example.com",
    SMTP_PASSWORD: "alias-password",
    SMTP_FROM_EMAIL: "noreply@nestly.app",
    SMTP_FROM_NAME: "Nestly Alerts",
  });

  assert.equal(cfg465.smtp.configured, true);
  assert.equal(cfg465.smtp.port, 465);
  assert.equal(cfg465.smtp.secure, true);
  assert.equal(cfg465.smtp.pass, "alias-password");
  assert.equal(cfg465.smtp.from, '"Nestly Alerts" <noreply@nestly.app>');

  const cfgOverride = loadConfig({
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "465",
    SMTP_SECURE: "false",
    SMTP_USER: "user@example.com",
    SMTP_PASS: "pw",
    SMTP_FROM: "noreply@nestly.app",
  });
  assert.equal(cfgOverride.smtp.secure, false);
});

// ---------------------------------------------------------------------------
// 2. Template rendering & HTML escaping tests
// ---------------------------------------------------------------------------
test("renderTemplate escapes HTML payloads across Nestly transactional templates", () => {
  const xss = `<script>alert("xss")</script> & 'quote'`;
  const issue = renderTemplate("issue_report", {
    issueId: "NEST-404",
    communityName: `Greenwood ${xss}`,
    category: "Water",
    priority: "Urgent",
    description: `Pipe burst ${xss}`,
    reporterName: `Asha ${xss}`,
  });
  assert.ok(issue.subject.includes("[URGENT]"));
  assert.ok(!issue.html.includes("<script>"));
  assert.ok(issue.html.includes(escapeHtml(xss)));

  const booking = renderTemplate("service_booking", {
    serviceName: "Kiran Plumbing",
    category: "Plumber",
    flatNumber: "B-204",
    timeSlot: "5:00 PM",
    bookingNote: `Tap leak ${xss}`,
    providerPhone: "9876543210",
    residentName: "Rohan",
  });
  assert.match(booking.subject, /Kiran Plumbing/);
  assert.ok(!booking.html.includes("<script>"));

  const invite = renderTemplate("community_invite", {
    inviterName: "Meera",
    communityName: "Sunrise Enclave",
    shareUrl: "https://nestly.app/join?communityId=abc",
    deepLink: "nestly://join?communityId=abc",
  });
  assert.match(invite.html, /https:\/\/nestly\.app\/join\?communityId=abc/);
  assert.match(invite.html, /nestly:\/\/join\?communityId=abc/);

  const mod = renderTemplate("moderation_alert", {
    postId: "post-1",
    communityName: "Sunrise Enclave",
    reason: "Spam or Advertising",
    details: xss,
    reportCount: 3,
    autoHidden: true,
  });
  assert.ok(mod.subject.includes("AUTO-HIDDEN"));
  assert.ok(!mod.html.includes("<script>"));

  const support = renderTemplate("support_request", {
    senderName: "Ananya",
    senderEmail: "ananya@example.com",
    communityName: "Sunrise Enclave",
    subject: "Account help",
    message: `Need assistance ${xss}`,
  });
  assert.match(support.subject, /Account help/);
  assert.ok(!support.html.includes("<script>"));

  assert.equal(TEMPLATE_NAMES.length, 6);
});

test("renderTemplate rejects unknown template names and unsafe invite URLs", () => {
  assert.throws(() => renderTemplate("nonexistent_template", {}), /Unknown email template/);
  assert.throws(
    () =>
      renderTemplate("community_invite", {
        communityName: "Test",
        shareUrl: "javascript:alert(1)",
      }),
    /http:\/\/, https:\/\/, or nestly:\/\//
  );
});

// ---------------------------------------------------------------------------
// 3. Header injection & recipient validation tests
// ---------------------------------------------------------------------------
test("mailer rejects CR/LF header injection and invalid email recipients", async () => {
  const mailer = createMailer({
    smtpConfig: {
      configured: true,
      host: "127.0.0.1",
      port: 587,
      secure: false,
      user: "u",
      pass: "p",
      from: "noreply@nestly.test",
    },
    transport: {
      async sendMail() {
        throw new Error("Should not be called on validation failure");
      },
    },
  });

  const injectedTo = await mailer.sendEmail({
    to: "user@example.com\r\nBcc: attacker@evil.com",
    subject: "Hello",
    text: "Body",
  });
  assert.equal(injectedTo.ok, false);
  assert.equal(injectedTo.error.code, "VALIDATION_ERROR");

  const injectedReplyTo = await mailer.sendEmail({
    to: "user@example.com",
    replyTo: "reply@example.com\nX-Injected: yes",
    subject: "Hello",
    text: "Body",
  });
  assert.equal(injectedReplyTo.ok, false);
  assert.equal(injectedReplyTo.error.code, "VALIDATION_ERROR");

  const injectedSubject = await mailer.sendEmail({
    to: "user@example.com",
    subject: "Hello\r\nBcc: evil@example.com",
    text: "Body",
  });
  assert.equal(injectedSubject.ok, false);
  assert.equal(injectedSubject.error.code, "VALIDATION_ERROR");

  const badEmail = await mailer.sendEmail({
    to: "not-an-email",
    subject: "Hello",
    text: "Body",
  });
  assert.equal(badEmail.ok, false);
  assert.equal(badEmail.error.code, "VALIDATION_ERROR");

  const tooMany = await mailer.sendEmail({
    to: Array.from({ length: 25 }, (_, i) => `user${i}@example.com`),
    subject: "Hello",
    text: "Body",
  });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.code, "VALIDATION_ERROR");
});

// ---------------------------------------------------------------------------
// 4. Real local TCP SMTP server delivery & error tests
// ---------------------------------------------------------------------------
test("mailer delivers real email over TCP via nodemailer to local SMTP server and handles SMTP errors", async () => {
  const smtpServer = await startLocalSmtpServer({
    expectedUser: "smtp-user",
    expectedPass: "smtp-secret-xyz",
  });

  try {
    const cfg = loadConfig({
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(smtpServer.port),
      SMTP_SECURE: "false",
      SMTP_USER: "smtp-user",
      SMTP_PASS: "smtp-secret-xyz",
      SMTP_FROM: "noreply@nestly.test",
      SMTP_FROM_NAME: "Nestly",
    });

    const mailer = createMailer({ smtpConfig: cfg.smtp });

    const verified = await mailer.verifyConnection();
    assert.equal(verified.ok, true);

    const res = await mailer.sendEmail({
      template: "issue_report",
      to: "resident@nestly.test",
      replyTo: "support@nestly.test",
      data: {
        issueId: "NEST-777",
        communityName: "Oakridge Residency",
        category: "Water",
        priority: "Urgent",
        description: "Main valve pressure drop in Tower A.",
        reporterName: "Vikram",
      },
    });

    assert.equal(res.ok, true);
    assert.ok(res.messageId);
    assert.deepEqual(res.accepted, ["resident@nestly.test"]);
    assert.equal(res.rejected.length, 0);

    assert.equal(smtpServer.receivedMessages.length, 1);
    const captured = smtpServer.receivedMessages[0];
    assert.equal(captured.mailFrom, "<noreply@nestly.test>");
    assert.deepEqual(captured.rcptTo, ["<resident@nestly.test>"]);
    assert.match(captured.raw, /Subject: \[Nestly \[URGENT\]\] Issue #NEST-777: Water/);
    assert.match(captured.raw, /Main valve pressure drop in Tower A\./);

    // Real SMTP auth rejection (535)
    smtpServer.setMode("rejectAuth");
    const authFail = await mailer.sendEmail({
      to: "resident@nestly.test",
      subject: "Should fail auth",
      text: "Hello",
    });
    assert.equal(authFail.ok, false);
    assert.equal(authFail.error.code, "SMTP_AUTH_FAILED");
    assert.equal(authFail.error.retryable, false);
    assert.ok(!authFail.error.message.includes("smtp-secret-xyz"));

    // Real SMTP recipient rejection (550)
    smtpServer.setMode("rejectRecipient");
    const rcptFail = await mailer.sendEmail({
      to: "unknown@nestly.test",
      subject: "Should fail rcpt",
      text: "Hello",
    });
    assert.equal(rcptFail.ok, false);
    assert.equal(rcptFail.error.retryable, false);

    mailer.close();
  } finally {
    await smtpServer.close();
  }

  // Closed port -> ECONNREFUSED retryable error
  const closedCfg = loadConfig({
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpServer.port),
    SMTP_SECURE: "false",
    SMTP_USER: "smtp-user",
    SMTP_PASS: "smtp-secret-xyz",
    SMTP_FROM: "noreply@nestly.test",
    SMTP_CONNECTION_TIMEOUT_MS: "1000",
  });
  const closedMailer = createMailer({ smtpConfig: closedCfg.smtp });
  const connFail = await closedMailer.sendEmail({
    to: "resident@nestly.test",
    subject: "Closed port",
    text: "Hello",
  });
  assert.equal(connFail.ok, false);
  assert.equal(connFail.error.retryable, true);
  closedMailer.close();
});

// ---------------------------------------------------------------------------
// 5. Mock transport edge-case tests
// ---------------------------------------------------------------------------
test("mailer handles mock transport rejected recipients, timeouts, and secret scrubbing", async () => {
  const baseConfig = {
    configured: true,
    host: "smtp.example.com",
    port: 587,
    secure: false,
    user: "secret-user-name",
    pass: "ultra-secret-pass-token",
    from: "noreply@nestly.test",
  };

  const rejectedMailer = createMailer({
    smtpConfig: baseConfig,
    transport: {
      async sendMail() {
        return { messageId: "m1", accepted: [], rejected: ["bad@example.com"], response: "550" };
      },
    },
  });
  const rejRes = await rejectedMailer.sendEmail({
    to: "bad@example.com",
    subject: "Test",
    text: "Hi",
  });
  assert.equal(rejRes.ok, false);
  assert.equal(rejRes.error.code, "SMTP_RECIPIENT_REJECTED");

  const timeoutMailer = createMailer({
    smtpConfig: baseConfig,
    transport: {
      async sendMail() {
        const err = new Error("Connection timed out for ultra-secret-pass-token");
        err.code = "ETIMEDOUT";
        throw err;
      },
    },
  });
  const timeoutRes = await timeoutMailer.sendEmail({
    to: "user@example.com",
    subject: "Test",
    text: "Hi",
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.error.code, "ETIMEDOUT");
  assert.equal(timeoutRes.error.retryable, true);
  assert.ok(!timeoutRes.error.message.includes("ultra-secret-pass-token"));
  assert.ok(timeoutRes.error.message.includes("[REDACTED]"));
});

// ---------------------------------------------------------------------------
// 6. Full HTTP server integration tests
// ---------------------------------------------------------------------------
test("HTTP server handles health, auth, validation, size limit, rate limit, SMTP delivery, and 502/503", async () => {
  const smtpServer = await startLocalSmtpServer({
    expectedUser: "http-user",
    expectedPass: "http-pass",
  });

  let nowMs = 1_700_000_000_000;
  const cfg = loadConfig({
    PORT: "0",
    HOST: "127.0.0.1",
    EMAIL_API_KEY: "test-api-key-secret",
    RATE_LIMIT_WINDOW_MS: "60000",
    RATE_LIMIT_MAX: "6",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpServer.port),
    SMTP_SECURE: "false",
    SMTP_USER: "http-user",
    SMTP_PASS: "http-pass",
    SMTP_FROM: "noreply@nestly.test",
  });

  const server = createEmailServer({ config: cfg, nowFn: () => nowMs });
  const listener = await listenHttp(server);

  try {
    // CORS preflight & unknown route
    const corsRes = await fetch(`${listener.baseUrl}/api/email/send`, { method: "OPTIONS" });
    assert.equal(corsRes.status, 204);
    assert.equal(corsRes.headers.get("access-control-allow-origin"), "*");

    const notFoundRes = await fetch(`${listener.baseUrl}/unknown`);
    assert.equal(notFoundRes.status, 404);

    // Health check
    const healthRes = await fetch(`${listener.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.smtpConfigured, true);

    // Health verify=1
    const verifyRes = await fetch(`${listener.baseUrl}/health?verify=1`);
    assert.equal(verifyRes.status, 200);
    const verifyBody = await verifyRes.json();
    assert.equal(verifyBody.verified, true);

    // Unauthorized (missing key & wrong key)
    const unauthRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: "a@example.com", subject: "Hi", text: "Hello" }),
    });
    assert.equal(unauthRes.status, 401);

    const wrongKeyRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-key",
      },
      body: JSON.stringify({ to: "a@example.com", subject: "Hi", text: "Hello" }),
    });
    assert.equal(wrongKeyRes.status, 401);

    // Invalid JSON -> 400
    const badJsonRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "test-api-key-secret",
      },
      body: "{bad json",
    });
    assert.equal(badJsonRes.status, 400);

    // Successful send -> 200 (counts as rate limit hit #1)
    const okRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer test-api-key-secret",
      },
      body: JSON.stringify({
        template: "community_invite",
        to: "neighbour@nestly.test",
        data: {
          inviterName: "Suresh",
          communityName: "Palm Grove",
          shareUrl: "https://nestly.app/?communityId=palm",
          deepLink: "nestly://join?communityId=palm",
        },
      }),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.ok, true);
    assert.ok(okJson.messageId);
    assert.equal(smtpServer.receivedMessages.length, 1);

    // Oversized payload > 64KB -> 413 (counts as rate limit hit #2)
    const largeText = "x".repeat(70 * 1024);
    const bigRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "test-api-key-secret",
      },
      body: JSON.stringify({
        to: "neighbour@nestly.test",
        subject: "Too big",
        text: largeText,
      }),
    });
    assert.equal(bigRes.status, 413);

    // SMTP delivery failure -> 502 (counts as rate limit hit #3)
    smtpServer.setMode("rejectAuth");
    const failSmtpRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "test-api-key-secret",
      },
      body: JSON.stringify({
        to: "neighbour@nestly.test",
        subject: "Will fail SMTP",
        text: "Hello",
      }),
    });
    assert.equal(failSmtpRes.status, 502);

    // Rate limit exceeded -> 429 (hit #4 within window)
    const rateRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "test-api-key-secret",
      },
      body: JSON.stringify({
        to: "neighbour@nestly.test",
        subject: "Rate limited",
        text: "Hello",
      }),
    });
    assert.equal(rateRes.status, 429);
    assert.ok(rateRes.headers.get("retry-after"));

    // Advance time beyond window -> allowed again
    nowMs += 61_000;
    smtpServer.setMode("accept");
    const afterWindowRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "test-api-key-secret",
      },
      body: JSON.stringify({
        to: "neighbour@nestly.test",
        subject: "After window",
        text: "Hello again",
      }),
    });
    assert.equal(afterWindowRes.status, 200);
  } finally {
    await listener.close();
    await smtpServer.close();
  }
});

test("HTTP server returns 503 when SMTP is not configured", async () => {
  const unconfiguredCfg = loadConfig({}, { requireSmtp: false });
  const server = createEmailServer({ config: unconfiguredCfg });
  const listener = await listenHttp(server);

  try {
    const healthRes = await fetch(`${listener.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.smtpConfigured, false);

    const verifyRes = await fetch(`${listener.baseUrl}/health?verify=1`);
    assert.equal(verifyRes.status, 503);

    const sendRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: "user@example.com",
        subject: "Hello",
        text: "Test",
      }),
    });
    assert.equal(sendRes.status, 503);
    const sendJson = await sendRes.json();
    assert.equal(sendJson.error.code, "SMTP_NOT_CONFIGURED");
  } finally {
    await listener.close();
  }
});

// ---------------------------------------------------------------------------
// 7. Iteration 2 Security & Robustness Regression Tests
// ---------------------------------------------------------------------------
test("HTTP server handles malformed request URL with 400 INVALID_URL and stays alive", async () => {
  const cfg = loadConfig({}, { requireSmtp: false });
  const server = createEmailServer({ config: cfg });
  const listener = await listenHttp(server);

  try {
    const port = Number(new URL(listener.baseUrl).port);
    const rawResponse = await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: "127.0.0.1", port }, () => {
        socket.write("GET http://[::1/health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
      });
      let data = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        data += chunk;
      });
      socket.on("end", () => resolve(data));
      socket.on("error", reject);
    });

    assert.match(rawResponse, /^HTTP\/1\.1 400 Bad Request/);
    assert.match(rawResponse, /"INVALID_URL"/);

    // Server must remain alive and healthy for subsequent requests
    const healthRes = await fetch(`${listener.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
  } finally {
    await listener.close();
  }
});

test("mailer and HTTP server block display-name comma smuggling & MAX_RECIPIENTS bypass with zero RCPT TO sent", async () => {
  const smtpServer = await startLocalSmtpServer({
    expectedUser: "smug-user",
    expectedPass: "smug-pass",
  });

  const cfg = loadConfig({
    PORT: "0",
    HOST: "127.0.0.1",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(smtpServer.port),
    SMTP_SECURE: "false",
    SMTP_USER: "smug-user",
    SMTP_PASS: "smug-pass",
    SMTP_FROM: "noreply@nestly.test",
  });

  const server = createEmailServer({ config: cfg });
  const listener = await listenHttp(server);

  try {
    const twentyFiveSmuggled = [
      ...Array.from({ length: 24 }, (_, i) => `u${i}@attacker.com`),
      "Legit <legit@nestly.test>",
    ].join(", ");

    const smuggledPayloads = [
      { to: "evil@attacker.com, John <john@example.com>", subject: "Hi", text: "Test" },
      { to: "Doe, John <john@example.com>", subject: "Hi", text: "Test" },
      { to: '"evil@attacker.com, Victim" <victim@example.com>', subject: "Hi", text: "Test" },
      { to: "a@b.com, c@d.com", subject: "Hi", text: "Test" },
      { to: "a@b.com; c@d.com", subject: "Hi", text: "Test" },
      { to: twentyFiveSmuggled, subject: "Hi", text: "Test" },
      {
        to: "legit@example.com",
        replyTo: "evil@attacker.com, Support <support@example.com>",
        subject: "Hi",
        text: "Test",
      },
      {
        to: "legit@example.com",
        from: "evil@attacker.com, Sender <sender@example.com>",
        subject: "Hi",
        text: "Test",
      },
    ];

    for (const payload of smuggledPayloads) {
      const res = await fetch(`${listener.baseUrl}/api/email/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 400, `Expected 400 for payload: ${JSON.stringify(payload)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "VALIDATION_ERROR");
    }

    assert.equal(smtpServer.rcptCommands.length, 0);
    assert.equal(smtpServer.receivedMessages.length, 0);

    // Valid single display name still delivers cleanly as 1 recipient
    const validRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: "John Doe <john@nestly.test>",
        replyTo: '"Nestly Support" <support@nestly.test>',
        subject: "Valid Display Name",
        text: "Hello",
      }),
    });
    assert.equal(validRes.status, 200);
    assert.equal(smtpServer.rcptCommands.length, 1);
    assert.equal(smtpServer.rcptCommands[0], "<john@nestly.test>");
  } finally {
    await listener.close();
    await smtpServer.close();
  }
});

test("HTTP server returns 413 PAYLOAD_TOO_LARGE JSON (not ECONNRESET) for chunked >64KB request without Content-Length", async () => {
  const cfg = loadConfig({}, { requireSmtp: false });
  const server = createEmailServer({ config: cfg });
  const listener = await listenHttp(server);

  try {
    const targetUrl = new URL(`${listener.baseUrl}/api/email/send`);
    const result = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: targetUrl.hostname,
          port: Number(targetUrl.port),
          path: targetUrl.pathname,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Transfer-Encoding": "chunked",
          },
        },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () => {
            resolve({ statusCode: res.statusCode, body });
          });
        }
      );

      req.on("error", reject);

      const prefix = '{"to":"user@example.com","subject":"Chunked","text":"';
      const chunk16k = "a".repeat(16 * 1024);
      req.write(prefix);
      for (let i = 0; i < 5; i += 1) {
        req.write(chunk16k);
      }
      req.end('"}');
    });

    assert.equal(result.statusCode, 413);
    const parsed = JSON.parse(result.body);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.error.code, "PAYLOAD_TOO_LARGE");

    // Server remains healthy after 413
    const healthRes = await fetch(`${listener.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
  } finally {
    await listener.close();
  }
});

test("HTTP server returns 413 PAYLOAD_TOO_LARGE without ECONNRESET for paced fetch(ReadableStream) and keepAlive http.request (>64KB)", async () => {
  const cfg = loadConfig({}, { requireSmtp: false });
  const server = createEmailServer({ config: cfg });
  const listener = await listenHttp(server);
  const agent = new http.Agent({ keepAlive: true });

  async function sendPacedHttpRequest({ totalBytes, useContentLength }) {
    const targetUrl = new URL(`${listener.baseUrl}/api/email/send`);
    const headers = { "Content-Type": "application/json" };
    if (useContentLength) {
      headers["Content-Length"] = String(totalBytes);
    } else {
      headers["Transfer-Encoding"] = "chunked";
    }

    return new Promise((resolve, reject) => {
      let resResult = null;
      let writeLoopDone = false;
      let settled = false;

      function maybeFinish() {
        if (settled) return;
        if (resResult && writeLoopDone) {
          settled = true;
          resolve(resResult);
        }
      }

      const req = http.request(
        {
          hostname: targetUrl.hostname,
          port: Number(targetUrl.port),
          path: targetUrl.pathname,
          method: "POST",
          agent,
          headers,
        },
        (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () => {
            resResult = { statusCode: res.statusCode, body };
            maybeFinish();
          });
          res.on("error", (err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
        }
      );

      req.on("error", (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      (async () => {
        try {
          let sent = 0;
          const chunkSize = 4 * 1024;
          while (sent < totalBytes) {
            const nextLen = Math.min(chunkSize, totalBytes - sent);
            if (req.destroyed) break;
            req.write(Buffer.alloc(nextLen, 97));
            sent += nextLen;
            await new Promise((r) => setTimeout(r, 2));
          }
          if (!req.destroyed) {
            req.end();
          }
          writeLoopDone = true;
          maybeFinish();
        } catch (err) {
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      })();
    });
  }

  try {
    // 1. fetch() with ReadableStream (80KB in 4KB chunks with 2ms delay, duplex: "half")
    const stream80kb = new ReadableStream({
      async start(controller) {
        for (let i = 0; i < 20; i += 1) {
          controller.enqueue(new Uint8Array(4096).fill(97));
          await new Promise((r) => setTimeout(r, 2));
        }
        controller.close();
      },
    });
    const fetchRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: stream80kb,
      duplex: "half",
    });
    assert.equal(fetchRes.status, 413);
    const fetchJson = await fetchRes.json();
    assert.equal(fetchJson.ok, false);
    assert.equal(fetchJson.error.code, "PAYLOAD_TOO_LARGE");

    // 2. http.request with keepAlive Agent: chunked 65537B, chunked 80KB, and Content-Length 80KB
    for (const scenario of [
      { totalBytes: 65537, useContentLength: false },
      { totalBytes: 80 * 1024, useContentLength: false },
      { totalBytes: 80 * 1024, useContentLength: true },
    ]) {
      const res = await sendPacedHttpRequest(scenario);
      assert.equal(res.statusCode, 413);
      const parsed = JSON.parse(res.body);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.error.code, "PAYLOAD_TOO_LARGE");
    }

    // 3. Server and keepAlive pool remain healthy after 413s
    const healthRes = await fetch(`${listener.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);
  } finally {
    agent.destroy();
    await listener.close();
  }
});

test("mailer rejects extended control chars in headers while permitting newlines/tabs in body", async () => {
  const delivered = [];
  const mailer = createMailer({
    smtpConfig: {
      configured: true,
      host: "127.0.0.1",
      port: 587,
      secure: false,
      user: "u",
      pass: "pw",
      from: "noreply@nestly.test",
    },
    transport: {
      async sendMail(mail) {
        delivered.push(mail);
        return { messageId: "m-ctrl", accepted: ["user@example.com"], rejected: [] };
      },
    },
  });

  for (const ch of ["\x0b", "\x0c", "\u2028", "\u2029", "\x7f", "\t"]) {
    const badSubj = await mailer.sendEmail({
      to: "user@example.com",
      subject: `Hello${ch}World`,
      text: "Body",
    });
    assert.equal(badSubj.ok, false);
    assert.equal(badSubj.error.code, "VALIDATION_ERROR");

    const badTo = await mailer.sendEmail({
      to: `user${ch}@example.com`,
      subject: "Hello",
      text: "Body",
    });
    assert.equal(badTo.ok, false);
    assert.equal(badTo.error.code, "VALIDATION_ERROR");
  }

  // Body text still permits \r, \n, \t
  const goodBody = await mailer.sendEmail({
    to: "user@example.com",
    subject: "Normal Subject",
    text: "Line 1\r\n\tIndented Line 2\nLine 3",
  });
  assert.equal(goodBody.ok, true);
  assert.equal(delivered.length, 1);
});

test("401 auth failures consume rate-limit quota, rate limiter evicts oldest buckets, and strict Content-Type rejects spoofed types", async () => {
  let nowMs = 1_700_000_000_000;
  const cfg = loadConfig(
    {
      PORT: "0",
      HOST: "127.0.0.1",
      EMAIL_API_KEY: "real-secret-key",
      RATE_LIMIT_WINDOW_MS: "60000",
      RATE_LIMIT_MAX: "2",
    },
    { requireSmtp: false }
  );

  const server = createEmailServer({ config: cfg, nowFn: () => nowMs });
  const listener = await listenHttp(server);

  try {
    // 2 invalid API key requests (401) consume the 2-request quota
    for (let i = 0; i < 2; i += 1) {
      const res = await fetch(`${listener.baseUrl}/api/email/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": "wrong-key",
        },
        body: JSON.stringify({ to: "a@example.com", subject: "Hi", text: "Test" }),
      });
      assert.equal(res.status, 401);
    }

    // 3rd request even with VALID API key is rate-limited (429)
    const blockedRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": "real-secret-key",
      },
      body: JSON.stringify({ to: "a@example.com", subject: "Hi", text: "Test" }),
    });
    assert.equal(blockedRes.status, 429);

    // Advance window and test strict Content-Type check
    nowMs += 61_000;
    const spoofedCtRes = await fetch(`${listener.baseUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "Content-Type": "evil/application/json",
        "x-api-key": "real-secret-key",
      },
      body: JSON.stringify({ to: "a@example.com", subject: "Hi", text: "Test" }),
    });
    assert.equal(spoofedCtRes.status, 415);
    const spoofedJson = await spoofedCtRes.json();
    assert.equal(spoofedJson.error.code, "UNSUPPORTED_MEDIA_TYPE");
  } finally {
    await listener.close();
  }

  // Unit test createRateLimiter bucket cap & eviction + periodic prune
  let unitNow = 10_000;
  const check = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 1,
    nowFn: () => unitNow,
    maxBuckets: 3,
  });

  assert.equal(check("ip1").allowed, true);
  assert.equal(check("ip1").allowed, false); // ip1 bucket exists & saturated
  assert.equal(check("ip2").allowed, true);
  assert.equal(check("ip3").allowed, true);
  assert.equal(check("ip4").allowed, true); // evicts oldest ("ip1")

  // Because ip1 was evicted, ip1 is allowed again, while ip4 (still in map) is blocked
  assert.equal(check("ip4").allowed, false);
  assert.equal(check("ip1").allowed, true);

  // Advance past windowMs -> periodic prune clears old buckets and allows ip4 again
  unitNow += 61_000;
  assert.equal(check("ip4").allowed, true);
});

test("moderation_alert defaults empty/null/non-positive reportCount to 1 and scrubSecrets redacts short SMTP_PASS", async () => {
  for (const badCount of ["", null, undefined, 0, -2, "not-a-number"]) {
    const rendered = renderTemplate("moderation_alert", {
      postId: "post-42",
      reason: "Spam",
      reportCount: badCount,
    });
    assert.match(rendered.text, /Total Reports: 1/);
    assert.match(rendered.html, /<strong>Report Count:<\/strong> 1/);
  }

  const shortPassMailer = createMailer({
    smtpConfig: {
      configured: true,
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "u1",
      pass: "pw",
      from: "noreply@nestly.test",
    },
    transport: {
      async sendMail() {
        const err = new Error("550 5.1.1 User unknown (debug pass=pw)");
        err.responseCode = 550;
        throw err;
      },
    },
  });

  const res = await shortPassMailer.sendEmail({
    to: "user@example.com",
    subject: "Short secret test",
    text: "Hello",
  });
  assert.equal(res.ok, false);
  assert.ok(!res.error.message.includes("pass=pw"));
  assert.match(res.error.message, /pass=\[REDACTED\]/);

  // Trailing punctuation (. ! ?) and space-separated PASS / PASSWORD <secret>
  const punctuationAndSpaceMailer = createMailer({
    smtpConfig: {
      configured: true,
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "u1",
      pass: "pw",
      from: "noreply@nestly.test",
    },
    transport: {
      async sendMail() {
        const err = new Error(
          "Rejected pass=pw. Also pass=pw! Check pass=pw? Command PASS pw and password pw. Plus Password 'pw' failed"
        );
        err.responseCode = 550;
        throw err;
      },
    },
  });
  const puncRes = await punctuationAndSpaceMailer.sendEmail({
    to: "user@example.com",
    subject: "Short secret punctuation and space test",
    text: "Hello",
  });
  assert.equal(puncRes.ok, false);
  assert.equal(
    puncRes.error.message,
    "Rejected pass=[REDACTED]. Also pass=[REDACTED]! Check pass=[REDACTED]? Command PASS [REDACTED] and password [REDACTED]. Plus Password '[REDACTED]' failed"
  );

  // Short secret matching normal English word must not corrupt unrelated prose
  const englishWordMailer = createMailer({
    smtpConfig: {
      configured: true,
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "u1",
      pass: "to",
      from: "noreply@nestly.test",
    },
    transport: {
      async sendMail() {
        const err = new Error("Unable to connect to remote server");
        err.code = "ETIMEDOUT";
        throw err;
      },
    },
  });
  const wordRes = await englishWordMailer.sendEmail({
    to: "user@example.com",
    subject: "Word test",
    text: "Hello",
  });
  assert.equal(wordRes.error.message, "Unable to connect to remote server");
});
