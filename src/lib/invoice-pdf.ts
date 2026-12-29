import "server-only";
import { LOGO_PNG, LOGO_RATIO } from "./invoice-logo";
import type { Labels } from "@/lib/invoice-text";
import { money as amount } from "@/lib/display";
import { formatDate as fmtDate } from "@/lib/time";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export type PdfInvoice = {
  labels: Labels;
  company: { name: string; address: string | null; taxNumber: string | null };
  client: { name: string; address: string | null };
  number: string; poNumber: string | null; hours: number | null; status: string; currency: string; subject: string | null; notes: string | null;
  issueDate: string; dueDate: string; periodStart: string | null; periodEnd: string | null;
  lines: { description: string; quantity: number; unitPrice: number; amount: number; kind: string }[];
  subtotal: number; discountPercent: number | null; discountAmount: number;
  taxName: string | null; taxPercent: number | null; taxAmount: number;
  tax2Name: string | null; tax2Percent: number | null; tax2Amount: number;
  total: number; paid: number; balance: number;
};

const W = 612, H = 792, M = 50; // US Letter, 50pt margins
const ink = rgb(0.106, 0.184, 0.216), muted = rgb(0.345, 0.412, 0.439), brand = rgb(0.141, 0.298, 0.353), rule = rgb(0.875, 0.863, 0.831), band = rgb(0.953, 0.945, 0.925);

const fmtPct = (n: number) => `${Number(n.toFixed(3))}%`;

