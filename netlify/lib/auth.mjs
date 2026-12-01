// Real Google/Firebase sign-in verification, used by every SwanDesk function.
// Kept in its own module (see package.json's "imports" -> "#auth") so the test suite can
// swap in tests/mock-auth.mjs via `node --conditions=test`, the same pattern as "#blobs"
// for Netlify Blobs. Only an explicit --conditions=test flag selects the mock -- the
// deployed Netlify function always gets this real verification, unmodified.
import crypto from "node:crypto";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "webswan-gigoia-task";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwks = { keys: null, at: 0 };
const b64json = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

export async function whoIs(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const p = token.split(".");
  if (p.length !== 3) throw new Error("not signed in");
  const head = b64json(p[0]), body = b64json(p[1]);
  if (head.alg !== "RS256" || !head.kid) throw new Error("bad token");
  if (!jwks.keys || Date.now() - jwks.at > 3600e3) { const r = await fetch(JWKS_URL); if (!r.ok) throw new Error("keys"); jwks = { keys: (await r.json()).keys, at: Date.now() }; }
  const jwk = jwks.keys.find((k) => k.kid === head.kid); if (!jwk) throw new Error("unknown key");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(p[0] + "." + p[1]), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(p[2], "base64url"));
  if (!ok) throw new Error("bad signature");
  if (body.aud !== PROJECT_ID || body.iss !== "https://securetoken.google.com/" + PROJECT_ID) throw new Error("wrong project");
  if (!(body.exp > Date.now() / 1000) || !body.email_verified) throw new Error("expired");
  return String(body.email || "").toLowerCase();
}
