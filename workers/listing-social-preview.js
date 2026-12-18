/**
 * RenterHere dynamic social preview Worker.
 *
 * Cloudflare route:
 *   renterhere.com/*
 *
 * Required Worker variables:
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
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  const marker = attribute.toLowerCase() + '="' + key.toLowerCase() + '"';
  const existing = tags.find(tag => tag.toLowerCase().includes(marker));
  const newTag = '<meta ' + attribute + '="' + escapeHtml(key) +
    '" content="' + escapeHtml(value) + '">';
  if (existing) return html.replace(existing, newTag);
  return html.replace("</head>", newTag + "\n</head>");
}

function removeMeta(html, attribute, key) {
  const marker = attribute.toLowerCase() + '="' + key.toLowerCase() + '"';
  return html.replace(/<meta\b[^>]*>/gi, tag =>
    tag.toLowerCase().includes(marker) ? "" : tag
  );
}

function setCanonical(html, url) {
  const links = html.match(/<link\b[^>]*>/gi) || [];
  const existing = links.find(tag => /\brel=["']canonical["']/i.test(tag));
  const newTag = '<link rel="canonical" href="' + escapeHtml(url) + '">';
  if (existing) return html.replace(existing, newTag);
  return html.replace("</head>", newTag + "\n</head>");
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

  const endpoint = new URL(
    env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/listings"
  );
  endpoint.searchParams.set(
    "select",
    "id,title,description,property_type,monthly_rent,bedrooms,city,state,status,landlord_id,deleted_at,listing_images(url,is_primary,display_order)"
  );
  endpoint.searchParams.set("id", "eq." + id);
  endpoint.searchParams.set("status", "eq.approved");
  endpoint.searchParams.set("deleted_at", "is.null");

  const response = await fetch(endpoint.toString(), {
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Accept: "application/json"
    },
    cf: { cacheTtl: 60, cacheEverything: true }
  });
  if (!response.ok) return null;

  const rows = await response.json();
  if (!Array.isArray(rows) || !rows.length) return null;

  // Match the public detail page: a suspended landlord's listing must not
  // receive a public social preview.
  const listing = rows[0];
  if (listing.landlord_id) {
    const ownerEndpoint = new URL(
      env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/profiles"
    );
    ownerEndpoint.searchParams.set("select", "is_banned");
    ownerEndpoint.searchParams.set("id", "eq." + listing.landlord_id);
    const ownerResponse = await fetch(ownerEndpoint.toString(), {
      headers: {
        apikey: env.SUPABASE_PUBLISHABLE_KEY,
        Accept: "application/json"
      },
      cf: { cacheTtl: 60, cacheEverything: true }
    });
    if (ownerResponse.ok) {
      const owners = await ownerResponse.json();
      if (Array.isArray(owners) && owners[0] && owners[0].is_banned === true) {
        return null;
      }
    }
  }
  return listing;
}

function imageForListing(listing) {
  const images = Array.isArray(listing && listing.listing_images)
    ? listing.listing_images.slice()
    : [];
  images.sort((a, b) =>
    Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
    Number(a.display_order || 0) - Number(b.display_order || 0)
  );
  const first = images.find(item =>
    item && typeof item.url === "string" && item.url.startsWith("https://")
  );
  return first ? first.url : FALLBACK_IMAGE;
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);

    // Redirect legacy .html URLs to the clean public URL, preserving query strings.
    // The root remains / rather than /index.
    if (/\.html$/i.test(requestUrl.pathname)) {
      const cleanUrl = new URL(request.url);
      cleanUrl.pathname = cleanUrl.pathname.replace(/\.html$/i, "");
      if (cleanUrl.pathname === "/index") cleanUrl.pathname = "/";
      return Response.redirect(cleanUrl.toString(), 301);
    }

    // Normalize trailing slashes on public page URLs (except the homepage).
    if (requestUrl.pathname.length > 1 && requestUrl.pathname.endsWith("/")) {
      const cleanUrl = new URL(request.url);
      cleanUrl.pathname = cleanUrl.pathname.replace(/\/+$/, "");
      return Response.redirect(cleanUrl.toString(), 301);
    }

    // Render listing share pages server-side so search and social crawlers receive
    // the listing-specific title, description, canonical URL and photo.
    const isListingPage = requestUrl.pathname === "/listing";

    if (!isListingPage) {
      // Clean page URLs map to existing static .html files at the origin.
      // Assets and files with extensions pass through unchanged.
      const lastSegment = requestUrl.pathname.split("/").pop() || "";
      let pageResponse;
      if (requestUrl.pathname !== "/" && !lastSegment.includes(".")) {
        const originUrl = new URL(request.url);
        originUrl.pathname = requestUrl.pathname + ".html";
        pageResponse = await fetch(new Request(originUrl.toString(), request));
      } else {
        pageResponse = await fetch(request);
      }

      // Keep every public HTML page canonical and internally linked without .html.
      const contentType = pageResponse.headers.get("content-type") || "";
      if (!pageResponse.ok || !contentType.includes("text/html")) return pageResponse;

      let pageHtml = await pageResponse.text();
      const canonicalUrl = SITE_URL + (requestUrl.pathname || "/");
      pageHtml = setCanonical(pageHtml, canonicalUrl);
      pageHtml = setMeta(pageHtml, "property", "og:url", canonicalUrl);
      pageHtml = pageHtml.replace(
        /(\\b(?:href|action)\\s*=\\s*)(["'])([^"']+)\\2/gi,
        (match, attr, quote, value) => {
          if (!/\\.html(?:[?#]|$)/i.test(value)) return match;
          let cleanValue = value.replace(/\\.html(?=([?#]|$))/i, "");
          if (cleanValue === "index" || cleanValue === "/index") cleanValue = "/";
          return attr + quote + cleanValue + quote;
        }
      );
      // Also clean absolute RenterHere URLs embedded in structured data.
      pageHtml = pageHtml.replace(
        /(https:\\/\\/renterhere\\.com\\/[^"'\\s<>]*)\\.html(?=([?&#"'\\s]|$))/gi,
        "$1"
      );

      const headers = new Headers(pageResponse.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      return new Response(pageHtml, {
        status: pageResponse.status,
        statusText: pageResponse.statusText,
        headers
      });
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
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
      });
    }

    if (!htmlResponse.ok) {
      return new Response("RenterHere listing page temporarily unavailable.", {
        status: 502,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store"
        }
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
        // Keep a safe generic preview; the browser listing still loads normally.
      }
    }

    html = html.replace(/<title>[\s\S]*?<\/title>/i,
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
      /\.png(?:[?#]|$)/i.test(image) ? "image/png" :
      /\.webp(?:[?#]|$)/i.test(image) ? "image/webp" : "image/jpeg");
    if (image === FALLBACK_IMAGE) {
      html = setMeta(html, "property", "og:image:width", "1200");
      html = setMeta(html, "property", "og:image:height", "630");
    } else {
      // Do not publish false dimensions for a landlord's original photo.
      html = removeMeta(html, "property", "og:image:width");
      html = removeMeta(html, "property", "og:image:height");
    }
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
