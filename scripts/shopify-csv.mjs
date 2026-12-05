// Shopify product CSV:  node scripts/build.mjs && node scripts/shopify-csv.mjs [--rate 10]
//
// Writes shopify-products.csv (Shopify's product import format) for the 25 shoes that have a page on the
// site. Titles, options, SKUs and stock come from the stored Shopify product list; descriptions come from
// each product page; image URLs are the live site's own copies (dist/ paths on the live site: AMBRE_SITE_URL, default the first deploy).
// Sizes are stored in US sizes: they become EU sizes (38–45, kids 27–34, see shopify.mjs).
// Prices are stored in USD: they are converted to MAD with --rate (default 10) and rounded to 10 MAD.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { euSize, euSku } from "./shopify.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const DIST = path.join(ROOT, "dist");
const LIVE = (process.env.AMBRE_SITE_URL || "https://ambre-ecom-store.netlify.app").replace(/\/$/, "");
const VENDOR = "Ambre by El Mehdi";
const rateArg = process.argv.indexOf("--rate");
const RATE = rateArg > 0 ? Number(process.argv[rateArg + 1]) : 10;
const toMad = (usd) => (Math.round((Number(usd) * RATE) / 10) * 10).toFixed(2);
const ALT = /^(.+?) in (.+), (side view|on foot|from above|heel|sole)$/;
const VIEWS = ["side view", "on foot", "from above", "heel", "sole"];

if (!fs.existsSync(path.join(DIST, "shoes"))) throw new Error("Run node scripts/build.mjs first (needs dist/)");

