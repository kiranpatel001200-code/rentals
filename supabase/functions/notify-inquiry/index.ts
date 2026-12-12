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
      // Only embed profile photos served from this RenterHere Supabase project's HTTPS storage.
      if (parsed.protocol === "https:" && parsed.hostname === "abppfpgazlngdhrejrog.supabase.co") {
        return `<img src="${esc(parsed.href)}" width="72" height="72" alt="${esc(firstName)}'s profile photo" style="display:block;width:72px;height:72px;border-radius:50%;object-fit:cover;border:2px solid #d6e8e3">`;
      }
    } catch {
      // Fall back to the sender's initial if the stored avatar URL is not valid.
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
    const authHeader = req.headers.get("authorization") || "";
    const tokenMatch = authHeader.match(/^Bearer\s+(.+)$/i);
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
    const inquiryId = typeof body.inquiry_id === "string" ? body.inquiry_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(inquiryId)) {
      return json({ error: "Invalid request" }, 400);
    }

    const { data: inq, error: inquiryError } = await admin
      .from("inquiries")
      .select("id,listing_id,landlord_id,renter_id,notified_at")
      .eq("id", inquiryId)
      .maybeSingle();
    if (inquiryError) return json({ error: "Could not check message" }, 503);
    if (!inq) return json({ error: "Message not found" }, 404);

    // Only the renter who created this inquiry may trigger its landlord notification.
    if (inq.renter_id !== caller.id) return json({ error: "Not allowed" }, 403);
    if (inq.notified_at || !inq.landlord_id) return json({ skipped: "already notified or no recipient" });

    const [{ data: listing }, { data: landlord }, { data: renter }, { data: authRenter }, { data: authLandlord }] = await Promise.all([
      admin.from("listings").select("title").eq("id", inq.listing_id).maybeSingle(),
      admin.from("profiles").select("email,full_name").eq("id", inq.landlord_id).maybeSingle(),
      admin.from("profiles").select("full_name,avatar_url").eq("id", inq.renter_id).maybeSingle(),
      admin.auth.admin.getUserById(inq.renter_id),
      admin.auth.admin.getUserById(inq.landlord_id),
    ]);
    const landlordEmail = landlord?.email || authLandlord?.user?.email || "";
    if (!landlordEmail) return json({ error: "Recipient email is unavailable" }, 503);

    const fullName = (renter?.full_name || "").trim();
    const firstName = (fullName.split(/\s+/)[0] || "Someone").slice(0, 40);
    const verified = !!authRenter?.user?.email_confirmed_at;
    const title = (listing?.title || "your listing").slice(0, 200);
    const subject = `New message from ${firstName}${verified ? " ✓ Verified email" : ""}`;
    const avatar = profilePhotoMarkup(renter?.avatar_url, firstName);
    const messageUrl = `${SITE}messages.html?tab=received&inquiry=${encodeURIComponent(inq.id)}`;
    const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>New message on RenterHere</title></head>
<body style="margin:0;padding:24px 12px;background:#f4faf8;font-family:Arial,sans-serif;color:#1a2e2c">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #d6e8e3;border-radius:18px;padding:26px">
    <div style="text-align:center;margin-bottom:18px">
      ${avatar}
      <h1 style="font-size:22px;line-height:1.25;color:#0a2e36;margin:14px 0 6px">New message from ${esc(firstName)}</h1>
      ${verified ? '<p style="margin:0;color:#0f6b4f;font-size:13px;font-weight:bold">✓ Verified email</p>' : ""}
    </div>
    <p style="font-size:16px;line-height:1.55;margin:18px 0"> ${esc(firstName)} sent you a message about <b>${esc(title)}</b>.</p>
    <p style="font-size:14px;line-height:1.5;color:#5a6e6b;margin:0 0 22px">Sign in to RenterHere to view the message and respond using the contact details available to your account.</p>
    <p style="text-align:center;margin:0 0 20px">
      <a href="${messageUrl}" style="display:inline-block;background:#0b7a6e;color:#ffffff;text-decoration:none;font-weight:bold;padding:13px 28px;border-radius:10px">View Message</a>
    </p>
    <p style="font-size:12px;line-height:1.5;color:#6b7c78;border-top:1px solid #e5efec;padding-top:16px;margin:0">You received this email because a renter sent a message about your RenterHere listing. This email does not contain the message text or the sender's private contact details.</p>
  </div>
</body>
</html>`;

    // Claim the notification atomically before sending so concurrent requests cannot email twice.
    const claimAt = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin
      .from("inquiries")
      .update({ notified_at: claimAt })
      .eq("id", inq.id)
      .is("notified_at", null)
      .select("id")
      .maybeSingle();
    if (claimError) return json({ error: "Could not reserve the email notification" }, 503);
    if (!claimed) return json({ skipped: "already notified" });

    const configuredSender = Deno.env.get("RESEND_FROM") || "onboarding@resend.dev";
    const senderEmail = configuredSender.match(/<([^<>]+)>/)?.[1] || configuredSender.trim();
    const sender = `RenterHere <${senderEmail}>`;

    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: sender,
          to: [landlordEmail],
          subject,
          html,
        }),
      });
    } catch {
      await admin.from("inquiries").update({ notified_at: null }).eq("id", inq.id).eq("notified_at", claimAt);
      return json({ error: "Could not reach the email provider" }, 502);
    }

    if (!response.ok) {
      await admin.from("inquiries").update({ notified_at: null }).eq("id", inq.id).eq("notified_at", claimAt);
      return json({ error: "Email provider refused the message" }, 502);
    }
    return json({ ok: true });
  } catch {
    return json({ error: "Unexpected notification error" }, 500);
  }
});
