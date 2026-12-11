import { createRemoteJWKSet, jwtVerify } from "jose";
const hosts = new Map();
function validPreviewHost(host) {
  const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
  // An exact hostname only. Version URLs, wildcard origin rules and additional workers are not trusted.
  return new RegExp("^flamvoi-wasmdroid-preview\\." + label + "\\.workers\\.dev$").test(host) ||
    new RegExp("^(?:" + label + "\\.)+flamvoi\\.com$").test(host);
}
export function accessConfig(env) {
  if (!/^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/.test(env.ACCESS_TEAM_HOST || "") ||
      !/^[a-f\d]{64}$/i.test(env.ACCESS_AUD || "") || !/^[^\s@]+@[^\s@]+$/.test(env.OWNER_EMAIL || "") ||
      !validPreviewHost(env.PREVIEW_HOST || "")) return null;
  return { issuer:"https://" + env.ACCESS_TEAM_HOST, audience:env.ACCESS_AUD, email:env.OWNER_EMAIL.toLowerCase() };
}
export async function verifyAccess(token, config, keySet) {
  if (!token || token.length > 32_768) return false;
  if (!keySet) {
    if (!hosts.has(config.issuer)) hosts.set(config.issuer, createRemoteJWKSet(new URL("/cdn-cgi/access/certs", config.issuer)));
    keySet = hosts.get(config.issuer);
  }
  try {
    const { payload } = await jwtVerify(token, keySet, {
      algorithms:["RS256"], issuer:config.issuer, audience:config.audience, requiredClaims:["exp", "sub", "email"]
    });
    return typeof payload.email === "string" && payload.email.toLowerCase() === config.email;
  } catch { return false; }
}
