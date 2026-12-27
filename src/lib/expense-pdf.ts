import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type ClaimLine = { date: string; category: string; project: string; detail: string; amount: number };

/** One person's expenses that have no receipt, such as mileage, as a claim the bookkeeping software can read. */
export async function renderClaim(c: { company: string; person: string; period: string; currency: string; lines: ClaimLine[] }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const clean = (s: string) => [...s.normalize("NFC").replace(/\s+/g, " ")].map((ch) => { try { regular.widthOfTextAtSize(ch, 9); return ch; } catch { return "?"; } }).join("");
  const fit = (s: string, w: number) => { let t = clean(s); if (regular.widthOfTextAtSize(t, 9) <= w) return t; while (t && regular.widthOfTextAtSize(`${t}...`, 9) > w) t = t.slice(0, -1); return `${t}...`; };
  const money = (n: number) => new Intl.NumberFormat("en-CA", { style: "currency", currency: c.currency }).format(n);
  const ink = rgb(0.106, 0.184, 0.216);
  let page = doc.addPage([612, 792]), y = 740;
  const put = (s: string, x: number, size = 9, font = regular, right = false) => page.drawText(s, { x: right ? x - font.widthOfTextAtSize(s, size) : x, y, size, font, color: ink });
  put(clean(c.person), 50, 16, bold); y -= 20;
  put(clean(`Expense claim to ${c.company}, ${c.period}`), 50, 11); y -= 16;
  put(clean("These expenses have no receipt."), 50); y -= 26;
  const head = () => { put("Date", 50, 9, bold); put("Category", 110, 9, bold); put("Project", 200, 9, bold); put("Details", 330, 9, bold); put("Amount", 562, 9, bold, true); y -= 16; };
  head();
  for (const l of c.lines) {
    if (y < 70) { page = doc.addPage([612, 792]); y = 740; head(); }
    put(l.date, 50); put(fit(l.category, 84), 110); put(fit(l.project, 124), 200); put(fit(l.detail, 160), 330); put(money(l.amount), 562, 9, regular, true); y -= 15;
  }
  y -= 8; put("Total", 330, 11, bold); put(money(c.lines.reduce((s, l) => s + l.amount, 0)), 562, 11, bold, true);
  return doc.save();
}
