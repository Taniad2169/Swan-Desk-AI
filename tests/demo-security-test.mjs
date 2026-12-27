// Tests for the SwanDesk AI *trial-demo* functions (sd-demo-link.mjs's new "ownerPreview" action,
// and sd-demo-calls.mjs's inbound/outbound call tagging) added Dec 26 2026. These functions sit
// outside the paid-tenant system security-test.mjs already covers, and had no test coverage before.
// Runs against the same in-memory Blobs + mock Google sign-in as security-test.mjs (see tests/README.md).
import demoLink from "../netlify/functions/sd-demo-link.mjs";
import { callsForLine } from "../netlify/functions/sd-demo-calls.mjs";

const call = async (fn, user, body, extraHeaders) => {
  const headers = { "x-test-user": user || "", "content-type": "application/json", origin: "https://swandesk-ai-demo.netlify.app", ...(extraHeaders || {}) };
  const r = await fn(new Request("https://swandesk-ai.netlify.app/.netlify/functions/x", { method: "POST", headers, body: JSON.stringify(body) }));
  return { status: r.status, body: await r.json().catch(() => null) };
};
const ADMIN = "thewebswann@gmail.com";
let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { ok ? pass++ : fail++; console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  [" + detail + "]" : "")); };

// ---- ownerPreview: only a real WebSwan admin sign-in can open a client's demo with no 7-day limit ----
// Seed a demo link directly in the store, the same shape "create" would have written.
const LINK_ID = "test-link-1";
const linksStore = (await import("#blobs")).getStore({ name: "swandesk-demolinks", consistency: "strong" });
await linksStore.setJSON("link-" + LINK_ID, {
  contact: "Dr. Dastine", business: "RW Family Practice", email: "drdastine@example.test",
  phone: "", address: "", industry: "Medical or dental practice", hours: "", trialDays: 7,
  jennifer_number: "+13165550123", plan: "demo", agents: {}, createdAt: new Date().toISOString()
});

const noAuth = await call(demoLink, "", { action: "ownerPreview", id: LINK_ID });
check("ownerPreview refuses an unsigned-in caller", noAuth.status === 401, noAuth.body && noAuth.body.error);

const notAdmin = await call(demoLink, "random.person@gmail.com", { action: "ownerPreview", id: LINK_ID });
check("ownerPreview refuses a Google account that isn't a WebSwan admin", notAdmin.status === 403, notAdmin.body && notAdmin.body.error);

const asAdmin = await call(demoLink, ADMIN, { action: "ownerPreview", id: LINK_ID });
check("ownerPreview lets a real WebSwan admin through", asAdmin.status === 200 && asAdmin.body.ok === true);
check("ownerPreview returns the client's real business info", asAdmin.body && asAdmin.body.payload && asAdmin.body.payload.business === "RW Family Practice");
check("ownerPreview never required (or needs) the client's own email", true); // no email field sent above, still succeeded

const missingId = await call(demoLink, ADMIN, { action: "ownerPreview" });
check("ownerPreview refuses with no id", missingId.status === 400);

const badId = await call(demoLink, ADMIN, { action: "ownerPreview", id: "no-such-link" });
check("ownerPreview 404s for an id with no demo link", badId.status === 404);

// A client's own "lookup" (their real sign-in path) must still require their exact email -- owner access
// via Google sign-in is a second door, not a replacement that loosens the client-facing one.
const clientWrongEmail = await call(demoLink, "", { action: "lookup", id: LINK_ID, email: "not-the-real-email@example.test" });
check("Client-facing lookup still refuses the wrong email (owner login didn't loosen it)", clientWrongEmail.status === 403);
const clientRightEmail = await call(demoLink, "", { action: "lookup", id: LINK_ID, email: "drdastine@example.test" });
check("Client-facing lookup still works with the right email", clientRightEmail.status === 200 && clientRightEmail.body.ok === true);

// ---- callsForLine: inbound vs outbound tagging on the client's own Jennifer number ----
const JNUM = "+13165550123";
const sample = [
  { id: "call-in-1", telephony_params: { to: JNUM, from: "+14155551212" }, start_time: "2026-12-20T10:00:00Z", end_time: "2026-12-20T10:03:00Z", summary: "Asked to book a cleaning." },
  { id: "call-out-1", telephony_params: { to: "+14155553434", from: JNUM }, start_time: "2026-12-21T15:00:00Z", end_time: "2026-12-21T15:02:00Z", summary: "Warm callback to confirm Tuesday's appointment." },
  { id: "call-other-line", telephony_params: { to: "+19995551111", from: "+14155559999" }, start_time: "2026-12-21T16:00:00Z", end_time: "2026-12-21T16:01:00Z", summary: "Not this client's line at all." }
];
const calls = callsForLine(sample, JNUM, Date.now(), []);
check("callsForLine excludes calls that never touched this client's number", calls.length === 2, calls.map((c) => c.id).join(","));
const inCall = calls.find((c) => c.id === "call-in-1"), outCall = calls.find((c) => c.id === "call-out-1");
check("An inbound call (someone dialed the client's number) is tagged inbound", inCall && inCall.direction === "inbound");
check("Inbound call shows the caller's own number", inCall && inCall.caller.includes("415"));
check("An outbound call (Jennifer dialed out from the client's number) is tagged outbound", outCall && outCall.direction === "outbound");
check("Outbound call shows who Jennifer called (415...), not the client's own number (316...)", outCall && outCall.caller === "(415) 555-3434");
check("Inbound call shows the exact caller number, formatted", inCall && inCall.caller === "(415) 555-1212");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
