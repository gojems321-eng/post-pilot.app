/**
 * Transactional email for account-level alerts (e.g. token refresh failed,
 * account disconnected). Uses Resend when RESEND_API_KEY is present, and
 * otherwise logs to the server console so local dev still works.
 *
 * IMPORTANT: never include tokens or encrypted payloads in email bodies.
 */

export interface EmailInput {
  to: string;
  subject: string;
  body: string;
}

export async function sendEmail(input: EmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    // Dev fallback — subject/body contain no secrets by design.
    console.info(`[email:dev] to=${input.to} subject="${input.subject}"`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM ?? "PostPilot <onboarding@resend.dev>",
      to: [input.to],
      subject: input.subject,
      text: input.body,
    }),
  });
  if (!res.ok) {
    // Don't throw into cron flows; log and continue.
    console.error(`[email] send failed for ${input.to}: HTTP ${res.status}`);
  }
}
