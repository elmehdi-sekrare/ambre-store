// Shared Shopify settings for the scripts and the build.
// SHOPIFY_STORE_DOMAIN + SHOPIFY_STOREFRONT_TOKEN come from the environment (Cloudflare build variables) or from .env (local).
// The Storefront token is a public token (it is meant to be used in the browser), .env just keeps it out of git.
import fs from "node:fs";
import path from "node:path";

/** Latest stable Storefront API version (Shopify releases one every quarter: 2027-01 is still a release candidate). */
export const API_VERSION = "2026-10";

export function shopifyEnv(root) {
  const file = path.join(root, ".env");
  const vars = { ...process.env };
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !vars[m[1]]) vars[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  const domain = (vars.SHOPIFY_STORE_DOMAIN || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const token = vars.SHOPIFY_STOREFRONT_TOKEN || "";
  return domain && token ? { domain, token } : null;
}

export async function storefront({ domain, token }, query, variables = {}) {
  const res = await fetch(`https://${domain}/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": token },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.errors) throw new Error(`Storefront API ${res.status}: ${JSON.stringify(json?.errors || json)}`);
  return json.data;
}
