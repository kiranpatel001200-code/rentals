import { createClient } from "npm:@supabase/supabase-js@2";

// Browsers may call this function only from these sites. Add more (for example a custom domain)
// with the ALLOWED_ORIGINS secret: comma-separated, e.g. "https://renterhere.com,https://www.renterhere.com".
const DEFAULT_ORIGIN = "https://kiranpatel001200-code.github.io";
const ALLOWED_ORIGINS = Array.from(new Set([
  DEFAULT_ORIGIN,
  "https://renterhere.com",
  "https://www.renterhere.com",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]));
const corsFor = (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : DEFAULT_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
};

// Renter Contact Pass price (renters only). Change it with the secret PASS_PRICE_RENTER.
// Landlords do not buy a Contact Pass: they buy Listing Premium per property (paypal-listing-premium).
const PRICE = Deno.env.get("PASS_PRICE_RENTER") ?? "25.00";
const DAYS = 210; // Fixed seven-month Contact Pass term.
type PayPalEnvironment = "sandbox" | "live";
const PAYPAL_ENVIRONMENT: PayPalEnvironment =
  (Deno.env.get("PAYPAL_ENV") ?? "").trim().toLowerCase() === "live" ? "live" : "sandbox";
const BASE = PAYPAL_ENVIRONMENT === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

function paypalCredentials() {
  // Production checkout is Live-only. Do not fall back to legacy/Sandbox credentials.
  if (PAYPAL_ENVIRONMENT !== "live") {
    throw new Error("RenterHere payments are Live-only. Set PAYPAL_ENV=live to enable checkout.");
  }
  return {
    clientId: (Deno.env.get("PAYPAL_LIVE_CLIENT_ID") ?? "").trim(),
    secret: (Deno.env.get("PAYPAL_LIVE_SECRET") ?? "").trim(),
  };
}
// If a payment is recorded but the pass could not be saved, the same order may be retried for this long.
async function paypalToken(): Promise<string> {
  const { clientId: id, secret } = paypalCredentials();
  if (!id || !secret) throw new Error("PayPal is not configured for the selected environment yet.");
  const r = await fetch(`${BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${id}:${secret}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const d = await r.json();
  if (!r.ok) throw new Error("Could not connect to PayPal.");
  return d.access_token as string;
}

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

function escapeEmailHtml(value: string): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

async function sendPaymentFailureAlert(
  admin: any, user: any, product: string, amount: string, stage: string,
  reason: string, orderId: string | null, attemptId: string,
): Promise<boolean> {
  const apiKey = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM") ?? "RenterHere <notifications@mail.renterhere.com>").trim();
  if (!apiKey || !from) {
    console.error("Payment alert email is not configured (RESEND_API_KEY / RESEND_FROM).");
    return false;
  }
  // Explicitly route RenterHere payment-failure alerts to the requested admin inbox.
  const recipients = ["kiranpatel001200@gmail.com"];
  const safeProduct = String(product).slice(0, 100);
  const safeStage = String(stage).slice(0, 80);
  const safeReason = String(reason || "The buyer's checkout did not complete.").slice(0, 450);
  const safeOrder = String(orderId || "Not created").slice(0, 80);
  const buyer = String(user?.email ?? "Unknown user").slice(0, 200);
  const environment = PAYPAL_ENVIRONMENT.toUpperCase();
  const eventLabel = safeStage === "cancel" ? "payment cancelled" : "payment alert";
  const subject = `RenterHere [${environment}] ${eventLabel} — ${safeProduct}`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;line-height:1.6">
    <h2 style="margin-bottom:8px">${safeStage === "cancel" ? "Payment cancelled" : "Payment attempt needs attention"} (${environment})</h2>
    <p>A payment or checkout event needs review. Confirm the final status in PayPal and RenterHere before changing Premium access.</p>
    <table cellpadding="7" cellspacing="0" style="border-collapse:collapse">
      <tr><td><b>Environment</b></td><td>${escapeEmailHtml(environment)}</td></tr>
      <tr><td><b>Product</b></td><td>${escapeEmailHtml(safeProduct)}</td></tr>
      <tr><td><b>Amount</b></td><td>${escapeEmailHtml(amount)} USD</td></tr>
      <tr><td><b>Buyer account</b></td><td>${escapeEmailHtml(buyer)}</td></tr>
      <tr><td><b>Checkout stage</b></td><td>${escapeEmailHtml(safeStage)}</td></tr>
      <tr><td><b>PayPal order</b></td><td>${escapeEmailHtml(safeOrder)}</td></tr>
      <tr><td><b>Details</b></td><td>${escapeEmailHtml(safeReason)}</td></tr>
    </table>
    <p>Check PayPal activity and RenterHere payment records before taking action.</p>
    <p>RenterHere automated payment alert</p>
  </div>`;
  const textBody = [
    "RenterHere payment alert needs attention",
    "Environment: " + environment,
    "Product: " + safeProduct,
    "Amount: " + amount + " USD", "Buyer account: " + buyer,
    "Checkout stage: " + safeStage, "PayPal order: " + safeOrder,
    "Details: " + safeReason,
    "Check PayPal activity and RenterHere records before taking action.",
  ].join("\n");
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey, "Content-Type": "application/json",
        "Idempotency-Key": "renterhere-payment-alert-" + environment.toLowerCase() + "-" + attemptId,
      },
      body: JSON.stringify({ from, to: recipients, subject, html, text: textBody }),
    });
    if (!response.ok) {
      console.error("Resend rejected the payment alert email. HTTP status:", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Payment alert email request failed:", error);
    return false;
  }
}