// stored Shopify product list = the biggest stored GraphQL response
const API = path.join(SITE, "x", "amble-theme-dev.myshopify.com", "api", "2024-07");
const biggest = fs.readdirSync(API).map((f) => path.join(API, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
const byHandle = new Map(JSON.parse(fs.readFileSync(biggest, "utf8")).data.products.edges.map((e) => [e.node.handle, e.node]));
const colours = JSON.parse(fs.readFileSync(path.join(SITE, "colours", "colours.json"), "utf8"));

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pageText = (html) => {
  const body = html.slice(html.indexOf("<body"));
  return body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "\n").split("\n").map((s) => decode(s.trim())).filter(Boolean);
};
// "Chalk / Sky" (photo alt text) → "Chalk · Sky" (Shopify option value)
const optionName = (alt) => alt.replace(/ \/ /g, " · ");

const HEAD = ["Handle", "Title", "Body (HTML)", "Vendor", "Product Category", "Type", "Tags", "Published",
  "Option1 Name", "Option1 Value", "Option2 Name", "Option2 Value", "Option3 Name", "Option3 Value",
  "Variant SKU", "Variant Grams", "Variant Inventory Tracker", "Variant Inventory Qty", "Variant Inventory Policy",
  "Variant Fulfillment Service", "Variant Price", "Variant Compare At Price", "Variant Requires Shipping", "Variant Taxable",
  "Variant Barcode", "Image Src", "Image Position", "Image Alt Text", "Gift Card", "SEO Title", "SEO Description",
  "Variant Image", "Variant Weight Unit", "Cost per item", "Status"];
const rows = [];
const report = [];

for (const file of fs.readdirSync(path.join(SITE, "pages", "shoes")).sort()) {
  const handle = file.replace(/\.html$/, "");
  const p = byHandle.get(handle);
  if (!p) throw new Error(`No Shopify data for ${handle}`);
  const src = fs.readFileSync(path.join(SITE, "pages", "shoes", file), "utf8");
  const built = fs.readFileSync(path.join(DIST, "shoes", handle, "index.html"), "utf8");

  // description: meta description + Fit / Care / Materials from the page
  const intro = decode(/<meta name="description" content="([^"]*)"/.exec(src)?.[1] || "");
  const t = pageText(src);
  const after = (label, stop) => { const i = t.indexOf(label); if (i < 0) return []; const out = []; for (let k = i + 1; k < t.length && !stop.includes(t[k]); k++) out.push(t[k]); return out; };
  const fit = after("Fit", ["Care"]).join(" ");
  const care = after("Care", ["Materials"]).join(" ");
  const materials = after("Materials", ["Made in"]);
  let body = `<p>${esc(intro)}</p>`;
  if (fit) body += `<h3>Fit</h3><p>${esc(fit)}</p>`;
  if (care) body += `<h3>Care</h3><p>${esc(care)}</p>`;
  if (materials.length) body += `<h3>Materials</h3><ul>${materials.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>`;
  const grams = Number((/(\d+) g$/.exec(t[t.findIndex((s, i) => s.endsWith(" g") && t[i + 1] === "a shoe, US 9")] || "") || [])[1]) || 400;

  // images: first colour from the built page (live paths), other colours from colours.json
  const imgs = []; // { url, alt, colour, view }
  const seen = new Set();
  for (const m of built.matchAll(/<img\b[^>]*>/g)) {
    const tag = m[0];
    const alt = decode(/\balt="([^"]*)"/.exec(tag)?.[1] || "");
    const s = decode(/\bsrc="([^"]*)"/.exec(tag)?.[1] || "");
    const a = ALT.exec(alt);
    if (!a || a[1] !== p.title || !s.startsWith("/_x/framerusercontent.com/") || seen.has(a[2] + a[3])) continue;
    seen.add(a[2] + a[3]);
    imgs.push({ url: LIVE + s, alt, colour: optionName(a[2]), view: a[3] });
  }
  if (!imgs.length) throw new Error(`No gallery photos found on ${handle}`);
  const c = colours[handle];
  if (c) for (const [name, views] of Object.entries(c.colours)) for (const v of VIEWS) if (views[v]) imgs.push({ url: LIVE + views[v], alt: `${p.title} in ${name}, ${v}`, colour: optionName(name), view: v });
  const sideOf = (colour) => (imgs.find((i) => i.colour === colour && i.view === "side view") || imgs[0]).url;

  const options = p.options.map((o) => o.name);
  const variants = p.variants.edges.map((e) => e.node);
  const colourIdx = options.indexOf("Colour");
  const n = Math.max(variants.length, imgs.length);
  for (let i = 0; i < n; i++) {
    const v = variants[i];
    const img = imgs[i];
    const r = Object.fromEntries(HEAD.map((h) => [h, ""]));
    r.Handle = handle;
    if (i === 0) Object.assign(r, {
      Title: p.title, "Body (HTML)": body, Vendor: VENDOR, Type: p.productType, Tags: p.tags.join(", "), Published: "TRUE",
      "Gift Card": "FALSE", "SEO Title": `${p.title} | Ambre`, "SEO Description": intro, Status: "active",
    });
    if (v) {
      const sel = Object.fromEntries(v.selectedOptions.map((o) => [o.name, o.value]));
      options.forEach((name, k) => { if (i === 0) r[`Option${k + 1} Name`] = name; r[`Option${k + 1} Value`] = name === "Size" ? euSize(sel[name]) : sel[name]; });
      Object.assign(r, {
        "Variant SKU": euSku(v.sku), "Variant Grams": String(grams * 2), "Variant Inventory Tracker": "shopify",
        "Variant Inventory Qty": String(v.quantityAvailable ?? 20), "Variant Inventory Policy": "deny", "Variant Fulfillment Service": "manual",
        "Variant Price": toMad(v.price.amount), "Variant Requires Shipping": "TRUE", "Variant Taxable": "TRUE",
        "Variant Image": colourIdx >= 0 ? sideOf(sel.Colour) : imgs[0].url, "Variant Weight Unit": "g",
      });
    }
    if (img) Object.assign(r, { "Image Src": img.url, "Image Position": String(i + 1), "Image Alt Text": img.alt });
    rows.push(r);
  }
  report.push(`${handle.padEnd(14)} ${String(variants.length).padStart(2)} variants  ${String(imgs.length).padStart(2)} photos  ${toMad(p.priceRange.minVariantPrice.amount)} MAD`);
}

const cell = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const csv = [HEAD, ...rows.map((r) => HEAD.map((h) => r[h]))].map((r) => r.map(cell).join(",")).join("\n") + "\n";
fs.writeFileSync(path.join(ROOT, "shopify-products.csv"), csv);
console.log(report.join("\n"));
console.log(`\nshopify-products.csv: ${report.length} products, ${rows.length} rows (rate ${RATE} MAD per USD)`);
