// Colour photos for the product pages:  node scripts/colour-photos.mjs
//
// The product gallery only has photos of a shoe's first colour. Shopify has a full set (side view, on foot,
// from above, heel, sole) for every colour, so this script downloads the photos of the other colours once
// into site/colours/<handle>/ as WebP and writes site/colours/colours.json. The build then adds
// site/colours/swap.js to each product page, which shows the chosen colour's photos.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const OUT = path.join(SITE, "colours");
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const SHOPIFY = path.join(SITE, "x", "amble-theme-dev.myshopify.com", "api", "2024-07");
const VIEWS = ["side view", "on foot", "from above", "heel", "sole"];
const ALT = /^(.+?) in (.+), (side view|on foot|from above|heel|sole)$/;

// the stored Shopify product list (the biggest GraphQL response that has products)
const lists = fs.readdirSync(SHOPIFY).map((f) => path.join(SHOPIFY, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
const products = JSON.parse(fs.readFileSync(lists[0], "utf8")).data.products.edges.map((e) => e.node);
const byTitle = new Map(products.map((p) => [p.title, p]));

const data = {};
let downloaded = 0, kept = 0;
for (const file of fs.readdirSync(path.join(SITE, "pages", "shoes"))) {
  const handle = file.replace(/\.html$/, "");
  const html = fs.readFileSync(path.join(SITE, "pages", "shoes", file), "utf8");
  const first = [...html.matchAll(/alt="([^"]+)"/g)].map((m) => ALT.exec(m[1])).find(Boolean);
  if (!first) continue;
  const [, title, firstColour] = first;
  const product = byTitle.get(title);
  if (!product) continue;
  const colours = {};
  for (const { node: img } of product.images.edges) {
    const m = ALT.exec(img.altText || "");
    if (!m || m[1] !== title || m[2] === firstColour) continue;
    const name = img.url.split("/").pop().split("?")[0].replace(/\.\w+$/, "") + ".webp";
    const dest = path.join(OUT, handle, name);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const res = await fetch(img.url + (img.url.includes("?") ? "&" : "?") + "width=1024");
      if (!res.ok) throw new Error(`${res.status} ${img.url}`);
      const tmp = dest + ".src";
      fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
      execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-i", tmp, "-c:v", "libwebp", "-quality", "82", "-pix_fmt", /\.png$/i.test(img.url.split("?")[0]) ? "yuva420p" : "yuv420p", dest]);
      fs.rmSync(tmp);
      downloaded++;
    } else kept++;
    (colours[m[2]] ||= {})[m[3]] = `/colours/${handle}/${name}`;
  }
  if (Object.keys(colours).length) data[handle] = { title, first: firstColour, views: VIEWS, colours };
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "colours.json"), JSON.stringify(data, null, 1) + "\n");
console.log(`colours.json: ${Object.keys(data).length} products · ${downloaded} photos downloaded, ${kept} already there`);