/** Builds the invoice PDF with the standard PDF fonts, so nothing has to be read from disk. */
export async function renderInvoicePdf(inv: PdfInvoice): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Invoice ${inv.number}`);
  doc.setAuthor(inv.company.name);
  doc.setCreator("Timetrack");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const money = (n: number) => amount(n, inv.currency);
  const L = inv.labels, title = 22;
  const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

  // The standard fonts only cover Western European characters. Anything else becomes "?"
  // rather than making the whole PDF fail.
  const okChar = new Map<string, boolean>();
  const clean = (s: string) =>
    [...s.normalize("NFC").replace(/\t/g, " ").replace(/\r/g, "")].map((ch) => {
      if (ch === "\n") return ch;
      if (!okChar.has(ch)) {
        try { regular.widthOfTextAtSize(ch, 10); bold.widthOfTextAtSize(ch, 10); okChar.set(ch, true); } catch { okChar.set(ch, false); }
      }
      return okChar.get(ch) ? ch : "?";
    }).join("");

  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
    const out: string[] = [];
    for (const para of clean(text).split("\n")) {
      let line = "";
      for (const word of para.split(/ +/)) {
        const tryLine = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(tryLine, size) <= width) { line = tryLine; continue; }
        if (line) out.push(line);
        // A single word wider than the column is broken by character.
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width) {
          let i = w.length;
          while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
          out.push(w.slice(0, i));
          w = w.slice(i);
        }
        line = w;
      }
      out.push(line);
    }
    return out;
  };

  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, yy: number, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const font = o.font ?? regular, size = o.size ?? 10, t = clean(s);
    const xx = o.right ? x - font.widthOfTextAtSize(t, size) : x;
    page.drawText(t, { x: xx, y: yy, size, font, color: o.color ?? ink });
  };

  // --- Header -------------------------------------------------------------
  const logo = await doc.embedPng(LOGO_PNG);
  const logoHeight = 46;
  page.drawImage(logo, { x: M, y: y - logoHeight + 8, height: logoHeight, width: logoHeight * LOGO_RATIO });
  text(L.title, W - M, y - 16, { font: bold, size: title, color: brand, right: true });
  y -= 34;
  const companyLines = [...(inv.company.address ? wrap(inv.company.address, regular, 9, 260) : []), ...(inv.company.taxNumber ? [`${L.taxNumber}: ${inv.company.taxNumber}`] : [])];
  let yLeft = y - 20;
  text(inv.company.name, M, yLeft, { font: bold, size: 11 });
  yLeft -= 14;
  for (const l of companyLines) { text(l, M, yLeft, { size: 9, color: muted }); yLeft -= 12; }

  const meta: [string, string][] = [[L.number, inv.number], ...(inv.poNumber ? [[L.po, inv.poNumber] as [string, string]] : []), [L.issued, fmtDate(inv.issueDate)], [L.due, fmtDate(inv.dueDate)]];
  if (inv.periodStart && inv.periodEnd) meta.push([L.period, `${fmtDate(inv.periodStart)} – ${fmtDate(inv.periodEnd)}`]);
  let yRight = y;
  for (const [k, v] of meta) {
    text(k, W - M - 150, yRight, { size: 9, color: muted, right: true });
    text(v, W - M, yRight, { size: 9, font: bold, right: true });
    yRight -= 13;
  }
  y = Math.min(yLeft, yRight) - 18;

  // --- Bill to ------------------------------------------------------------
  text(L.to.toUpperCase(), M, y, { size: 8, font: bold, color: muted });
  y -= 14;
  text(inv.client.name, M, y, { font: bold, size: 11 });
  y -= 13;
  for (const l of inv.client.address ? wrap(inv.client.address, regular, 9, 260) : []) { text(l, M, y, { size: 9, color: muted }); y -= 12; }
  y -= 10;
  if (inv.subject) {
    for (const l of wrap(inv.subject, bold, 11, W - 2 * M)) { text(l, M, y, { font: bold, size: 11 }); y -= 15; }
    y -= 4;
  }

  // --- Lines --------------------------------------------------------------
  const cols = { desc: M + 6, descW: 290, qty: M + 380, price: M + 440, amount: W - M - 6 };
  const tableHeader = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: band });
    text(L.description, cols.desc, y, { size: 8, font: bold, color: muted });
    text(L.quantity, cols.qty, y, { size: 8, font: bold, color: muted, right: true });
    text(L.price, cols.price, y, { size: 8, font: bold, color: muted, right: true });
    text(L.amount, cols.amount, y, { size: 8, font: bold, color: muted, right: true });
    y -= 24;
  };
  const newPage = () => {
    page = doc.addPage([W, H]);
    y = H - M;
    text(`${inv.company.name} · ${inv.number} (continued)`, M, y, { size: 9, color: muted });
    y -= 24;
  };
  tableHeader();
  for (const l of inv.lines) {
    const dl = wrap(l.description, regular, 9.5, cols.descW);
    const rowH = dl.length * 12 + 12;
    if (y - rowH < M + 30) { newPage(); tableHeader(); }
    text(dl[0] ?? "", cols.desc, y, { size: 9.5 });
    text(qty(l.quantity), cols.qty, y, { size: 9.5, right: true });
    text(money(l.unitPrice), cols.price, y, { size: 9.5, right: true });
    text(money(l.amount), cols.amount, y, { size: 9.5, right: true });
    for (const [i, extra] of dl.slice(1).entries()) text(extra, cols.desc, y - 12 * (i + 1), { size: 9.5, color: muted });
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 15 }, end: { x: W - M, y: y + 15 }, thickness: 0.5, color: rule });
  }
  if (inv.lines.length === 0) { text("No items", cols.desc, y, { size: 9.5, color: muted }); y -= 20; }

  // --- Totals -------------------------------------------------------------
  const totals: [string, string, boolean][] = [...(inv.hours !== null ? [[L.hours, inv.hours.toFixed(2), false] as [string, string, boolean]] : []), [L.subtotal, money(inv.subtotal), false]];
  if (inv.discountAmount) totals.push([`${L.discount} (${fmtPct(inv.discountPercent ?? 0)})`, `-${money(inv.discountAmount)}`, false]);
  if (inv.taxName && inv.taxPercent) totals.push([`${inv.taxName} (${fmtPct(inv.taxPercent)})`, money(inv.taxAmount), false]);
  if (inv.tax2Name && inv.tax2Percent) totals.push([`${inv.tax2Name} (${fmtPct(inv.tax2Percent)})`, money(inv.tax2Amount), false]);
  totals.push([`${L.total} (${inv.currency})`, money(inv.total), true]);
  if (inv.paid) totals.push([L.payments, `-${money(inv.paid)}`, false]);
  totals.push([L.owing, money(inv.status === "CLOSED" ? 0 : inv.balance), true]);
  if (y - totals.length * 16 - 10 < M + 30) newPage();
  y -= 6;
  for (const [k, v, strong] of totals) {
    if (strong) page.drawLine({ start: { x: W - M - 220, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 0.75, color: rule });
    text(k, W - M - 110, y, { size: strong ? 10.5 : 9.5, font: strong ? bold : regular, color: strong ? ink : muted, right: true });
    text(v, W - M - 6, y, { size: strong ? 10.5 : 9.5, font: strong ? bold : regular, right: true });
    y -= strong ? 19 : 15;
  }

  // --- Notes --------------------------------------------------------------
  if (inv.notes) {
    y -= 12;
    const nl = wrap(inv.notes, regular, 9, W - 2 * M);
    if (y - nl.length * 12 - 14 < M) newPage();
    text(L.notes.toUpperCase(), M, y, { size: 8, font: bold, color: muted });
    y -= 13;
    for (const l of nl) {
      if (y < M) newPage();
      text(l, M, y, { size: 9, color: muted });
      y -= 12;
    }
  }

  // --- Stamp and page numbers --------------------------------------------
  const stamp = inv.status === "DRAFT" ? "DRAFT" : inv.status === "PAID" ? clean(L.paid) : inv.status === "CLOSED" ? "WRITTEN OFF" : null;
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    if (stamp) {
      const color = inv.status === "PAID" ? rgb(0.13, 0.55, 0.3) : rgb(0.6, 0.62, 0.66);
      // Sits to the left of the "INVOICE" title.
      const size = 11, tw = bold.widthOfTextAtSize(stamp, size);
      const right = W - M - bold.widthOfTextAtSize(clean(L.title), title) - 14;
      p.drawRectangle({ x: right - tw - 14, y: H - M - 22, width: tw + 14, height: 20, borderColor: color, borderWidth: 1.5 });
      p.drawText(stamp, { x: right - tw - 7, y: H - M - 16, size, font: bold, color });
    }
    if (pages.length > 1) {
      const label = `${clean(L.page)} ${i + 1} of ${pages.length}`;
      p.drawText(label, { x: W - M - regular.widthOfTextAtSize(label, 8), y: M / 2, size: 8, font: regular, color: muted });
    }
  });

  return doc.save();
}
