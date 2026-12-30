// Resolves and creates short, email-gated demo links for SwanDesk AI trial clients.
// "create" is admin-only (same admin-secret bearer as sd-jennifer-admin.mjs) and stores
// the full demo payload for that client (including their email) under a short random id.
// "lookup" is public but requires the caller to submit the exact email on file for that
// id before the stored payload (business info, agent prompts, etc) is returned. This keeps
// the business data out of the URL itself, unlike the old #setup=<base64> links.
// "ownerPreview" (Tania, Dec 26 2026) is the other way in: no client email needed, but ONLY
// for Tania herself -- it checks a real, server-verified Google sign-in (the same whoIs/isAdmin
// used by the paid-tenant admin app in core.mjs) before handing back a client's demo payload,
// so viewing a client's workspace with no 7-day limit can never be reached with a password
// someone made up in their own browser.
import crypto from "node:crypto";
import { getStore } from "#blobs";
import { whoIs, isAdmin } from "../lib/core.mjs";

const ALLOWED_ORIGINS = [
  "https://taniad2169.github.io",
  "https://swandesk-ai-demo.netlify.app",
  "https://main--swandesk-ai-demo.netlify.app",
  "https://swandeskai.thewebswan.com"
];

const secrets = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });
const links = () => getStore({ name: "swandesk-demolinks", consistency: "strong" });
const requests = () => getStore({ name: "swandesk-purchaserequests", consistency: "strong" });
const linkKey = (id) => "link-" + id;
const REQUESTS_KEY = "pending";

