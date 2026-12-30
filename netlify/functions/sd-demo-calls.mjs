// SwanDesk AI: lets a trial client see the calls Jennifer answered on THEIR OWN demo line, with the time, the
// caller's number, Jennifer's message and the recording (Tania, Dec 21 2026, Dr. Darsine / RW Family Practice).
// Same gate as sd-demo-link.mjs "lookup": the caller must send the demo link id AND the exact email on file for it.
// A call is only ever shown or played if the number it DIALED is that client's own Jennifer number, so one trial
// client can never see another client's calls even though one shared Jennifer agent answers for all of them.
// Runs only when a client opens the Jennifer tab (no schedule, no cron cost).
import crypto from "node:crypto";
import { getStore } from "#blobs";

const ALLOWED_ORIGINS = [
  "https://taniad2169.github.io",
  "https://swandesk-ai-demo.netlify.app",
  "https://main--swandesk-ai-demo.netlify.app",
  "https://swandeskai.thewebswan.com"
];
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const AGENT_NAME = "Jennifer Kennedy"; // the agent dedicated to SwanDesk trial clients (see sd-jennifer-admin.mjs)
const DAYS = 14;

const secrets = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });
const links = () => getStore({ name: "swandesk-demolinks", consistency: "strong" });

function corsHeaders(req, extra) {
  const o = req.headers.get("origin") || "";
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin", ...(extra || {}) };
  if (ALLOWED_ORIGINS.includes(o)) {
    h["Access-Control-Allow-Origin"] = o;
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  return h;
}
const json = (status, body, req) => new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });

const clean = (v, max) => String(v == null ? "" : v).slice(0, max || 200);
// "+1 (415) 555-2671", "4155552671", "14155552671" -> "+14155552671"; anything else -> ""
export function e164(num) {
  let d = String(num || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1\d{10}$/.test(d) ? "+" + d : "";
}
export function pretty(num) {
  const d = String(num || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (String(num || "").trim() || "Unknown number");
}
// Keeps ONLY calls that touched this client's own number, newest first, in the shape the demo page shows.
// Dec 26 2026 (Tania, client-visible inbound/outbound report): a call where this number was DIALED (t.to)
// is inbound -- someone called Jennifer. A call where this number was the CALLER (t.from) is outbound --
// Jennifer placed it, e.g. a warm appointment-setting callback. Either way "caller" in the returned shape
// is "who was on the other end of the line", so the demo page's call card reads naturally either direction.
export function callsForLine(rawCalls, jnum, now, hidden) {
  const want = e164(jnum);
  if (!want) return [];
  const skip = hidden instanceof Set ? hidden : new Set(Array.isArray(hidden) ? hidden : []);
  const out = [];
  for (const c of Array.isArray(rawCalls) ? rawCalls : []) {
    const t = c.telephony_params || {};
    const to = e164(t.to), from = e164(t.from);
    let direction;
    if (to === want) direction = "inbound";
    else if (from === want) direction = "outbound";
    else continue;
    const id = String(c.id || c.agent_call_id || "");
    if (!/^[\w-]+$/.test(id) || skip.has(id)) continue;
    const start = Date.parse(c.start_time || c.start || "") || 0;
    const end = Date.parse(c.end_time || c.end || "") || start;
    const secs = start && end >= start ? Math.round((end - start) / 1000) : 0;
    out.push({
      id,
      at: start ? new Date(start).toISOString() : "",
      direction,
      caller: pretty(direction === "outbound" ? t.to : t.from),
      secs,
      done: !!(c.end_time || c.end) || /ended|completed|failed|no.?answer|busy/i.test(String(c.status || "")),
      message: clean(c.summary, 1200).trim() || (secs < 8 ? "Hung up before leaving a message." : "No message summary was generated for this call.")
    });
  }
  out.sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0));
  return out.slice(0, 30);
}

// ---- Clearing calls from the client's own list (Tania, Dec 21 2026) ----
// Calls stay on the list for 14 days. A client who has already listened can press "Clear from my list" on a call: its id is
// remembered against THEIR OWN Jennifer number and left out of their list. This hides it from their view only; nothing is
// deleted from WebSwan's side. Ids are kept for 30 days at most (calls older than 14 days never show anyway), 300 at most.
const HIDE_MAX = 300, HIDE_DAYS = 30;
export const hideKey = (jnum) => "hidden-" + String(jnum || "").replace(/\D/g, "");
export function activeHidden(list, now) {
  const cut = (now || Date.now()) - HIDE_DAYS * 86400000;
  return (Array.isArray(list) ? list : []).filter((h) => h && typeof h.id === "string" && /^[\w-]+$/.test(h.id) && Number(h.at) > cut).slice(-HIDE_MAX);
}

