// Test-only stand-in for netlify/lib/auth.mjs (see package.json's "imports" -> "#auth",
// condition "test"). Trusts the x-test-user header instead of verifying a real Google
// ID token, so the security/concurrency tests can call the real server functions as a
// chosen user without a live Firebase project. Never reachable in production: the
// Netlify function is always run without --conditions=test.
export async function whoIs(req) {
  const u = (req.headers.get("x-test-user") || "").toLowerCase();
  if (!u) throw new Error("not signed in");
  return u;
}
