// Resolves and creates short, email-gated demo links for SwanDesk AI trial clients.
// "create" is admin-only (same admin-secret bearer as sd-jennifer-admin.mjs) and stores
// the full demo payload for that client (including their email) under a short random id.
// "lookup" is public but requires the caller to submit the exact email on file for that
// id before the stored payload (business info, agent prompts, etc) is returned. This keeps
// the business data out of the URL itself, unlike the old #setup=<base64> links.
import crypto from "node:crypto";
import { getStore } from "#blobs";

const ALLOWED_ORIGINS = [
  "https://taniad2169.github.io",
  "https://swandesk-ai-demo.netlify.app",
  "https://main--swandesk-ai-demo.netlify.app"
];

const secrets = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });
const links = () => getStore({ name: "swandesk-demolinks", consistency: "strong" });
const linkKey = (id) => "link-" + id;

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
      return json(401, { error: "Wrong or missing sync secret.", debug: { hasAdminSecret: !!adminSecret, adminSecretLen: (adminSecret||"").length, givenLen: given.length } }, req);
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

  return json(400, { error: "Unknown action." }, req);
};
