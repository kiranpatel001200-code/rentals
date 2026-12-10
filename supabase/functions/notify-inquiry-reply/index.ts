import { createClient } from "npm:@supabase/supabase-js@2";

const SITE = "https://kiranpatel001200-code.github.io/rentals/";
const ALLOWED_ORIGIN = "https://kiranpatel001200-code.github.io";
const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function profilePhotoMarkup(rawUrl: string | null | undefined, firstName: string): string {
  const initial = esc((firstName.trim().charAt(0) || "R").toUpperCase());
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" && parsed.hostname === "abppfpgazlngdhrejrog.supabase.co") {
        return `<img src="${esc(parsed.href)}" width="72" height="72" alt="${esc(firstName)}'s profile photo" style="display:block;width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid #d6e8e3">`;
      }
    } catch {
      // Use the initial when the saved avatar URL is invalid.
    }
  }
  return `<div role="img" aria-label="${initial}" style="width:72px;height:72px;border-radius:50%;background:#e2f2ee;color:#0b7a6e;font:bold 28px Arial,sans-serif;line-height:72px;text-align:center">${initial}</div>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);

  try {
    const tokenMatch = (req.headers.get("authorization") || "").match(/^Bearer\\s+(.+)$/i);
    if (!tokenMatch) return json({ error: "Sign in required" }, 401);

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!url || !serviceKey || !resendKey) return json({ error: "Notification service is not configured" }, 503);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: callerData, error: callerError } = await admin.auth.getUser(tokenMatch[1]);
    const caller = callerData?.user;
    if (callerError || !caller) return json({ error: "Invalid session" }, 401);

    const body = await req.json().catch(() => ({}));
    const replyId = typeof body.reply_id === "string" ? body.reply_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(replyId)) {
      return json({ error: "Invalid request" }, 400);
    }

    const { data: reply, error: replyError } = await admin
      .from("inquiry_replies")
      .select("id,inquiry_id,sender_id,recipient_id,notified_at")
      .eq("id", replyId)
      .maybeSingle();
    if (replyError) return json({ error: "Could not check the reply" }, 503);
    if (!reply) return json({ error: "Reply not found" }, 404);
    if (reply.sender_id !== caller.id) return json({ error: "Not allowed" }, 403);
    if (reply.notified_at) return json({ skipped: "already notified" });

    const { data: inquiry, error: inquiryError } = await admin
      .from("inquiries")
      .select("id,listing_id,renter_id,landlord_id")
      .eq("id", reply.inquiry_id)
      .maybeSingle();
    if (inquiryError) return json({ error: "Could not check the conversation" }, 503);
    if (!inquiry) return json({ error: "Conversation not found" }, 404);

    const pairIsValid =
      (reply.sender_id === inquiry.renter_id && reply.recipient_id === inquiry.landlord_id) ||
      (reply.sender_id === inquiry.landlord_id && reply.recipient_id === inquiry.renter_id);
    if (!pairIsValid) return json({ error: "Conversation participant mismatch" }, 403);
    if (reply.sender_id === inquiry.landlord_id) {
      const { data: premium, error: premiumError } = await admin.rpc("listing_premium_active", { p_listing: inquiry.listing_id });
      if (premiumError || premium !== true) return json({ error: "Listing Premium is required to reply as this landlord." }, 403);
    }
    const [{ data: sender }, { data: recipient }, { data: listing }, { data: authRecipient }] = await Promise.all([
      admin.from("profiles").select("full_name,avatar_url").eq("id", reply.sender_id).maybeSingle(),
      admin.from("profiles").select("email,role").eq("id", reply.recipient_id).maybeSingle(),
      admin.from("listings").select("title").eq("id", inquiry.listing_id).maybeSingle(),
      admin.auth.admin.getUserById(reply.recipient_id),
    ]);
    const recipientEmail = recipient?.email || authRecipient?.user?.email || "";
    if (!recipientEmail) return json({ error: "Recipient email is unavailable" }, 503);

    const claimedAt = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin
      .from("inquiry_replies")
      .update({ notified_at: claimedAt })
      .eq("id", reply.id)
      .is("notified_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) return json({ error: "Could not reserve the email notification" }, 503);
    if (!claimed) return json({ skipped: "already notified" });

    const firstName = ((sender?.full_name || "").trim().split(/\\s+/)[0] || "Someone").slice(0, 40);
    const avatar = profilePhotoMarkup(sender?.avatar_url, firstName);
    const listingTitle = (listing?.title || "your listing").slice(0, 180);
    const recipientRole = recipient?.role || "renter";
    const tab = recipientRole === "landlord" || recipientRole === "admin" ? "received" : "sent";
    const messageUrl = `${SITE}messages.html?tab=${tab}&inquiry=${encodeURIComponent(inquiry.id)}`;
    const subject = `New reply from ${firstName} on RenterHere`;
    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>New reply on RenterHere</title></head>
<body style="margin:0;padding:24px 12px;background:#f4faf8;font-family:Arial,sans-serif;color:#1a2e2c">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d6e8e3;border-radius:18px;padding:26px">
    <div style="text-align:center;margin-bottom:18px">
      ${avatar}
      <h1 style="font-size:22px;line-height:1.25;color:#0a2e36;margin:14px 0 6px">New reply from ${esc(firstName)}</h1>
    </div>
    <p style="font-size:16px;line-height:1.55;margin:18px 0">${esc(firstName)} replied in your conversation about <b>${esc(listingTitle)}</b>.</p>
    <p style="font-size:14px;line-height:1.5;color:#5a6e6b;margin:0 0 22px">Sign in to RenterHere to read the reply and continue the conversation.</p>
    <p style="text-align:center;margin:0 0 20px">
      <a href="${messageUrl}" style="display:inline-block;background:#0b7a6e;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 28px;border-radius:10px">View Message</a>
    </p>
    <p style="font-size:12px;line-height:1.5;color:#6b7c78;border-top:1px solid #e5efec;padding-top:16px;margin:0">This notification does not contain the conversation text or the sender's private contact details.</p>
  </div>
</body>
</html>`;

    const configuredSender = Deno.env.get("RESEND_FROM") || "onboarding@resend.dev";
    const senderEmail = configuredSender.match(/<([^<>]+)>/)?.[1] || configuredSender.trim();
    const from = `RenterHere <${senderEmail}>`;
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [recipientEmail], subject, html }),
      });
    } catch {
      await admin.from("inquiry_replies").update({ notified_at: null }).eq("id", reply.id).eq("notified_at", claimedAt);
      return json({ error: "Could not reach the email provider" }, 502);
    }
    if (!response.ok) {
      await admin.from("inquiry_replies").update({ notified_at: null }).eq("id", reply.id).eq("notified_at", claimedAt);
      return json({ error: "Email provider refused the message" }, 502);
    }
    return json({ ok: true });
  } catch {
    return json({ error: "Unexpected notification error" }, 500);
  }
});
