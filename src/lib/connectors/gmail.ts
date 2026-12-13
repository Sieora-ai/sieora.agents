import type { MailSendResult, OutboundMail } from "@/lib/connectors/types";

export async function sendGmailMessage(accessToken: string, message: OutboundMail): Promise<MailSendResult> {
  const raw = Buffer.from(
    [`To: ${message.to}`, `Subject: ${message.subject}`, "Content-Type: text/plain; charset=utf-8", "", message.body].join("\r\n"),
  ).toString("base64url");
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });
  if (!response.ok) throw new Error(`Gmail send failed (${response.status})`);
  const payload = (await response.json()) as { id?: string };
  return { mode: "live", providerMessageId: payload.id || "gmail" };
}

export async function sendMicrosoftMessage(accessToken: string, message: OutboundMail): Promise<MailSendResult> {
  const response = await fetch("https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      message: {
        subject: message.subject,
        body: { contentType: "Text", content: message.body },
        toRecipients: [{ emailAddress: { address: message.to } }],
      },
      saveToSentItems: true,
    }),
  });
  if (!response.ok) throw new Error(`Microsoft 365 send failed (${response.status})`);
  return { mode: "live", providerMessageId: "microsoft-graph" };
}
