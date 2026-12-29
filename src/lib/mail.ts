import "server-only";
import { GRAPH, requestToken } from "@/lib/microsoft";

export type Attachment = { name: string; type: string; data: Uint8Array };
/** Microsoft takes 4 MB a message, and attachments grow by a third in transit. */
export const MAX_ATTACHMENTS = 2_900_000;

export const isEmail = (v: string) => /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(v);
/** Splits a list typed with commas, semicolons or new lines. */
export const addresses = (v: string | null) => (v ?? "").split(/[,;\s]+/).filter(Boolean);

let cached: { token: string; expiresAt: number } | null = null;

/** Sends from a company mailbox and keeps a copy in its Sent Items. */
export async function sendMail(m: { from: string; to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; attachments?: Attachment[] }) {
  if ((m.attachments ?? []).reduce((s, a) => s + a.data.length, 0) > MAX_ATTACHMENTS) throw new Error("The files are too large to email.");
  if (!cached || cached.expiresAt < Date.now() + 60_000) cached = await requestToken({ grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default" });
  const people = (xs: string[] = []) => xs.map((address) => ({ emailAddress: { address } }));
  const r = await fetch(`${GRAPH}/users/${encodeURIComponent(m.from)}/sendMail`, {
    method: "POST", signal: AbortSignal.timeout(60_000), cache: "no-store",
    headers: { Authorization: `Bearer ${cached.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      saveToSentItems: true,
      message: {
        subject: m.subject, body: { contentType: "Text", content: m.text }, toRecipients: people(m.to), ccRecipients: people(m.cc), bccRecipients: people(m.bcc),
        attachments: (m.attachments ?? []).map((a) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: a.name, contentType: a.type, contentBytes: Buffer.from(a.data).toString("base64") })),
      },
    }),
  });
  if (r.ok) return;
  const body = await r.text();
  console.error(`Mail failed: ${r.status} ${body.slice(0, 300)}`);
  if (r.status === 401 || r.status === 403) { cached = null; throw new Error("Microsoft hasn't given Timetrack permission to send from that mailbox yet."); }
  if (r.status === 404) throw new Error("Microsoft can't find the mailbox to send from.");
  throw new Error("Microsoft couldn't send the email. Try again in a few minutes.");
}