// Plan index (Tania, Dec 22 2026): Jennifer's phone tool needs to know, by number, whether a line belongs to a PAID client or a trial,
// so a paying client's Jennifer stops calling the workspace a "7-day trial". Kept as one small map: { "+16812936217": "paid" }.
function normNum(num) { let d = String(num || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return /^1\d{10}$/.test(d) ? "+" + d : ""; }
async function setPlanIndex(jnum, plan) {
  try {
    const n = normNum(jnum); if (!n) return;
    const m = (await secrets().get("plans", { type: "json" })) || {};
    if (plan === "paid") m[n] = "paid"; else delete m[n];
    await secrets().setJSON("plans", m);
  } catch (e) { /* the link still works; Jennifer just keeps the trial wording until this is saved again */ }
}

function corsHeaders(req) {
  const o = req.headers.get("origin") || "";
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
  if (ALLOWED_ORIGINS.includes(o)) {
    h["Access-Control-Allow-Origin"] = o;
    h["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  return h;
}
const json = (status, body, req) => new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });

function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 10 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

function clean(v, max) {
  return String(v == null ? "" : v).slice(0, max || 500);
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(405, { error: "POST only" }, req);

  const origin = req.headers.get("origin") || "";
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json(403, { error: "Origin not allowed." }, req);

  let b = {};
  try { b = await req.json(); } catch (e) { return json(400, { error: "Bad request." }, req); }

  if (b.action === "create") {
    const adminSecret = await secrets().get("admin-secret");
    let given = req.headers.get("authorization") || ""; if (given.slice(0,7).toLowerCase() === "bearer ") given = given.slice(7); given = given.trim();
    if (!adminSecret || !sameSecret(given, adminSecret)) {
      return json(401, { error: "Wrong or missing sync secret." }, req);
    }
    const email = clean(b.email, 200).trim();
    if (!email) return json(400, { error: "A client email is required to create a private demo link." }, req);
    const record = {
      contact: clean(b.contact, 200),
      business: clean(b.business, 200),
      email,
      phone: clean(b.phone, 60),
      address: clean(b.address, 300),
      industry: clean(b.industry, 120),
      hours: clean(b.hours, 1000),
      trialDays: Number(b.trialDays) || 7,
      jennifer_number: clean(b.jennifer_number, 60),
      plan: b.plan === "paid" ? "paid" : "demo",
      agents: (b.agents && typeof b.agents === "object") ? b.agents : {},
      createdAt: new Date().toISOString()
    };
    let id = null;
    for (let i = 0; i < 5; i++) {
      const candidate = crypto.randomBytes(6).toString("base64url");
      const put = await links().setJSON(linkKey(candidate), record, { onlyIfNew: true });
      if (!put || put.modified !== false) { id = candidate; break; }
    }
    if (!id) return json(500, { error: "Could not generate a unique link, please try again." }, req);
    await setPlanIndex(record.jennifer_number, record.plan);
    return json(200, { ok: true, id, url: "https://swandesk-ai-demo.netlify.app/dashboard.html?id=" + id }, req);
  }

  if (b.action === "lookup") {
    const id = clean(b.id, 40).trim();
    const email = clean(b.email, 200).trim().toLowerCase();
    if (!id || !email) return json(400, { error: "Missing id or email." }, req);
    const record = await links().get(linkKey(id), { type: "json" });
    if (!record) return json(404, { error: "This demo link is no longer valid. Please contact WebSwan for a new one." }, req);
    if (String(record.email || "").trim().toLowerCase() !== email) {
      return json(403, { error: "That email does not match our records for this demo. Please check with the office and try again." }, req);
    }
    const { email: _omit, createdAt: _omit2, ...payload } = record;
    return json(200, { ok: true, payload }, req);
  }

  // Owner preview: Tania signs in with her real WebSwan Google account (Firebase ID token, verified
  // server-side -- see netlify/lib/auth.mjs and core.mjs's ADMINS list) and can open any client's demo
  // exactly as that client sees it, with no 7-day limit and no need for the client's own email. A Google
  // account that isn't on the ADMINS list gets 403 here no matter what the calling page shows or allows.
  if (b.action === "ownerPreview") {
    let who;
    try { who = await whoIs(req); } catch (e) { return json(401, { error: "Please sign in with your WebSwan Google account." }, req); }
    if (!isAdmin(who)) return json(403, { error: "This Google account is not set up as a WebSwan administrator." }, req);
    const id = clean(b.id, 40).trim();
    if (!id) return json(400, { error: "Missing demo link id." }, req);
    const record = await links().get(linkKey(id), { type: "json" });
    if (!record) return json(404, { error: "No demo link with that id." }, req);
    const { createdAt: _omit, ...payload } = record;
    return json(200, { ok: true, payload }, req);
  }

  // A trial client on their own dashboard says "yes, I want to purchase" -- this records their
  // demo-link id (and the profile already on file for it: business, contact, agents, etc.) so
  // Tania can pull it up and create their real paying workspace (sd-admin "create") without
  // re-typing anything the client already set up during the trial.
  if (b.action === "requestPurchase") {
    const id = clean(b.id, 40).trim();
    if (!id) return json(400, { error: "Missing demo link id." }, req);
    const record = await links().get(linkKey(id), { type: "json" });
    if (!record) return json(404, { error: "This demo link is no longer valid. Please contact WebSwan for a new one." }, req);
    const note = clean(b.note, 500);
    const list = (await requests().get(REQUESTS_KEY, { type: "json" })) || [];
    if (!list.some((r) => r.id === id && !r.done)) {
      list.unshift({ id, business: record.business, contact: record.contact, email: record.email, phone: record.phone,
        address: record.address, industry: record.industry, hours: record.hours, agents: record.agents || {},
        note, requestedAt: new Date().toISOString(), done: false });
    }
    await requests().setJSON(REQUESTS_KEY, list.slice(0, 300));
    return json(200, { ok: true, message: "Thank you! WebSwan will be in touch to get your real SwanDesk AI set up -- everything from this trial carries over automatically." }, req);
  }

  // Tania-side: list pending purchase requests, or mark one handled once she's created the real
  // client workspace for it. Same admin-secret bearer as "create" above.
  if (b.action === "listRequests" || b.action === "resolveRequest") {
    const adminSecret = await secrets().get("admin-secret");
    let given = req.headers.get("authorization") || ""; if (given.slice(0,7).toLowerCase() === "bearer ") given = given.slice(7); given = given.trim();
    if (!adminSecret || !sameSecret(given, adminSecret)) {
      return json(401, { error: "Wrong or missing sync secret." }, req);
    }
    const list = (await requests().get(REQUESTS_KEY, { type: "json" })) || [];
    if (b.action === "listRequests") {
      return json(200, { ok: true, requests: list.filter((r) => !r.done) }, req);
    }
    const id = clean(b.id, 40).trim();
    const idx = list.findIndex((r) => r.id === id && !r.done);
    if (idx === -1) return json(404, { error: "Request not found or already handled." }, req);
    list[idx].done = true;
    await requests().setJSON(REQUESTS_KEY, list);
    return json(200, { ok: true }, req);
  }

  // Tania, Dec 23 2026: fix the hours on an existing demo link, so the practice's agents (Rosie, Eva, Jonathan) stop using an old note.
  // Admin-only, same bearer secret as "create". It changes ONLY the hours field of that one record; nothing else on it is touched.
  if (b.action === "updateHours") {
    const adminSecret = await secrets().get("admin-secret");
    let given = req.headers.get("authorization") || ""; if (given.slice(0,7).toLowerCase() === "bearer ") given = given.slice(7); given = given.trim();
    if (!adminSecret || !sameSecret(given, adminSecret)) {
      return json(401, { error: "Wrong or missing sync secret." }, req);
    }
    const id = clean(b.id, 40).trim();
    const hours = clean(b.hours, 1000);
    if (!id || !hours) return json(400, { error: "Need the link id and the new hours." }, req);
    const record = await links().get(linkKey(id), { type: "json" });
    if (!record) return json(404, { error: "No demo link with that id." }, req);
    record.hours = hours;
    await links().setJSON(linkKey(id), record);
    return json(200, { ok: true, hours }, req);
  }

  return json(400, { error: "Unknown action." }, req);
};
