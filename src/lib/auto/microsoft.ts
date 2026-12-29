import "server-only";
import { GRAPH } from "@/lib/microsoft";
import type { Item } from "./core";

export const SCOPES = ["User.Read", "Calendars.Read", "Mail.Read", "Chat.Read"].map((s) => `https://graph.microsoft.com/${s}`).join(" ");

/**
 * Each person's own Microsoft 365 permission, held in memory for up to an hour and never saved.
 * After that, or a restart, the next click fetches a new one without asking them anything.
 */
type Held = { token: string; expiresAt: number };
const held = ((globalThis as unknown as { timetrackMicrosoft?: Map<string, Held> }).timetrackMicrosoft ??= new Map());
export const holdToken = (userId: string, t: Held) => { held.set(userId, t); };
export const heldToken = (userId: string) => { const t = held.get(userId); if (t && t.expiresAt > Date.now() + 120_000) return t.token as string; held.delete(userId); return null; };
export const dropToken = (userId: string) => { held.delete(userId); };

export async function graph<T>(token: string, path: string): Promise<T> {
  const r = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!r.ok) throw new Error(`Graph ${r.status}`);
  return r.json() as Promise<T>;
}

/** Date and time in a person's own zone. */
export function localTime(utc: string, zone: string): { date: string; time: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(utc)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** The moment a day starts in a zone. */
export function dayStart(date: string, zone: string): Date {
  const guess = new Date(`${date}T00:00:00Z`);
  const l = localTime(guess.toISOString(), zone);
  const ahead = Date.parse(`${l.date}T${l.time}:00Z`) - guess.getTime();
  const first = new Date(guess.getTime() - ahead);
  // Clocks may have changed between the guess and the answer.
  const again = localTime(first.toISOString(), zone);
  return new Date(first.getTime() - (Date.parse(`${again.date}T${again.time}:00Z`) - guess.getTime()));
}

type Who = { emailAddress?: { name?: string; address?: string } };
type Page<T> = { value: T[] };
type Event = { subject?: string; start: { dateTime: string }; end: { dateTime: string }; isAllDay: boolean; isCancelled: boolean; showAs?: string; sensitivity?: string; attendees?: Who[]; organizer?: Who; responseStatus?: { response?: string } };
type Mail = { subject?: string; from?: Who; toRecipients?: Who[]; receivedDateTime: string; sentDateTime: string; bodyPreview?: string; singleValueExtendedProperties?: { id: string; value: string }[] };
type Chat = { id: string; topic?: string | null; lastMessagePreview?: { createdDateTime?: string } | null; members?: { displayName?: string; email?: string; userId?: string }[] };
type Message = { createdDateTime: string; messageType?: string; from?: { user?: { id?: string; displayName?: string } } | null; body?: { content?: string }; eventDetail?: { "@odata.type"?: string; callDuration?: string; callParticipants?: { participant?: { user?: { id?: string } } }[] } | null };

const people = (xs: (Who | undefined)[] = []) => xs.map((x) => x?.emailAddress?.address ?? x?.emailAddress?.name ?? "").filter(Boolean);
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const minutesOf = (iso = "") => { const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/); return m ? Math.round(Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) + Number(m[3] ?? 0) / 60) : 0; };
const PRIVATE = new Set(["private", "personal", "confidential"]);
// Events have a sensitivity field but emails don't, and asking for a field that isn't there fails the whole request.
// For email it is Outlook's own property 0x0036: 0 is normal; personal, private and confidential are above that.
export const mailFields = "$select=subject,from,toRecipients,receivedDateTime,sentDateTime,bodyPreview&$expand=singleValueExtendedProperties($filter=id eq 'Integer 0x0036')";
export const isPrivateMail = (m: { singleValueExtendedProperties?: { value: string }[] }) => (m.singleValueExtendedProperties ?? []).some((p) => Number(p.value) !== 0);

