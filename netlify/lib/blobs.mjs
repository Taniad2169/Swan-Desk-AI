// Indirection so the test suite can swap in an in-memory mock (see package.json's
// "imports" -> "#blobs" condition "test", and tests/mock-blobs.mjs) without touching
// production code. Netlify functions always get the real thing.
export { getStore } from "@netlify/blobs";
