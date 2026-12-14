import { createClient } from "npm:@supabase/supabase-js@2";

function siteBase(origin: string | null): string {
  return origin === "https://renterhere.com" || origin === "https://www.renterhere.com"
    ? "https://renterhere.com/"
    : "https://kiranpatel001200-code.github.io/rentals/";
}
const DEFAULT_ORIGIN = "https://kiranpatel001200-code.github.io";
const ALLOWED_ORIGINS = new Set([
  DEFAULT_ORIGIN,
  "https://renterhere.com",
  "https://www.renterhere.com",
]);
function corsHeaders(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Supabase verifies the JWT signature at the Edge gateway (verify_jwt=true) before
// this handler runs. Read its verified subject/role claims here to avoid a second
// Auth API round-trip that previously produced intermittent 401 responses.
function verifiedUserId(req: Request, supabaseUrl: string): string | null {
  const match = (req.headers.get("authorization") || "").match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  if (!match) return null;
  try {
    const parts = match[1].split(".");
    if (parts.length !== 3) return null;
    const encoded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded));
    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const validId = typeof claims.sub === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub);
    if (!validId || claims.role !== "authenticated" ||
        claims.iss !== baseUrl + "/auth/v1" ||
        typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    return claims.sub;
  } catch {
    return null;
  }
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function profilePhotoMarkup(rawUrl: string | null | undefined, firstName: string): string {
  const initial = esc((firstName.trim().charAt(0) || "R").toUpperCase());
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" && parsed.hostname === "abppfpgazlngdhrejrog.supabase.co") {
        return `<img src="${esc(parsed.href)}" width="72" height="72" alt="${esc(firstName)}'s profile photo" style="display:block;margin:0 auto;width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid #d6e8e3">`;
      }
    } catch {
      // Use the initial when the saved avatar URL is invalid.
    }
  }
  return `<div role="img" aria-label="${initial}" style="display:block;margin:0 auto;width:72px;height:72px;border-radius:50%;background:#e2f2ee;color:#0b7a6e;font:bold 28px Arial,sans-serif;line-height:72px;text-align:center">${initial}</div>`;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const SITE = siteBase(origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!url || !serviceKey || !resendKey) return json({ error: "Notification service is not configured" }, 503, origin);

    const callerId = verifiedUserId(req, url);
    if (!callerId) return json({ error: "Please sign in again to receive message email alerts." }, 401, origin);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => ({}));
    const replyId = typeof body.reply_id === "string" ? body.reply_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(replyId)) {
      return json({ error: "Invalid request" }, 400, origin);
    }

    const { data: reply, error: replyError } = await admin
      .from("inquiry_replies")
      .select("id,inquiry_id,sender_id,recipient_id,notified_at")
      .eq("id", replyId)
      .maybeSingle();
    if (replyError) return json({ error: "Could not check the reply" }, 503, origin);
    if (!reply) return json({ error: "Reply not found" }, 404, origin);
    if (reply.sender_id !== callerId) return json({ error: "Not allowed" }, 403, origin);
    if (reply.notified_at) return json({ skipped: "already notified" }, 200, origin);

    const { data: inquiry, error: inquiryError } = await admin
      .from("inquiries")
      .select("id,listing_id,renter_id,landlord_id")
      .eq("id", reply.inquiry_id)
      .maybeSingle();
    if (inquiryError) return json({ error: "Could not check the conversation" }, 503, origin);
    if (!inquiry) return json({ error: "Conversation not found" }, 404, origin);

    const pairIsValid =
      (reply.sender_id === inquiry.renter_id && reply.recipient_id === inquiry.landlord_id) ||
      (reply.sender_id === inquiry.landlord_id && reply.recipient_id === inquiry.renter_id);
    if (!pairIsValid) return json({ error: "Conversation participant mismatch" }, 403, origin);
    if (reply.sender_id === inquiry.landlord_id) {
      const { data: premium, error: premiumError } = await admin.rpc("listing_premium_active", { p_listing: inquiry.listing_id });
      if (premiumError || premium !== true) return json({ error: "Listing Premium is required to reply as this landlord." }, 403, origin);
    }
    const [{ data: sender }, { data: recipient }, { data: listing }, { data: authRecipient }] = await Promise.all([
      admin.from("profiles").select("full_name,avatar_url").eq("id", reply.sender_id).maybeSingle(),
      admin.from("profiles").select("email,role").eq("id", reply.recipient_id).maybeSingle(),
      admin.from("listings").select("title").eq("id", inquiry.listing_id).maybeSingle(),
      admin.auth.admin.getUserById(reply.recipient_id),
    ]);
    const recipientEmail = recipient?.email || authRecipient?.user?.email || "";
    if (!recipientEmail) return json({ error: "Recipient email is unavailable" }, 503, origin);

    const claimedAt = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin
      .from("inquiry_replies")
      .update({ notified_at: claimedAt })
      .eq("id", reply.id)
      .is("notified_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) return json({ error: "Could not reserve the email notification" }, 503, origin);
    if (!claimed) return json({ skipped: "already notified" }, 200, origin);

    // Recipient-wide rolling cooldown: one message email per recipient every 30 minutes.
    const { data: cooldownClaimRaw, error: cooldownError } = await admin.rpc(
      "renterhere_claim_message_email_cooldown",
      { p_recipient_id: reply.recipient_id },
    );
    if (cooldownError) {
      await admin.from("inquiry_replies").update({ notified_at: null }).eq("id", reply.id).eq("notified_at", claimedAt);
      console.error("RenterHere reply email cooldown check failed", { code: cooldownError.code });
      return json({ error: "Could not reserve the email notification" }, 503, origin);
    }
    if (!cooldownClaimRaw) {
      return json({ skipped: "recipient email cooldown active" }, 200, origin);
    }
    const cooldownClaimAt = String(cooldownClaimRaw);

    const firstName = ((sender?.full_name || "").trim().split(/\s+/)[0] || "Someone").slice(0, 40);
    const avatar = profilePhotoMarkup(sender?.avatar_url, firstName);
    const listingTitle = (listing?.title || "your listing").slice(0, 180);
    const recipientRole = recipient?.role || "renter";
    const tab = recipientRole === "landlord" || recipientRole === "admin" ? "received" : "sent";
    const messageUrl = `${SITE}messages.html?tab=${tab}&inquiry=${encodeURIComponent(inquiry.id)}`;
    const subject = "You have a new message on RenterHere";
    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>You have a new message</title></head>
<body style="margin:0;padding:24px 12px;background:#f4faf8;font-family:Arial,sans-serif;color:#1a2e2c">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d6e8e3;border-radius:18px;padding:26px">
    <div style="text-align:center;margin-bottom:18px">
      <a href="https://renterhere.com/" style="display:inline-block;margin:0 auto 18px;text-decoration:none" aria-label="RenterHere home"><img src="https://renterhere.com/renterhere-mark.svg" width="60" height="60" alt="RenterHere" style="display:block;width:60px;height:60px;margin:0 auto;border:0"></a>
      ${avatar}
      <h1 style="font-size:22px;line-height:1.25;color:#0a2e36;margin:14px 0 6px">You have a new message</h1>
      <p style="font-size:16px;line-height:1.5;margin:12px 0 22px">From <b>${esc(firstName)}</b></p>
    </div>
    <p style="text-align:center;margin:0 0 20px">
      <a href="${messageUrl}" style="display:inline-block;background:#0b7a6e;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 28px;border-radius:10px">View Message</a>
    </p>
    <p style="font-size:12px;line-height:1.5;color:#6b7c78;border-top:1px solid #e5efec;padding-top:16px;margin:0">You received this notification because someone sent you a message on RenterHere. The message itself is available after you sign in.</p>
  </div>
</body>
</html>`;

    const from = (Deno.env.get("RESEND_FROM") || "RenterHere <notifications@mail.renterhere.com>").trim();
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [recipientEmail], subject, html }),
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      await admin.from("inquiry_replies").update({ notified_at: null }).eq("id", reply.id).eq("notified_at", claimedAt);
      const { error: releaseError } = await admin.rpc("renterhere_release_message_email_cooldown", {
        p_recipient_id: reply.recipient_id,
        p_claimed_at: cooldownClaimAt,
      });
      if (releaseError) console.error("RenterHere reply cooldown release failed", { code: releaseError.code });
      return json({ error: "Could not reach the email provider" }, 502, origin);
    }
    if (!response.ok) {
      console.error("RenterHere reply email provider rejected request", { status: response.status });
      await admin.from("inquiry_replies").update({ notified_at: null }).eq("id", reply.id).eq("notified_at", claimedAt);
      const { error: releaseError } = await admin.rpc("renterhere_release_message_email_cooldown", {
        p_recipient_id: reply.recipient_id,
        p_claimed_at: cooldownClaimAt,
      });
      if (releaseError) console.error("RenterHere reply cooldown release failed", { code: releaseError.code });
      return json({ error: "Email provider refused the message", provider_status: response.status }, 502, origin);
    }
    const providerResult = await response.json().catch(() => ({}));
    console.log("RenterHere reply email accepted by provider", { hasMessageId: !!providerResult?.id });
    return json({ ok: true, message_id: providerResult?.id || null }, 200, origin);
  } catch (error) {
    console.error("RenterHere reply notification failed", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Unexpected notification error" }, 500, origin);
  }
});
