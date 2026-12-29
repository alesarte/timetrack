import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** Encrypts values kept in the database, so a copy of the database alone can't be used to sign in anywhere. */
function key(purpose: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET isn't set.");
  return Buffer.from(hkdfSync("sha256", secret, "timetrack", purpose, 32));
}
export function seal(text: string, purpose: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(purpose), iv);
  return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
export function unseal(sealed: string, purpose: string) {
  const b = Buffer.from(sealed, "base64"), d = createDecipheriv("aes-256-gcm", key(purpose), b.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
}
