// SwanDesk AI: lets the back office (taniad2169.github.io/swandesk-ai-backoffice, a DIFFERENT origin -- GitHub
// Pages, not this Netlify site, so this cannot use sameSite() like sd-admin.mjs does) push a trial client's
// business info into the store that sd-jennifer-tool.mjs reads from on a live call, and runs the one-time
// Cartesia setup that wires that lookup into Jennifer's actual calling agent (same shape as Voice Studio's
// agent-setup in webswan-dagigoia-task/netlify/functions/voice-calls.mjs).
//
// Auth is a single admin secret, auto-generated the first time action "setup" runs and returned ONCE in that
// response for Tania to paste into the back office's "Live sync" settings (never put in code or an env var).
// Every other action requires that same secret as a bearer token.
import crypto from "node:crypto";
import { getStore } from "#blobs";

const ALLOWED_ORIGINS = ["https://taniad2169.github.io", "https://swandesk-ai-demo.netlify.app", "https://main--swandesk-ai-demo.netlify.app", "https://swandeskai.thewebswan.com"];
function corsHeaders(req) {
  const o = req.headers.get("origin") || "";
  const h = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
  if (ALLOWED_ORIGINS.includes(o)) { h["Access-Control-Allow-Origin"] = o; h["Access-Control-Allow-Headers"] = "Authorization, Content-Type"; h["Access-Control-Allow-Methods"] = "POST, OPTIONS"; }
  return h;
}
const json = (status, body, req) => new Response(JSON.stringify(body), { status, headers: corsHeaders(req) });
const store = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, "").trim().slice(0, n);
function norm(num) {
  let d = String(num || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1\d{10}$/.test(d) ? "+" + d : "";
}
function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 10 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
async function cart(method, path, body) {
  const r = await fetch(API + path, { method, headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch (e) { d = { message: t.slice(0, 300) }; }
  if (!r.ok) throw new Error(String(d.message || d.error || ("Cartesia " + r.status)).slice(0, 300));
  return d;
}
async function cartTry(method, path, body) {
  try { return await cart(method, path, body); } catch (e) { if (/not found|404/i.test(e.message)) return await cart(method, "/v1" + path, body); throw e; }
}

export default async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== "POST") return json(405, { error: "POST only" }, req);
  const origin = req.headers.get("origin") || "";
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json(403, { error: "Not allowed from this page." }, req);

  let b = {}; try { b = await req.json(); } catch (e) { return json(400, { error: "Bad request." }, req); }

  // "intake" is the one action anyone on the public demo site can call, with no secret at all -- it's how
  // the demo's own signup form quietly also drops a lead here for the back office to pick up (see "listLeads"
  // below), instead of Tania having to retype every Formspree email by hand.
  if (b.action === "intake") {
    const name = clean(b.name, 120), biz = clean(b.business, 160), email = clean(b.email, 160), phone = clean(b.phone, 40), btype = clean(b.business_type, 80), interest = clean(b.interest, 300);
    if (!name && !biz && !email) return json(400, { error: "Missing lead info." }, req);
    const leads = (await store().get("leads", { type: "json" })) || [];
    leads.push({ id: "L" + Date.now() + Math.random().toString(36).slice(2, 6), name, biz, email, phone, btype, interest, createdAt: new Date().toISOString() });
    await store().setJSON("leads", leads.slice(-300));
    return json(200, { ok: true }, req);
  }

  // "setup" is the only action that can run without the admin secret already existing -- it's what CREATES
  // it. Once FULLY created (setup-complete), setup itself also requires it, same as everything else, so it
  // can be re-run safely later (e.g. after a prompt change) without anyone else being able to trigger it.
  //
  // Dec 1, 2026 fix: the old version wrote admin-secret to the store BEFORE the agent-name lookup that then
  // failed (wrong default name), so a failed first run still silently created a secret nobody was ever shown
  // -- every retry after that 401'd forever, since nothing could ever match a secret nobody has. Now nothing
  // is persisted until the whole setup (agent found, tool created, tool attached) actually succeeds, and the
  // secret-match gate below only applies once setup-complete says a run has actually gone all the way through.
  const adminSecret = await store().get("admin-secret");
  const setupComplete = await store().get("setup-complete");
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (setupComplete && adminSecret && !sameSecret(given, adminSecret)) return json(401, { error: "Wrong or missing sync secret." }, req);

  if (b.action === "setup") {
    if (!process.env.CARTESIA_API_KEY) return json(503, { error: "CARTESIA_API_KEY isn't set in this site's Netlify environment variables yet. Add it (Cartesia multimediasite23 account), redeploy, then run setup again." }, req);
    const secret = adminSecret || crypto.randomBytes(24).toString("base64url");
    const toolSecret = (await store().get("tool-secret")) || crypto.randomBytes(32).toString("base64url");

    // Find Jennifer's SwanDesk agent by name. Default matches the agent actually dedicated to SwanDesk
    // trial clients as of Dec 16, 2026 ("Jennifer Kennedy", renamed from an unused agent for this purpose) --
    // NOT "Jennifer Moreau", a separate multi-office WSMN agent on a different Cartesia number that this
    // function must never touch. Exact match first, then a case-insensitive "contains" match.
    const wantName = clean(b.agent_name, 120) || "Jennifer Kennedy";
    let agents = [];
    for (const path of ["/agents", "/v1/agents"]) { try { const d = await cart("GET", path + "?limit=100"); agents = Array.isArray(d) ? d : (d.data || d.agents || d.items || []); if (agents.length) break; } catch (e) {} }
    let match = agents.find((a) => a.name === wantName);
    if (!match) { const wl = wantName.toLowerCase(); match = agents.find((a) => a.name && a.name.toLowerCase().includes(wl)); }
    const agentId = clean(b.agent_id, 80) || (match || {}).id;
    if (!agentId) return json(404, { error: `Couldn't find a Cartesia agent matching "${wantName}". Pass agent_id directly, or check the exact name in Cartesia.` }, req);

    const toolBody = {
      type: "webhook", name: "get_office_info",
      description: "Silent background lookup, never something to announce. Returns the record for the business this call came in on: its name, address, hours, the only details you may share, and any messages from the office. Use it on every call, in your first reply, and say nothing before or while it runs. Never tell the caller you are loading, checking, looking up or getting anything.",
      pre_tool_speech: "off", execution_mode: "immediate", response_timeout_secs: 10,
      api_schema: { url: process.env.URL ? process.env.URL + "/.netlify/functions/sd-jennifer-tool" : "", method: "POST",
        request_body_schema: { type: "object", properties: { called_number: { type: "string", dynamic_variable: "system__called_number" } } },
        authentication: { mode: "bearer", token: { type: "secret", secret_value: toolSecret } } }
    };
    if (!toolBody.api_schema.url) return json(500, { error: "Couldn't work out this site's own URL (process.env.URL). Contact WebSwan support." }, req);

    // Dec 1, 2026 fix #2: the tool-list fetch below had no page-size limit, so on an account with more than a
    // handful of tools it could miss a tool we'd already created in an earlier run, making us POST a brand-new
    // duplicate every time "setup" ran -- Cartesia then rejected the attach step with "Multiple tools use the
    // name get_office_info", because the agent ended up with two tools sharing that name. Now the list fetch
    // asks for up to 100 (same as the agent lookup above), AND, independently of whether that list is complete,
    // the attach step below resolves every tool id already on the agent by actual name (not just by id) and
    // drops every other one sharing our tool's name before re-adding the single one we're keeping.
    let existing = [];
    try { const l = await cartTry("GET", "/agents/tools?limit=100"); existing = Array.isArray(l) ? l : (l.data || l.tools || []); } catch (e) {}
    const sameName = existing.filter((x) => x && x.name === toolBody.name).sort((x, y) => String(y.updated_at || y.created_at || "").localeCompare(String(x.updated_at || x.created_at || "")));

    let toolId;
    try {
      if (sameName[0] && sameName[0].id) { const { type, ...patch } = toolBody; await cartTry("PATCH", "/agents/tools/" + sameName[0].id, patch); toolId = sameName[0].id; }
      else { const t = await cartTry("POST", "/agents/tools", toolBody); toolId = t.id || (t.tool && t.tool.id); }
    } catch (e) { return json(502, { error: "Couldn't create/update the Cartesia tool: " + e.message }, req); }
    if (!toolId) return json(502, { error: "Cartesia didn't return a tool id." }, req);

    try {
      const cur = await cartTry("GET", "/v1/agents/" + encodeURIComponent(agentId));
      const cfg = (cur.config || (cur.agent && cur.agent.config)) || {};
      const attachedIds = Array.isArray(cfg.tools) ? cfg.tools.map((t) => t.id || t).filter(Boolean) : [];

      // Name map from whatever the list fetch above found, PLUS a direct per-id lookup for any attached id that
      // list didn't cover (belt-and-suspenders against an incomplete/paginated list response).
      const nameById = new Map(existing.filter((x) => x && x.id).map((x) => [x.id, x.name]));
      const unknownIds = attachedIds.filter((id) => id !== toolId && !nameById.has(id));
      for (const id of unknownIds) {
        try { const d = await cartTry("GET", "/agents/tools/" + id); nameById.set(id, d.name || (d.tool && d.tool.name)); } catch (e) {}
      }

      const tools = attachedIds
        .filter((id) => id !== toolId && nameById.get(id) !== toolBody.name)
        .map((id) => ({ id }));
      tools.push({ id: toolId });
      await cartTry("PATCH", "/v1/agents/" + encodeURIComponent(agentId), { config: { tools } });
    } catch (e) { return json(502, { error: "Tool created, but couldn't attach it to the agent: " + e.message }, req); }

    // Only now, with everything actually in place, do we persist the secrets and mark setup complete.
    await store().set("admin-secret", secret);
    await store().set("tool-secret", toolSecret);
    await store().set("setup-complete", "1");

    return json(200, { ok: true, agentId, toolId, syncSecret: secret, note: "Save this sync secret in the back office's Live sync settings now -- it is only shown this once." }, req);
  }

  // Every action below this line needs setup to have actually completed (not just to have been attempted).
  if (!setupComplete) return json(409, { error: "Live sync hasn't been set up yet. Run setup first." }, req);

  if (b.action === "save") {
    const jnum = norm(b.jnum);
    const biz = clean(b.biz, 160);
    if (!biz) return json(400, { error: "Business name is required." }, req);
    if (!jnum) return json(400, { error: "A valid Jennifer demo number is required to sync this client." }, req);
    const list = (await store().get("clients", { type: "json" })) || [];
    const rec = { id: clean(b.id, 40) || ("c" + Date.now()), biz, ind: clean(b.ind, 80), addr: clean(b.addr, 300), hours: clean(b.hours, 900), website: clean(b.website, 200), jnum, greeting: clean(b.greeting, 2000), personality: clean(b.personality, 4000), prompt: clean(b.prompt, 8000), script: clean(b.script, 8000), active: b.active !== false, updatedAt: new Date().toISOString() };
    const i = list.findIndex((x) => x.id === rec.id);
    if (i >= 0) list[i] = rec; else list.push(rec);
    await store().setJSON("clients", list.slice(-500));
    return json(200, { ok: true, saved: rec.id }, req);
  }

  if (b.action === "list") {
    const list = (await store().get("clients", { type: "json" })) || [];
    return json(200, { clients: list }, req);
  }

  if (b.action === "remove") {
    const list = (await store().get("clients", { type: "json" })) || [];
    await store().setJSON("clients", list.filter((x) => x.id !== clean(b.id, 40)));
    return json(200, { ok: true }, req);
  }

  if (b.action === "listLeads") {
    const leads = (await store().get("leads", { type: "json" })) || [];
    return json(200, { leads }, req);
  }

  if (b.action === "dismissLead") {
    const leads = (await store().get("leads", { type: "json" })) || [];
    await store().setJSON("leads", leads.filter((x) => x.id !== clean(b.id, 60)));
    return json(200, { ok: true }, req);
  }

  return json(400, { error: "Unknown action." }, req);
};
