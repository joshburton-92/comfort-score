// Comfort Score · sync-worker.js — Cloudflare Worker for /api/sync
//
// Keeps one copy of a person's settings so their devices can share them. There are no
// accounts: a device makes a random sync code, and any device with the same code reads and
// writes the same copy. Only a hash of the code is used as the storage key.
//
// Each setting is stored with the time it was last changed ({v: value, t: ms}); v is null for a
// setting that was removed. A device sends the settings it has changed, the newer of each is
// kept, and the whole set goes back so the device can pick up changes made elsewhere.
//
// Needs a KV namespace bound to this Worker as SYNC, and the route
// comfortscore.joshburton.au/api/sync* (see the setup steps that came with this file).

const CODE_RE = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){4}$/;
const MAX_BYTES = 2 * 1024 * 1024;     // per sync code; settings and readings are far smaller
const MAX_KEYS = 500;

async function hashCode(code) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("comfortscore-sync:" + code));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/sync") return json({ error: "not found" }, 404);
    if (request.method !== "POST") return json({ error: "use POST" }, 405);
    if (!env.SYNC) return json({ error: "storage not set up" }, 500);

    let body;
    try { body = await request.json(); } catch (e) { return json({ error: "bad request" }, 400); }
    const code = String(body && body.code || "").toUpperCase();
    if (!CODE_RE.test(code)) return json({ error: "bad code" }, 400);

    const key = "s:" + await hashCode(code);
    const doc = (await env.SYNC.get(key, "json")) || { keys: {} };
    let changed = false;
    const changes = body.changes && typeof body.changes === "object" ? body.changes : {};
    for (const k of Object.keys(changes)) {
      const c = changes[k];
      if (!c || typeof c.t !== "number" || !(c.v === null || typeof c.v === "string")) continue;
      if (k.length > 100) continue;
      const cur = doc.keys[k];
      if (!cur || c.t > cur.t) { doc.keys[k] = { v: c.v, t: c.t }; changed = true; }
    }
    if (changed) {
      if (Object.keys(doc.keys).length > MAX_KEYS) return json({ error: "too many settings" }, 413);
      const text = JSON.stringify(doc);
      if (text.length > MAX_BYTES) return json({ error: "too large" }, 413);
      doc.at = Date.now();
      await env.SYNC.put(key, JSON.stringify(doc));
    }
    return json({ keys: doc.keys, at: doc.at || null });
  }
};