// ---- "Tell Jennifer" office messages (Tania, Dec 21 2026) ----
// A trial client types a message for Jennifer in their own dashboard (for example "We are out until 4 PM tomorrow" or
// "If Mr. Thomas John calls, tell him I got his message"). It is stored against THEIR OWN Jennifer number, expires at the
// time they pick (or stays until they remove it), and sd-jennifer-tool.mjs hands it to Jennifer on every call as live
// office notes that are separate from her script. Same gate as the call list: demo link id + the exact email on file.
const NOTE_MAX = 500, NOTE_LIMIT = 8, NOTE_MAX_DAYS = 90;
export const noteKey = (jnum) => "notes-" + String(jnum || "").replace(/\D/g, "");
export function cleanNote(v) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
}
export function activeNotes(list, now) {
  return (Array.isArray(list) ? list : []).filter((n) => n && typeof n.text === "string" && n.text && (!n.until || n.until > now));
}
const noteOut = (n) => ({ id: n.id, text: n.text, from: n.from || 0, until: n.until || 0, at: n.at || 0 });
// Dec 29 2026: a message can have an optional start (from) and end (until).
export function noteWindow(b, now) {
  const until = Math.floor(Number(b.until)) || 0;
  const from = Math.floor(Number(b.from)) || 0;
  const span = NOTE_MAX_DAYS * 86400000;
  if (until && until <= now) return { error: "That end time has already passed. Pick a time in the future." };
  if (until && until > now + span) return { error: "Pick an end time within 90 days." };
  if (from && from > now + span) return { error: "Pick a start time within 90 days." };
  if (from && until && until <= from) return { error: "The end time has to be after the start time." };
  return { from: from > now ? from : 0, until };
}

async function cart(path) {
  const r = await fetch(API + path, { headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } });
  return r;
}
async function jenniferAgentId() {
  const s = secrets();
  const cached = await s.get("calls-agent-id");
  if (cached) return cached;
  let agents = [];
  for (const path of ["/agents?limit=100", "/v1/agents?limit=100"]) {
    try { const r = await cart(path); if (!r.ok) continue; const d = await r.json(); agents = Array.isArray(d) ? d : (d.data || d.agents || d.items || []); if (agents.length) break; } catch (e) { /* try next */ }
  }
  const want = AGENT_NAME.toLowerCase();
  const m = agents.find((a) => a.name === AGENT_NAME) || agents.find((a) => a.name && String(a.name).toLowerCase().includes(want));
  if (!m || !m.id) return "";
  await s.set("calls-agent-id", m.id);
  return m.id;
}