async function sendPaymentSuccessAlert(
  user: any, product: string, amount: string, orderId: string,
  captureId: string, expiresAt: string | null, paymentMethod: string,
): Promise<boolean> {
  const apiKey = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM") ?? "RenterHere <notifications@mail.renterhere.com>").trim();
  if (!apiKey || !from) {
    console.error("Payment success email is not configured (RESEND_API_KEY / RESEND_FROM).");
    return false;
  }
  const recipients = ["kiranpatel001200@gmail.com"];
  const safeProduct = String(product).slice(0, 100);
  const buyer = String(user?.email ?? "Unknown user").slice(0, 200);
  const safeOrder = String(orderId).slice(0, 80);
  const safeCapture = String(captureId).slice(0, 80);
  const safeMethod = String(paymentMethod || "unknown").slice(0, 40);
  const environment = PAYPAL_ENVIRONMENT.toUpperCase();
  const activeUntil = expiresAt ? new Date(expiresAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : "Confirmed";
  const subject = `RenterHere [${environment}] payment successful — ${safeProduct}`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;line-height:1.6">
    <h2 style="margin-bottom:8px;color:#087443">Payment successful</h2>
    <p>PayPal confirmed the payment and RenterHere activated the Premium access.</p>
    <table cellpadding="7" cellspacing="0" style="border-collapse:collapse">
      <tr><td><b>Environment</b></td><td>${escapeEmailHtml(environment)}</td></tr>
      <tr><td><b>Product</b></td><td>${escapeEmailHtml(safeProduct)}</td></tr>
      <tr><td><b>Amount paid</b></td><td>${escapeEmailHtml(amount)} USD</td></tr>
      <tr><td><b>Buyer account</b></td><td>${escapeEmailHtml(buyer)}</td></tr>
      <tr><td><b>Payment method</b></td><td>${escapeEmailHtml(safeMethod)}</td></tr>
      <tr><td><b>PayPal order ID</b></td><td>${escapeEmailHtml(safeOrder)}</td></tr>
      <tr><td><b>PayPal capture ID</b></td><td>${escapeEmailHtml(safeCapture)}</td></tr>
      <tr><td><b>Premium active until</b></td><td>${escapeEmailHtml(activeUntil)}</td></tr>
    </table>
    <p>This is an automated RenterHere payment confirmation for your records.</p>
  </div>`;
  const textBody = [
    "RenterHere payment successful",
    "Environment: " + environment,
    "Product: " + safeProduct,
    "Amount paid: " + amount + " USD",
    "Buyer account: " + buyer,
    "Payment method: " + safeMethod,
    "PayPal order ID: " + safeOrder,
    "PayPal capture ID: " + safeCapture,
    "Premium active until: " + activeUntil,
  ].join("\n");
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "renterhere-payment-success-" + environment.toLowerCase() + "-" + safeOrder,
      },
      body: JSON.stringify({ from, to: recipients, subject, html, text: textBody }),
    });
    if (!response.ok) {
      console.error("Resend rejected the payment success email. HTTP status:", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Payment success email request failed:", error);
    return false;
  }
}

Deno.serve(async (req) => {
  const CORS = corsFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u, error: ue } = await supa.auth.getUser();
    if (ue || !u.user) return json({ error: "Please log in first." }, 401);
    const user = u.user;
    const body = await req.json().catch(() => ({}));
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // The Contact Pass is a renter-only product. Landlords pay for Listing Premium on each property instead.
    const { data: prof } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "renter") {
      return json({ error: "The Contact Pass is for renter accounts. Landlords get Listing Premium for each property in My Listings." }, 403);
    }

    // Authenticated quote used by the renter popup so its displayed price matches checkout.
    if (body.action === "config") {
      try {
        const credentials = paypalCredentials();
        // Validate the selected Live app before offering the buyer a card checkout.
        await paypalToken();
        return json({ price: PRICE, days: DAYS, client_id: credentials.clientId, environment: PAYPAL_ENVIRONMENT });
      } catch (error) {
        console.error("Renter Contact Pass PayPal configuration check failed:", (error as Error)?.message ?? "Unknown PayPal configuration error");
        return json({ error: "RenterHere payment checkout is temporarily unavailable. Please contact support before trying again." }, 503);
      }
    }

    // Gate 1: the email must be verified. Gate 2: no payment while a pass is still active.
    async function eligibility(): Promise<Response | null> {
      if (!user.email_confirmed_at) return json({ error: "Please verify your email address first." }, 403);
      const { data: reason } = await admin.rpc("can_buy_pass", { p_uid: user.id });
      if (reason === "not_verified") return json({ error: "Please verify your email address first." }, 403);
      if (reason === "already_active") {
        const { data: cp } = await admin.from("contact_passes").select("expires_at").eq("user_id", user.id).maybeSingle();
        return json({ error: "You already have an active Contact Pass" + (cp?.expires_at ? ` until ${fmt(cp.expires_at)}` : "") + ". You can buy a new one after it expires." }, 409);
      }
      if (reason) return json({ error: "This payment is not available for your account." }, 403);
      return null;
    }

    // A new pass runs from the moment it is granted for seven calendar months.
    async function grantPass(startMs: number) {
      const expiryDate = new Date(startMs);
      const targetYear = expiryDate.getUTCFullYear();
      const targetMonth = expiryDate.getUTCMonth() + 7;
      const originalDay = expiryDate.getUTCDate();
      const target = new Date(Date.UTC(targetYear, targetMonth, 1,
        expiryDate.getUTCHours(), expiryDate.getUTCMinutes(), expiryDate.getUTCSeconds(), expiryDate.getUTCMilliseconds()));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(originalDay, lastDay));
      const exp = target.toISOString();
      const { error } = await admin.from("contact_passes").upsert({
        user_id: user.id,
        granted_at: new Date(startMs).toISOString(),
        expires_at: exp,
        source: "paypal",
      });
      return { error, exp };
    }

    if (body.action === "report-failure") {
      const attemptIdRaw = String(body.attempt_id ?? "");
      const attemptId = /^[a-f0-9-]{36}$/i.test(attemptIdRaw) ? attemptIdRaw : crypto.randomUUID();
      const orderId = String(body.orderID ?? "").slice(0, 40);
      if (orderId && !/^[A-Z0-9-]{8,40}$/i.test(orderId)) return json({ error: "Invalid order reference." }, 400);
      const stage = ["create", "card-checkout", "paypal-checkout", "capture", "cancel", "sdk-load", "eligibility", "recording", "activation"].includes(String(body.stage))
        ? String(body.stage) : "checkout";
      const reason = String(body.reason ?? "The buyer's checkout did not complete.").slice(0, 450);
      if (stage === "cancel") return json({ ok: true, emailed: false, ignored: "user_cancelled" });
      const emailed = await sendPaymentFailureAlert(admin, user, "Renter Contact Pass", String(PRICE), stage, reason, orderId || null, attemptId);
      return json({ ok: true, emailed });
    }

    if (body.action === "create") {
      const blocked = await eligibility();
      if (blocked) return blocked;
      const at = await paypalToken();
      const r = await fetch(`${BASE}/v2/checkout/orders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [{ description: "RenterHere Renter Premium - 7 months", custom_id: user.id, amount: { currency_code: "USD", value: PRICE } }],
        }),
      });
      const d = await r.json();
      if (!r.ok) return json({ error: "Could not start the payment." }, 502);
      return json({ id: d.id });
    }

    if (body.action === "capture") {
      const orderId = String(body.orderID ?? "");
      if (!/^[A-Z0-9]{10,30}$/i.test(orderId)) return json({ error: "Invalid order." }, 400);

      // 1) Already processed? Safe to call twice (double click, flaky connection).
      const { data: used } = await admin.from("pass_payments").select("order_id,user_id,created_at,amount,paypal_capture_id,payment_method").eq("order_id", orderId).maybeSingle();
      if (used) {
        if (used.user_id !== user.id) return json({ error: "This payment was already used." }, 409);
        const { data: cp } = await admin.from("contact_passes").select("expires_at").eq("user_id", user.id).maybeSingle();
        const paidAt = new Date(used.created_at).getTime();
        // A null expiry is an admin-granted non-expiring pass; do not overwrite it.
        const passRunning = Boolean(cp && (cp.expires_at == null || new Date(cp.expires_at).getTime() > Date.now()));
        if (!passRunning) {
          // Recover a captured payment even after a long DB/network outage. Reuse the
          // original payment timestamp so repeated retries never extend the 7-month term.
          const g = await grantPass(paidAt);
          if (g.error) {
            await sendPaymentFailureAlert(admin, user, "Renter Contact Pass", String(used.amount ?? PRICE), "activation", "The captured payment was already recorded, but retrying Contact Pass activation still failed: " + g.error.message, orderId, crypto.randomUUID());
            return json({ error: `Payment received but the pass could not be saved. Please contact support with PayPal order ID ${orderId}.` }, 500);
          }
          if (new Date(g.exp).getTime() <= Date.now()) {
            await sendPaymentFailureAlert(admin, user, "Renter Contact Pass", String(used.amount ?? PRICE), "activation", "The payment record exists, but its original seven-month Contact Pass period has already ended. Please review the order manually.", orderId, crypto.randomUUID());
            return json({ error: `This payment was already processed and its seven-month access period has ended. Please contact support@renterhere.com with PayPal order ID ${orderId}.` }, 409);
          }
          await sendPaymentSuccessAlert(user, "Renter Contact Pass", String(used.amount ?? PRICE), orderId, String(used.paypal_capture_id ?? "Unknown capture"), g.exp, String(used.payment_method ?? "unknown"));
          return json({ ok: true, expires_at: g.exp });
        }
        // The same order is idempotent. Do not grant or extend a second time.
        await sendPaymentSuccessAlert(user, "Renter Contact Pass", String(used.amount ?? PRICE), orderId, String(used.paypal_capture_id ?? "Unknown capture"), cp?.expires_at ?? null, String(used.payment_method ?? "unknown"));
        return json({ ok: true, expires_at: cp?.expires_at ?? null });
      }

      // 2) Look at the PayPal order BEFORE taking any money: it must belong to this user and match the price.
      const at = await paypalToken();
      const orderRes = await fetch(`${BASE}/v2/checkout/orders/${orderId}`, { headers: { Authorization: `Bearer ${at}` } });
      const order = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok) return json({ error: "We could not find this PayPal order." }, 404);
      const orderUnit = order?.purchase_units?.[0];
      if (orderUnit?.custom_id !== user.id || orderUnit?.amount?.currency_code !== "USD" || Number(orderUnit?.amount?.value) !== Number(PRICE)) {
        return json({ error: "The payment did not match this account." }, 402);
      }

      // 3) Capture (only when PayPal says the buyer approved it). An order that is already COMPLETED is simply recorded.
      let done = order;
      if (order.status !== "COMPLETED") {
        const blocked = await eligibility();
        if (blocked) return blocked;
        if (order.status !== "APPROVED") return json({ error: "Please approve the PayPal payment first." }, 409);
        const r = await fetch(`${BASE}/v2/checkout/orders/${orderId}/capture`, {
          method: "POST",
          headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json", "PayPal-Request-Id": `rh-pass-${orderId}` },
        });
        done = await r.json().catch(() => ({}));
        if (!r.ok || done.status !== "COMPLETED") {
          const issue = String(done?.details?.[0]?.issue ?? "");
          const debugId = String(done?.debug_id ?? "");
          if (issue === "INSTRUMENT_DECLINED") {
            console.warn("Renter Contact Pass PayPal funding was declined; allowing buyer to restart checkout.", {
              orderId, issue, debugId: debugId || null,
            });
            return json({
              ok: false,
              restart: true,
              issue,
              error: "PayPal could not approve this card. Please choose another debit or credit card, or use PayPal Wallet.",
            });
          }
          if (issue === "PAYER_ACTION_REQUIRED" || done.status === "PAYER_ACTION_REQUIRED") {
            console.warn("Renter Contact Pass needs additional payer authentication.", {
              orderId, issue: issue || "PAYER_ACTION_REQUIRED", debugId: debugId || null,
            });
            return json({
              ok: false,
              requires_action: true,
              issue: issue || "PAYER_ACTION_REQUIRED",
              error: "Your bank requires an additional security check. Complete the PayPal verification, then try again.",
            });
          }
          if (done.status === "PENDING") {
            console.info("Renter Contact Pass capture is pending.", { orderId });
            return json({
              ok: false,
              pending: true,
              error: "PayPal is still processing this payment. Do not submit another payment. Please check again or contact support@renterhere.com.",
            });
          }
          console.error("Renter Contact Pass capture did not complete.", {
            orderId, httpStatus: r.status, paypalStatus: done.status ?? null,
            issue: issue || null, debugId: debugId || null,
          });
          return json({ error: "The payment was not completed. Please try another payment method or contact support." }, 402);
        }
      }
      const unit = done?.purchase_units?.[0];
      const cap = unit?.payments?.captures?.find((c: { status?: string }) => c.status === "COMPLETED");
      if (!cap) return json({ error: "The payment was not completed." }, 402);
      const owner = cap.custom_id ?? unit?.custom_id;
      if (cap.amount?.currency_code !== "USD" || Number(cap.amount?.value) !== Number(PRICE) || owner !== user.id) {
        return json({ error: "The payment did not match this account." }, 402);
      }

      // 4) Record the payment, then grant the pass. The money is already taken, so a failed record never blocks the pass.
      const payer = done?.payer ?? {};
      const source = done?.payment_source ?? {};
      const card = source.card ?? {};
      const paypalWallet = source.paypal ?? {};
      const breakdown = cap.seller_receivable_breakdown ?? {};
      const fee = Number(breakdown.paypal_fee?.value);
      const net = Number(breakdown.net_amount?.value);
      const paymentMethod = card.last_digits ? "card" : (Object.keys(paypalWallet).length ? "paypal" : "unknown");
      const { error: pe } = await admin.from("pass_payments").insert({
        order_id: orderId,
        user_id: user.id,
        amount: Number(cap.amount.value),
        currency: "USD",
        paypal_capture_id: cap.id,
        paypal_payer_id: payer.payer_id ?? null,
        payer_name: [payer.name?.given_name, payer.name?.surname].filter(Boolean).join(" ") || card.name || null,
        payer_email: payer.email_address ?? null,
        payment_method: paymentMethod,
        card_brand: card.brand ?? null,
        card_last4: /^\d{2,4}$/.test(String(card.last_digits ?? "")) ? String(card.last_digits) : null,
        paypal_fee_amount: Number.isFinite(fee) ? fee : null,
        paypal_net_amount: Number.isFinite(net) ? net : null,
        paypal_environment: PAYPAL_ENVIRONMENT,
        account_role: "renter",
      });
      // 23505 = a parallel request already recorded this same order, which is fine.
      if (pe && pe.code !== "23505") {
        console.error("pass_payments insert failed", orderId, cap.id, pe.message);
        await sendPaymentFailureAlert(admin, user, "Renter Contact Pass", String(cap.amount.value), "recording", "PayPal captured the payment, but the payment audit record could not be saved: " + pe.message, orderId, crypto.randomUUID());
      }

      // PayPal's capture timestamp makes retries deterministic if the audit-row insert
      // succeeded on a later retry or the browser lost the first capture response.
      const capturedAt = Number.isFinite(Date.parse(String(cap.create_time ?? "")))
        ? Date.parse(String(cap.create_time))
        : Date.now();
      const g = await grantPass(capturedAt);
      if (g.error) {
        console.error("contact_passes upsert failed", orderId, cap.id, g.error.message);
        await sendPaymentFailureAlert(admin, user, "Renter Contact Pass", String(cap.amount.value), "activation", "PayPal captured the payment, but Contact Pass activation failed: " + g.error.message, orderId, crypto.randomUUID());
        return json({ error: `Payment received but the pass could not be saved. Please contact support with PayPal order ID ${orderId}.` }, 500);
      }
      // Notify the site owner only after PayPal confirms capture and Contact Pass activation succeeds.
      await sendPaymentSuccessAlert(user, "Renter Contact Pass", String(cap.amount.value), orderId, cap.id, g.exp, paymentMethod);
      return json({ ok: true, expires_at: g.exp });
    }

    return json({ error: "Unknown action." }, 400);
  } catch (e) {
    console.error("paypal-pass error", (e as Error).message);
    return json({ error: (e as Error).message || "Something went wrong." }, 500);
  }
});