/** Reads one person's calendar, email and Teams between two moments. A source that can't be read is named, not fatal. */
export async function gather(token: string, from: Date, to: Date, zone: string): Promise<{ items: Item[]; counts: Record<string, number>; missing: string[] }> {
  const a = from.toISOString(), b = to.toISOString(), missing: string[] = [], hidden = new Set<string>();
  const at = (utc: string) => { const l = localTime(/Z$/.test(utc) ? utc : `${utc.replace(/\.\d+$/, "")}Z`, zone); return { date: l.date, start: l.time }; };
  const read = async (name: string, f: () => Promise<Item[]>) => { try { return await f(); } catch (e) { console.error(`Auto could not read ${name}:`, e instanceof Error ? e.message : "error"); missing.push(name); return []; } };

  const [meetings, mail, teams] = await Promise.all([
    read("Calendar", async () => {
      const r = await graph<Page<Event>>(token, `/me/calendarView?startDateTime=${a}&endDateTime=${b}&$top=200&$orderby=start/dateTime&$select=subject,start,end,isAllDay,isCancelled,showAs,sensitivity,attendees,organizer,responseStatus`);
      for (const e of r.value) if (PRIVATE.has(e.sensitivity ?? "") && e.subject) hidden.add(e.subject.trim().toLowerCase());
      return r.value.filter((e) => !e.isCancelled && !e.isAllDay && e.showAs !== "free" && !PRIVATE.has(e.sensitivity ?? "") && e.responseStatus?.response !== "declined").map((e): Item => ({
        kind: "meeting", ...at(e.start.dateTime), minutes: Math.round((Date.parse(`${e.end.dateTime.slice(0, 19)}Z`) - Date.parse(`${e.start.dateTime.slice(0, 19)}Z`)) / 60_000), title: e.subject ?? "Meeting", people: people([e.organizer, ...(e.attendees ?? [])]),
      }));
    }),
    read("Email", async () => {
      const box = (folder: string, field: string, top: number) => graph<Page<Mail>>(token, `/me/mailFolders/${folder}/messages?$filter=${field} ge ${a} and ${field} lt ${b}&$orderby=${field}&$top=${top}&${mailFields}`);
      const [sent, inbox] = await Promise.all([box("sentitems", "sentDateTime", 200), box("inbox", "receivedDateTime", 150)]);
      const item = (m: Mail, kind: Item["kind"]): Item => ({ kind, ...at(kind === "sent email" ? m.sentDateTime : m.receivedDateTime), title: m.subject ?? "", people: kind === "sent email" ? people(m.toRecipients) : people([m.from]), preview: m.bodyPreview });
      const open = (m: Mail) => !isPrivateMail(m);
      return [...sent.value.filter(open).map((m) => item(m, "sent email")), ...inbox.value.filter(open).map((m) => item(m, "received email"))];
    }),
    read("Teams", async () => {
      const me = await graph<{ id: string }>(token, "/me?$select=id");
      const chats = await graph<Page<Chat>>(token, "/me/chats?$expand=members,lastMessagePreview&$orderby=lastMessagePreview/createdDateTime desc&$top=40");
      const live = chats.value.filter((c) => (c.lastMessagePreview?.createdDateTime ?? "") >= a.slice(0, 19)).slice(0, 25);
      const found = await Promise.all(live.map(async (c) => {
        const r = await graph<Page<Message>>(token, `/chats/${encodeURIComponent(c.id)}/messages?$filter=lastModifiedDateTime gt ${a} and lastModifiedDateTime lt ${b}&$orderby=lastModifiedDateTime desc&$top=50`);
        const others = (c.members ?? []).filter((m) => m.userId !== me.id).map((m) => m.email || m.displayName || "").filter(Boolean);
        const title = c.topic || "Chat";
        return r.value.filter((m) => m.createdDateTime >= a.slice(0, 19) && m.createdDateTime < b).flatMap((m): Item[] => {
          const call = m.eventDetail?.["@odata.type"]?.endsWith("callEndedEventMessageDetail") ? minutesOf(m.eventDetail.callDuration) : 0;
          if (call) return m.eventDetail!.callParticipants?.some((p) => p.participant?.user?.id === me.id) ? [{ kind: "Teams call", ...at(new Date(Date.parse(m.createdDateTime) - call * 60_000).toISOString()), minutes: call, title, people: others }] : [];
          const text = words(m.body?.content ?? "");
          return m.messageType === "message" && m.from?.user?.id === me.id && text ? [{ kind: "Teams chat", ...at(m.createdDateTime), title, people: others, preview: text }] : [];
        });
      }));
      return found.flat();
    }),
  ]);
  // A private meeting's chat and call carry its name, so they stay out too.
  const items = [...meetings, ...mail, ...teams.filter((i) => !hidden.has(i.title.trim().toLowerCase()))].sort((x, y) => `${x.date}${x.start}`.localeCompare(`${y.date}${y.start}`));
  return { items, missing, counts: { Calendar: meetings.length, Email: mail.length, Teams: teams.length } };
}
