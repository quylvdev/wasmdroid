// A release is an explicit allowlist, never a browsable R2 bucket or fallback proxy.
export const releaseOK = s => typeof s === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(s);
const types = {
 html:"text/html; charset=utf-8", js:"text/javascript; charset=utf-8", mjs:"text/javascript; charset=utf-8",
 css:"text/css; charset=utf-8", json:"application/json", wasm:"application/wasm", erofs:"application/octet-stream",
 svg:"image/svg+xml", png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", ico:"image/x-icon", webp:"image/webp",
 woff:"font/woff", woff2:"font/woff2", txt:"text/plain; charset=utf-8", md:"text/plain; charset=utf-8", webmanifest:"application/manifest+json"
};
export function typeOf(p) {return Object.hasOwn(types, p.split(".").pop()) ? types[p.split(".").pop()] : null;}
export function pathOK(p) {
  return typeof p === "string" && p.length <= 260 && p.startsWith("/") &&
    p.slice(1).split("/").every(s => /^[a-zA-Z0-9_@-][a-zA-Z0-9._@-]*$/.test(s)) && !!typeOf(p) &&
    !/^\/(?:wisp|share|session|cdn-cgi)(?:\/|$)/.test(p);
}
export function parseManifest(m, release) {
  if (!releaseOK(release) || m?.format !== 1 || m.release !== release || !Array.isArray(m.files) ||
      m.files.length > 1500 || !m.files.length) throw Error("wrong release manifest");
  const out = new Map();
  for (const f of m.files) {
    if (!pathOK(f.path) || out.has(f.path) || !/^[a-f0-9]{64}$/.test(f.sha256) ||
        !Number.isSafeInteger(f.bytes) || f.bytes < 1) throw Error("invalid release entry");
    out.set(f.path, f);
  }
  if (!out.has("/android.html") || !m.kernel?.endsWith(".wasm") || !out.has(m.kernel) ||
      !m.image?.endsWith(".erofs") || !out.has(m.image)) throw Error("missing Android entry, kernel or image");
  return out;
}
