// Variant IDs from the Ambre Shopify store:  node scripts/shopify-variants.mjs
//
// Needs SHOPIFY_STORE_DOMAIN and SHOPIFY_STOREFRONT_TOKEN (.env or environment). For every product page,
// fetches the product by handle through the Storefront API and matches its variants to the stored product
// data by SKU (fallback: same options; stored US sizes are converted to the store's EU sizes first). Writes site/shopify/variants.json:
//   { store, apiVersion, ids: { "<old gid>": "<new gid>" }, products: { <handle>: { id, variants: [...] } } }
// The build (scripts/build.mjs) swaps every old product/variant ID in the product data for the new one,
// so "Add to bag" puts the Ambre store's variants in the cart.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shopifyEnv, storefront, API_VERSION, euSku, euOptions } from "./shopify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const env = shopifyEnv(ROOT);
if (!env) throw new Error("Set SHOPIFY_STORE_DOMAIN and SHOPIFY_STOREFRONT_TOKEN (in .env)");

// stored product data (biggest stored GraphQL response of the original template store)
const API = path.join(SITE, "x", "amble-theme-dev.myshopify.com", "api", "2024-07");
const biggest = fs.readdirSync(API).map((f) => path.join(API, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
const stored = new Map(JSON.parse(fs.readFileSync(biggest, "utf8")).data.products.edges.map((e) => [e.node.handle, e.node]));

const QUERY = `query ProductByHandle($handle: String!) {
  product(handle: $handle) {
    id handle title
    variants(first: 100) { nodes { id sku title availableForSale selectedOptions { name value } price { amount currencyCode } } }
  }
}`;
const optKey = (opts) => opts.map((o) => `${o.name}=${o.value}`).sort().join("|");

const out = { store: env.domain, apiVersion: API_VERSION, ids: {}, products: {} };
const problems = [];
for (const file of fs.readdirSync(path.join(SITE, "pages", "shoes")).sort()) {
  const handle = file.replace(/\.html$/, "");
  const old = stored.get(handle);
  const { product } = await storefront(env, QUERY, { handle });
  if (!product) { problems.push(`${handle}: not found in the store (imported? published to the Online Store / Headless channel?)`); continue; }
  const bySku = new Map(product.variants.nodes.filter((v) => v.sku).map((v) => [v.sku, v]));
  const byOpts = new Map(product.variants.nodes.map((v) => [optKey(v.selectedOptions), v]));
  out.ids[old.id] = product.id;
  const variants = [];
  for (const { node: ov } of old.variants.edges) {
    const nv = (ov.sku && bySku.get(euSku(ov.sku))) || byOpts.get(optKey(euOptions(ov.selectedOptions)));
    if (!nv) { problems.push(`${handle}: no variant for ${ov.sku || ov.title}`); continue; }
    out.ids[ov.id] = nv.id;
    variants.push({ id: nv.id, oldId: ov.id, sku: nv.sku, title: nv.title, price: nv.price.amount, currency: nv.price.currencyCode, available: nv.availableForSale });
  }
  out.products[handle] = { id: product.id, oldId: old.id, title: product.title, variants };
  console.log(`${handle.padEnd(14)} ${String(variants.length).padStart(2)}/${old.variants.edges.length} variants  ${variants[0]?.price} ${variants[0]?.currency}`);
}

fs.mkdirSync(path.join(SITE, "shopify"), { recursive: true });
fs.writeFileSync(path.join(SITE, "shopify", "variants.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`\nsite/shopify/variants.json: ${Object.keys(out.products).length} products, ${Object.keys(out.ids).length} IDs (Storefront API ${API_VERSION})`);
if (problems.length) { console.error("\nProblems:\n" + problems.join("\n")); process.exitCode = 1; }
