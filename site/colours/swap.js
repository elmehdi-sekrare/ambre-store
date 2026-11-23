// Product pages: show the photos of the colour the shopper picks.
// The gallery only ships photos of the first colour; window.__AMBRE_COLOUR (added by scripts/build.mjs
// from colours.json) holds this product's other colours: { title, first, views, colours: { "Mint / White": { "side view": url, … } } }.
(() => {
  const D = window.__AMBRE_COLOUR;
  if (!D) return;
  const dot = (c) => c.replace(/ \/ /g, " · ");            // "Mint / White" → "Mint · White" (swatch + badge text)
  const names = [D.first, ...Object.keys(D.colours)];
  const byDot = new Map(names.map((c) => [dot(c), c]));
  const altRe = new RegExp("^" + D.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " in (.+), (" + D.views.join("|") + ")$");
  const key = (u) => (u || "").split(/[?#]/)[0].split("/").pop().replace(/__[0-9a-f]+(?=\.)/, "").replace(/\.\w+$/, "");
  const fileView = new Map();                               // first-colour photo file → view (thumbnails have no alt)
  let current = D.first;

  const ours = (img) => (img.getAttribute("src") || "").startsWith("/colours/");

  function learn() {
    for (const img of document.images) {
      if (ours(img)) continue;
      const m = altRe.exec(img.alt);
      if (m && m[1] === D.first) for (const u of [img.currentSrc, img.src, ...(img.srcset || "").split(",").map((s) => s.trim().split(" ")[0])]) if (u) fileView.set(key(u), m[2]);
    }
  }

  function photo(colour, view) {
    const set = D.colours[colour];
    return set && (set[view] || set["side view"]);
  }

  function apply() {
    learn();
    for (const img of document.images) {
      let view = null;
      if (ours(img)) view = img.dataset.ambreView || null;
      else {                                                // a first-colour photo (new, or React just changed it): remember it
        const m = altRe.exec(img.alt);
        view = m ? m[2] : fileView.get(key(img.currentSrc || img.src)) || null;
        if (!view) continue;
        img.dataset.ambreSrc = img.getAttribute("src") || "";
        img.dataset.ambreSrcset = img.getAttribute("srcset") || "";
        img.dataset.ambreAlt = m ? `${D.title} in ${D.first}, ${view}` : img.getAttribute("alt") || "";
        img.dataset.ambreView = view;
      }
      if (!view) continue;
      const want = current === D.first ? null : photo(current, view);
      if (want) {
        if (img.getAttribute("src") !== want) img.setAttribute("src", want);
        if (img.hasAttribute("srcset")) img.removeAttribute("srcset");
        const alt = `${D.title} in ${current}, ${view}`;
        if (img.dataset.ambreAlt && img.getAttribute("alt") !== alt) img.setAttribute("alt", alt);
      } else if (ours(img)) {
        if (img.dataset.ambreSrcset) img.setAttribute("srcset", img.dataset.ambreSrcset);
        img.setAttribute("src", img.dataset.ambreSrc);
        if (img.dataset.ambreAlt) img.setAttribute("alt", img.dataset.ambreAlt);
      }
    }
    // the colour badge on the photo ("Coral · White  1 / 6")
    for (const el of document.querySelectorAll("span")) {
      if (el.children.length || !byDot.has(el.textContent.trim())) continue;
      if (!/\d+\s*\/\s*\d+\s*$/.test(el.parentElement?.textContent || "")) continue;
      if (el.textContent.trim() !== dot(current)) el.textContent = dot(current);
    }
  }

  // a swatch click: the swatch holds a hidden tooltip with the colour name
  function colourOf(target) {
    for (let el = target, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
      const hits = [...el.querySelectorAll("div")].filter((d) => !d.children.length && byDot.has(d.textContent.trim()));
      if (hits.length === 1) return byDot.get(hits[0].textContent.trim());
      if (hits.length > 1) return null;
    }
    return null;
  }
  document.addEventListener("click", (e) => {
    const c = colourOf(e.target);
    if (c && c !== current) { current = c; apply(); setTimeout(apply, 120); setTimeout(apply, 600); }
  }, true);

  // React re-renders the gallery (slides, thumbnails): put the chosen colour back
  let queued = false;
  new MutationObserver(() => {
    if (current === D.first || queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; apply(); });
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset", "alt"] });
})();