// Returns the client's own Jennifer number if the link id + email match, else an error response.
async function verify(b, req) {
  const id = clean(b.id, 40).trim();
  const email = clean(b.email, 200).trim().toLowerCase();
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || !email) return { err: json(400, { error: "Missing id or email." }, req) };
  const record = await links().get("link-" + id, { type: "json" });
  if (!record) return { err: json(404, { error: "This demo link is no longer valid." }, req) };
  if (String(record.email || "").trim().toLowerCase() !== email) return { err: json(403, { error: "That email does not match our records for this demo." }, req) };
  const jnum = e164(record.jennifer_number);
  if (!jnum) return { err: json(200, { ok: true, calls: [], notes: [], note: "Jennifer's number is not connected to this demo yet." }, req) };
  return { jnum };
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(405, { error: "POST only" }, req);
  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.includes(origin)) return json(403, { error: "Origin not allowed." }, req);
  let b = {};
  try { const t = await req.text(); if (t.length > 2000) return json(413, { error: "Too large." }, req); b = JSON.parse(t); } catch (e) { return json(400, { error: "Bad request." }, req); }

  const v = await verify(b, req);
  if (v.err) return v.err;

  if (b.action === "notes_list" || b.action === "notes_add" || b.action === "notes_remove") {
    try {
      const s = secrets(), key = noteKey(v.jnum), now = Date.now();
      let list = activeNotes(await s.get(key, { type: "json" }), now);
      if (b.action === "notes_add") {
        const text = cleanNote(b.text);
        if (!text) return json(400, { error: "Type your message for Jennifer first." }, req);
        const w = noteWindow(b, now);
        if (w.error) return json(400, { error: w.error }, req);
        // the start and end times are checked in noteWindow() above.
        if (list.length >= NOTE_LIMIT) return json(400, { error: "You can keep up to " + NOTE_LIMIT + " messages at a time. Remove one first." }, req);
        list.push({ id: crypto.randomBytes(5).toString("hex"), text, from: w.from, until: w.until, at: now });
        await s.setJSON(key, list);
      } else if (b.action === "notes_remove") {
        const nid = clean(b.noteId, 40);
        list = list.filter((n) => n.id !== nid);
        await s.setJSON(key, list);
      }
      return json(200, { ok: true, notes: list.map(noteOut), max: NOTE_MAX, limit: NOTE_LIMIT }, req);
    } catch (e) {
      return json(502, { error: "Your messages could not be saved right now. Please try again." }, req);
    }
  }

  if (b.action === "calls_hide") {
    try {
      const callId = clean(b.callId, 120);
      if (!/^[\w-]+$/.test(callId)) return json(400, { error: "Bad call id." }, req);
      const s = secrets(), key = hideKey(v.jnum), now = Date.now();
      const list = activeHidden(await s.get(key, { type: "json" }), now);
      if (!list.some((h) => h.id === callId)) list.push({ id: callId, at: now });
      await s.setJSON(key, activeHidden(list, now));
      return json(200, { ok: true, hidden: callId }, req);
    } catch (e) {
      return json(502, { error: "That call could not be cleared right now. Please try again." }, req);
    }
  }

  if (!process.env.CARTESIA_API_KEY) return json(503, { error: "Calls are not connected yet." }, req);

  try {
    if (b.action === "audio") {
      const callId = clean(b.callId, 120);
      if (!/^[\w-]+$/.test(callId)) return json(400, { error: "Bad call id." }, req);
      // Tania, Dec 23 2026: a call the office cleared from its list must not be playable either, not just hidden from the list.
      // If the cleared-calls list cannot be read, refuse rather than risk playing a call that was cleared.
      let clearedIds = [];
      try { clearedIds = activeHidden(await secrets().get(hideKey(v.jnum), { type: "json" }), Date.now()).map((h) => h.id); } catch (e) { return json(502, { error: "Recording unavailable right now." }, req); }
      if (clearedIds.includes(callId)) return json(404, { error: "No recording for this call." }, req);
      // The call must have dialed THIS client's own number, or it is never played.
      const meta = await cart("/agents/calls/" + encodeURIComponent(callId));
      if (!meta.ok) return json(meta.status === 404 ? 404 : 502, { error: "No recording for this call." }, req);
      const call = await meta.json();
      const dialed = e164((call.telephony_params || {}).to);
      if (!dialed || dialed !== v.jnum) return json(404, { error: "No recording for this call." }, req);
      const r = await cart("/agents/calls/" + encodeURIComponent(callId) + "/audio");
      if (!r.ok) return json(r.status === 404 ? 404 : 502, { error: r.status === 404 ? "The recording is not ready yet. Try again in a minute." : "Recording unavailable right now." }, req);
      return new Response(r.body, { status: 200, headers: corsHeaders(req, { "Content-Type": r.headers.get("content-type") || "audio/wav" }) });
    }

    const agent = await jenniferAgentId();
    if (!agent) return json(502, { error: "Jennifer's call log is not available right now." }, req);
    const q = new URLSearchParams({ agent_id: agent, limit: "100", expand: "transcript", start_time_gte: new Date(Date.now() - DAYS * 86400000).toISOString() });
    const r = await cart("/agents/calls?" + q.toString());
    if (!r.ok) return json(502, { error: "Jennifer's call log is not available right now." }, req);
    const d = await r.json();
    let hidden = [];
    try { hidden = activeHidden(await secrets().get(hideKey(v.jnum), { type: "json" }), Date.now()).map((h) => h.id); } catch (e) { hidden = []; }
    return json(200, { ok: true, calls: callsForLine(d.data || d.calls || [], v.jnum, Date.now(), hidden), days: DAYS }, req);
  } catch (e) {
    return json(502, { error: "Jennifer's call log is not available right now." }, req);
  }
};
