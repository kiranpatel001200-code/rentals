/**
 * RenterHere dynamic social preview worker.
 *
 * Attach this Worker to the route:
 *   renterhere.com/listing*
 * (and optionally www.renterhere.com/listing*)
 *
 * The worker only modifies /listing requests. It fetches the existing static
 * listing.html from GitHub Pages source and injects server-side Open Graph /
 * Twitter metadata for approved public listings. The page JavaScript continues
 * to render the interactive listing as before.
 *
 * Worker variables required:
 *   SUPABASE_URL
 *   SUPABASE_PUBLISHABLE_KEY
 */
const SOURCE_HTML =
  "https://raw.githubusercontent.com/kiranpatel001200-code/rentals/main/listing.html";
const FALLBACK_IMAGE =
  "https://renterhere.com/renterhere-social-preview.png";
const SITE_URL = "https://renterhere.com";
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function cleanText(value, maxLength) {
  return String(value == null ? "" : value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength || 180);
}

function setMeta(html, attribute, key, value) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    "<meta\\s+(?=[^>]*\\b" + attribute + "=[\\\"]" + escapedKey +
      "[\\\"])[^>]*>",
    "i"
  );
  const tag = '<meta ' + attribute + '="' + escapeHtml(key) +
    '" content="' + escapeHtml(value) + '">';
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace(/<\\/head>/i, tag + "\\n</head>");
}

function setCanonical(html, url) {
  const tag = '<link rel="canonical" href="' + escapeHtml(url) + '">';
  const pattern = /<link\\s+[^>]*rel=["']canonical["'][^>]*>/i;
  if (pattern.test(html)) return html.replace(pattern, tag);
  return html.replace(/<\\/head>/i, tag + "\\n</head>");
}

function describeListing(listing) {
  const homeType = cleanText(listing.property_type, 35).toLowerCase() || "rental";
  const beds = Number(listing.bedrooms);
  const bedroomText = Number.isFinite(beds)
    ? (beds === 0 ? "Studio" : beds + (beds === 1 ? " bedroom" : " bedrooms"))
    : "";
  const place = [cleanText(listing.city, 60), cleanText(listing.state, 30)]
    .filter(Boolean).join(", ");
  const rent = Number(listing.monthly_rent);
  const rentText = Number.isFinite(rent)
    ? "$" + rent.toLocaleString("en-US") + "/month"
    : "monthly rent";
  const title = cleanText(listing.title, 100) ||
    [bedroomText, homeType, "for rent", place].filter(Boolean).join(" ");
  const details = [bedroomText, homeType, "for rent", place, rentText]
    .filter(Boolean).join(" · ");
  const extra = cleanText(listing.description, 115);
  const description = (details + (extra ? " — " + extra : "") +
    " | View photos and contact the landlord on RenterHere.")
    .slice(0, 280);
  return { title: title + " | RenterHere", description };
}

async function getApprovedListing(id, env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;

  const endpoint = new URL(env.SUPABASE_URL.replace(/\\/$/, "") + "/rest/v1/listings");
  endpoint.searchParams.set(
    "select",
    "id,title,description,property_type,monthly_rent,bedrooms,city,state,status,listing_images(url,is_primary,display_order)"
  );
  endpoint.searchParams.set("id", "eq." + id);
  endpoint.searchParams.set("status", "eq.approved");

  const response = await fetch(endpoint.toString(), {
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: "Bearer " + env.SUPABASE_PUBLISHABLE_KEY,
      Accept: "application/json"
    },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) return null;

  const rows = await response.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  return rows[0];
}

function imageForListing(listing) {
  const images = Array.isArray(listing && listing.listing_images)
    ? listing.listing_images.slice()
    : [];
  images.sort((a, b) =>
    Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
    Number(a.display_order || 0) - Number(b.display_order || 0)
  );
  const url = images.find(item =>
    item && typeof item.url === "string" &&
    /^https:\\/\\//i.test(item.url)
  );
  return url ? url.url : FALLBACK_IMAGE;
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);

    // Only handle the extension-free public share endpoint.
    if (requestUrl.pathname !== "/listing" && requestUrl.pathname !== "/listing/") {
      return fetch(request);
    }

    const id = requestUrl.searchParams.get("id") || "";
    const pageUrl = SITE_URL + "/listing" +
      (id ? "?id=" + encodeURIComponent(id) : "");

    let htmlResponse;
    try {
      htmlResponse = await fetch(SOURCE_HTML, {
        headers: { "User-Agent": "RenterHere-Social-Preview/1.0" },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
    } catch (_) {
      return new Response("RenterHere listing page temporarily unavailable.", {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }

    if (!htmlResponse.ok) {
      return new Response("RenterHere listing page temporarily unavailable.", {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }

    let html = await htmlResponse.text();
    let title = "Rental homes and rooms for rent | RenterHere";
    let description =
      "Explore rental photos, monthly rent, amenities and location. Message the landlord directly on RenterHere.";
    let image = FALLBACK_IMAGE;

    if (UUID_RE.test(id)) {
      try {
        const listing = await getApprovedListing(id, env);
        if (listing) {
          const meta = describeListing(listing);
          title = meta.title;
          description = meta.description;
          image = imageForListing(listing);
        }
      } catch (_) {
        // Keep the safe generic preview; the browser page still loads normally.
      }
    }

    html = html.replace(/<title>[\\s\\S]*?<\\/title>/i,
      "<title>" + escapeHtml(title) + "</title>");
    html = setCanonical(html, pageUrl);
    html = setMeta(html, "name", "description", description);
    html = setMeta(html, "property", "og:type", "article");
    html = setMeta(html, "property", "og:site_name", "RenterHere");
    html = setMeta(html, "property", "og:title", title);
    html = setMeta(html, "property", "og:description", description);
    html = setMeta(html, "property", "og:url", pageUrl);
    html = setMeta(html, "property", "og:image", image);
    html = setMeta(html, "property", "og:image:secure_url", image);
    html = setMeta(html, "property", "og:image:type",
      /\\.png(?:[?#]|$)/i.test(image) ? "image/png" :
      /\\.webp(?:[?#]|$)/i.test(image) ? "image/webp" : "image/jpeg");
    html = setMeta(html, "property", "og:image:width", "1200");
    html = setMeta(html, "property", "og:image:height", "630");
    html = setMeta(html, "property", "og:image:alt", title);
    html = setMeta(html, "name", "twitter:card", "summary_large_image");
    html = setMeta(html, "name", "twitter:title", title);
    html = setMeta(html, "name", "twitter:description", description);
    html = setMeta(html, "name", "twitter:image", image);
    html = setMeta(html, "name", "twitter:image:alt", title);

    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60, s-maxage=60",
        "x-content-type-options": "nosniff"
      }
    });
  }
};
