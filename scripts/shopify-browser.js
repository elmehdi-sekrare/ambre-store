// Browser side of the Shopify connection. The build writes this to dist/_shopify.js with the config filled in
// (store domain, public Storefront token, API version, country, old → new ID map from site/shopify/variants.json).
//
// 1. Every Storefront request of the cart (Framer Commerce) is sent to the Ambre store by the fetch shim in
//    build.mjs, through toStore()/fromStore(): product/variant IDs of the stored product data are swapped for the
//    Ambre store's IDs on the way out and back on the way in, and the country is set to the store's market.
// 2. ambreCheckout(): the checkout button (and "Buy now") creates a new cart with cartCreate from the cart
//    items, shows userErrors / blocking warnings, then sends the shopper to the cart's checkoutUrl.
(() => {
  const C = __AMBRE_SHOPIFY__;
  const endpoint = `https://${C.domain}/api/${C.version}/graphql.json`;
  const back = {};
  for (const [oldId, newId] of Object.entries(C.ids)) back[newId] = oldId;
  const GID = /gid:\/\/shopify\/(?:ProductVariant|Product)\/\d+/g;
  const swap = (text, map) => text.replace(GID, (id) => map[id] || id);

  // a cart saved in this browser by another store can't be read by this one: start a new cart
  try {
    if (localStorage.getItem("ambre_store") !== C.domain) {
      localStorage.removeItem("shopX_cart_id");
      localStorage.removeItem("shopXtools.cart");
      localStorage.setItem("ambre_store", C.domain);
    }
  } catch (e) {}

  window.__ambreShopify = {
    endpoint,
    token: C.token,
    toStore: (body) => swap(body || "", C.ids).replace(/("(?:countryCode|country)"\s*:\s*")[A-Z]{2}"/g, `$1${C.country}"`),
    fromStore: (text) => swap(text, back),
  };

  async function storefront(query, variables) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Storefront-Access-Token": C.token },
      body: JSON.stringify({ query, variables }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.errors) throw new Error(json?.errors?.[0]?.message || `Shopify answered ${res.status}`);
    return json.data;
  }

  const CART_CREATE = `mutation AmbreCheckout($input: CartInput!, $country: CountryCode) @inContext(country: $country) {
  cartCreate(input: $input) {
    cart { id checkoutUrl totalQuantity }
    userErrors { field message code }
    warnings { code message }
  }
}`;

  // small message box (the cart has no place for checkout errors)
  function notify(message) {
    window.dispatchEvent(new CustomEvent("errorChanged", { detail: message }));
    let box = document.getElementById("ambre-checkout-msg");
    if (!box) {
      box = document.createElement("div");
      box.id = "ambre-checkout-msg";
      box.setAttribute("role", "alert");
      box.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,440px);padding:14px 18px;border-radius:12px;background:#111;color:#fff;font:500 14px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25);cursor:pointer";
      box.addEventListener("click", () => box.remove());
      document.body.appendChild(box);
    }
    box.textContent = message;
    clearTimeout(box._t);
    box._t = setTimeout(() => box.remove(), 8000);
  }

  // cart items of the Framer Commerce cart → CartLineInput[]
  function cartLines() {
    let cart = window.shopXtools?.cart;
    if (!cart) try { cart = JSON.parse(localStorage.getItem("shopXtools.cart") || "null"); } catch (e) {}
    const lines = cart?.lines?.edges?.map((e) => e.node) || cart?.lines?.nodes || [];
    return lines
      .filter((l) => l?.merchandise?.id && l.quantity > 0)
      .map((l) => ({ merchandiseId: l.merchandise.id, quantity: l.quantity, attributes: (l.attributes || []).map(({ key, value }) => ({ key, value })) }));
  }

  // cart attributes + order note the cart drawer keeps in sessionStorage
  function cartExtras() {
    const attributes = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k?.startsWith("fc_cart_attributes_")) {
        try { for (const [key, value] of Object.entries(JSON.parse(sessionStorage.getItem(k) || "{}"))) attributes.push({ key, value: String(value) }); } catch (e) {}
      }
    }
    const note = (sessionStorage.getItem("fc_cart_order_note") || "").trim();
    return { attributes, note };
  }

  let busy = false;
  window.ambreCheckout = async (items) => {
    if (busy) return;
    busy = true;
    try {
      const lines = (items || cartLines()).map((l) => ({
        merchandiseId: C.ids[l.merchandiseId] || l.merchandiseId,
        quantity: l.quantity || 1,
        ...(l.attributes?.length ? { attributes: l.attributes } : {}),
      }));
      if (!lines.length) return notify("Your bag is empty.");
      const { attributes, note } = cartExtras();
      const input = { lines, buyerIdentity: { countryCode: C.country } };
      if (attributes.length) input.attributes = attributes;
      if (note) input.note = note;

      const { cartCreate } = await storefront(CART_CREATE, { input, country: C.country });
      if (cartCreate.userErrors.length) return notify(cartCreate.userErrors.map((e) => e.message).join(" "));
      const cart = cartCreate.cart;
      if (!cart?.checkoutUrl) return notify("Checkout is not available right now. Please try again.");
      // warnings = some items couldn't be added (sold out, not enough stock): stop if the cart came back empty or short
      const wanted = lines.reduce((n, l) => n + l.quantity, 0);
      if (cartCreate.warnings.length && cart.totalQuantity < wanted) return notify(cartCreate.warnings.map((w) => w.message).join(" "));

      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const k = sessionStorage.key(i);
        if (k?.startsWith("fc_cart_attributes_") || k?.startsWith("shopX_cart_attributes_")) sessionStorage.removeItem(k);
      }
      sessionStorage.removeItem("fc_cart_order_note");
      window.location.assign(cart.checkoutUrl);
    } catch (e) {
      console.error("Checkout failed:", e);
      notify("Checkout failed. Please check your connection and try again.");
    } finally {
      busy = false;
    }
  };
})();
