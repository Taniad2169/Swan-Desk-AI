// Shared by sd-demo.mjs (the public one-time demo link: create/start/list/revoke) and sd-agent-chat.mjs
// (that same link's own "talk with the agent" chat), so both agree on what a demo link's clock and its
// per-link message cap mean. Split out Dec 27 2026 when the link moved from 2 hours to 24 hours (Tania:
// "busy people rarely get a free 2 hours right when the link arrives") and picked up a message cap, so one
// link being passed around (or left open) can't run up Tania's AI costs.
import { getStore } from "@netlify/blobs";

export const demos = () => getStore({ name: "swandesk-demos", consistency: "strong" });
export const demoKey = (t) => "demo-" + t;

// 24 hours, clock starts the moment the prospect FIRST opens the link (see sd-demo.mjs's "start" action),
// never at creation -- so a link sent at 9am and opened that evening still gives a full day, not whatever
// was left of a fixed 9am-to-9am window.
export const DEMO_MS = 24 * 60 * 60 * 1000;

// A generous but finite number of chat turns one demo link can spend talking to any of the four agents
// combined, over its whole 24 hours. Plenty for a prospect genuinely trying the product; not enough for
// the link to be used as a free, unmetered AI chat.
export const MSG_LIMIT = 60;

// Called by sd-agent-chat before every reply the public demo link asks for. Counts this turn against the
// link's own cap and refuses once the link has expired or already spent its messages. Never throws and never
// blocks a real conversation over a rare storage race -- the per-link cap is a cost guardrail, not a security
// boundary, so any read/write hiccup here degrades to "let this one through" rather than breaking the demo.
export async function chargeDemoChat(token) {
  const t = String(token || "").trim();
  if (!t) return { ok: false, error: "This demo link is missing its code. Please ask WebSwan for the full link." };
  for (let i = 0; i < 6; i++) {
    const got = await demos().getWithMetadata(demoKey(t), { type: "json" }).catch(() => null);
    if (!got || !got.data) return { ok: false, error: "This demo link isn't valid. Please ask WebSwan for a new one." };
    const d = got.data;
    const now = Date.now();
    if (d.status === "expired" || (d.status === "active" && now >= d.expiresAt)) {
      return { ok: false, error: "This demo has ended. Please ask WebSwan for a new link, or book a real call." };
    }
    if (d.status === "pending") {
      // The page calls "start" (sd-demo.mjs) the moment it loads, before any chat is possible, so a chat
      // arriving before that ever ran means something's out of order -- ask for a refresh rather than
      // silently starting the clock here too.
      return { ok: false, error: "Please refresh the page, then try again." };
    }
    const used = d.msgCount || 0;
    if (used >= MSG_LIMIT) {
      return { ok: false, error: "This demo link has reached its message limit for today. Please ask WebSwan for a new link, or book a real call to see more." };
    }
    const w = await demos().setJSON(demoKey(t), { ...d, msgCount: used + 1 }, { onlyIfMatch: got.etag });
    if (w && w.modified === false) { await new Promise((r) => setTimeout(r, 20 + Math.random() * 60 * (i + 1))); continue; }
    return { ok: true };
  }
  return { ok: true }; // after retries, let the conversation through rather than block it over a write race
}
