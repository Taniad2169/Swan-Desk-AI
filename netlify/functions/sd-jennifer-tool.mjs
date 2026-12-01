// SwanDesk AI: live office-info lookup for Jennifer's trial calls, during the call itself.
// Same pattern as Jennifer Moreau in Voice Studio (webswan-dagigoia-task/netlify/functions/voice-tools.mjs,
// function clientInfo): a Cartesia webhook tool ("get_office_info") fires at the start of every call, passes the
// NUMBER THE CALLER DIALED, and this looks that number up against clients pushed here from the SwanDesk back
// office (sd-jennifer-admin.mjs) -- so one shared Jennifer agent can answer for many trial clients and never
// mixes one client's info into another's call. Only Cartesia calls this; auth is a bearer secret Cartesia itself
// is given when the tool is created (see sd-jennifer-admin.mjs action "setup"), never typed anywhere by hand.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const text = (s, status = 200) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const store = () => getStore({ name: "swandesk-jennifer", consistency: "strong" });

function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 10 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
function norm(num) {
  let d = String(num || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1\d{10}$/.test(d) ? "+" + d : "";
}

async function clientInfo(called) {
  const num = norm(called);
  if (!num) return "No client is connected to this line yet. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const list = (await store().get("clients", { type: "json" })) || [];
  const c = list.find((x) => x.jnum === num && x.active !== false);
  if (!c) return "This line isn't connected to an active trial client yet. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const L = [
    "BUSINESS YOU ARE ANSWERING FOR ON THIS CALL (use only this; never mention any other business):",
    `Business: ${c.biz}` + (c.ind ? ` (${c.ind})` : ""),
    c.addr && `Physical address: ${c.addr}`,
    c.hours && `Hours of operation: ${c.hours}`,
    `Greeting to use: ${c.greeting || `Thank you for calling ${c.biz}, this is Jennifer. This call may be recorded. How can I help you today?`}`
  ];
  if (c.personality) L.push("Personality: " + c.personality);
  if (c.prompt) L.push("Instructions: " + c.prompt);
  if (c.script) L.push("Script and sample lines:\n" + c.script);
  L.push("This is a 7-day trial workspace. Never give medical or legal advice, and never discuss symptoms or case details.");
  return L.filter(Boolean).join("\n");
}

export default async (req) => {
  const secret = await store().get("tool-secret");
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || !sameSecret(given, secret)) return text("Not allowed.", 401);
  let b = {};
  if (req.method === "POST") { try { b = await req.json(); } catch (e) { b = {}; } }
  const url = new URL(req.url);
  const called = b.called_number || url.searchParams.get("called_number") || "";
  return text(await clientInfo(called));
};
