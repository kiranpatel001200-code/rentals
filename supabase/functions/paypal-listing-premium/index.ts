import { createClient } from "npm:@supabase/supabase-js@2";
const DEFAULT_ORIGIN = "https://kiranpatel001200-code.github.io";
const ALLOWED_ORIGINS = new Set([
  DEFAULT_ORIGIN,
  "https://renterhere.com",
  "https://www.renterhere.com",
]);
const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const PRICE = (Number(Deno.env.get("LISTING_PREMIUM_PRICE") ?? "35")).toFixed(2);
const TERM_DAYS = 210; // Fixed seven-month Listing Premium term.
const REFERENCE_ID = "renterhere-listing-premium";
type PayPalEnvironment = "sandbox" | "live";
const PAYPAL_ENVIRONMENT: PayPalEnvironment =
  (Deno.env.get("PAYPAL_ENV") ?? "").trim().toLowerCase() === "live" ? "live" : "sandbox";
const isLive = PAYPAL_ENVIRONMENT === "live";
const PAYPAL_BASE = isLive ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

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

async function paypalToken(): Promise<string> {
  const { clientId, secret } = paypalCredentials();
  if (!clientId || !secret) throw new Error("PayPal checkout is not configured yet.");
  const r = await fetch(PAYPAL_BASE + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(clientId + ":" + secret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("Could not authenticate with PayPal. Please contact support.");
  return d.access_token as string;
}

async function paypalApi(path: string, token: string, method = "GET", body?: unknown, requestId?: string) {
  const r = await fetch(PAYPAL_BASE + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(requestId ? { "PayPal-Request-Id": requestId } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const detail = Array.isArray(d.details) ? d.details[0] : null;
    const issue = detail?.issue ?? null;
    const error: any = new Error(issue ? "PayPal could not complete this request (" + issue + ")." : "PayPal request failed. Please try again.");
    error.paypalIssue = issue;
    error.paypalDebugId = d.debug_id ?? null;
    error.paypalDescription = String(detail?.description ?? "").slice(0, 300);
    throw error;
  }
  return d;
}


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
        "Idempotency-Key": "renterhere-payment-alert-" + environment.toLowerCase() + "-" + attemptId + "-" + safeStage + "-" + (safeOrder === "Not created" ? "no-order" : safeOrder),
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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const respond = (body: unknown, status = 200) => json(body, status, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return respond({ error: "Origin not allowed." }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) return respond({ error: "Please log in first." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) throw new Error("Supabase function secrets are incomplete.");

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user) return respond({ error: "Please log in first." }, 401);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("role,is_banned")
      .eq("id", user.id)
      .maybeSingle();
    if (profileError) throw new Error("Could not verify the account profile.");
    if (!profile || !["renter", "landlord"].includes(profile.role)) {
      return respond({ error: "A renter or landlord account is required." }, 403);
    }
    if (profile.is_banned) return respond({ error: "This account cannot make purchases. Contact support." }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");

    if (action === "config") {
      if (!user.email_confirmed_at) return respond({ error: "Please verify your email address first." }, 403);
      const { clientId, secret } = paypalCredentials();
      let ready = Boolean(clientId && secret);
      // Prove the keys really work for the selected environment before the page loads PayPal's script.
      if (ready) {
        try { await paypalToken(); }
        catch (_e) {
          ready = false;
          console.error("PayPal rejected the saved credentials. PAYPAL_ENV is treated as '" + (PAYPAL_ENVIRONMENT) + "'. Check that PAYPAL_LIVE_CLIENT_ID and PAYPAL_LIVE_SECRET belong to the PayPal Live app.");
        }
      }
      return respond({
        ready,
        client_id: clientId || null,
        environment: PAYPAL_ENVIRONMENT,
        amount: PRICE,
        currency: "USD",
        days: TERM_DAYS,
      });
    }

    if (!user.email_confirmed_at) return respond({ error: "Please verify your email address before purchasing." }, 403);
    const { data: blocked, error: blockedError } = await admin.rpc("is_blocked", { p_uid: user.id });
    if (blockedError) throw new Error("Could not verify account eligibility.");
    if (blocked === true) return respond({ error: "This account cannot make purchases. Contact support." }, 403);

    if (action === "report-failure") {
      const orderId = String(body.orderID ?? "").slice(0, 40);
      const listingId = String(body.listing_id ?? "");
      let ownedListing: any = null;
      if (orderId && /^[A-Z0-9-]{8,40}$/i.test(orderId)) {
        const { data: existingOrder, error: orderLookupError } = await admin
          .from("listing_premium_orders").select("listing_id")
          .eq("paypal_order_id", orderId).eq("user_id", user.id).maybeSingle();
        if (orderLookupError) throw new Error("Could not verify the payment alert reference.");
        if (existingOrder?.listing_id) {
          const { data } = await admin.from("listings").select("id,title")
            .eq("id", existingOrder.listing_id).eq("landlord_id", user.id).maybeSingle();
          ownedListing = data;
        }
      }
      if (!ownedListing && /^[0-9a-f-]{36}$/i.test(listingId)) {
        const { data } = await admin.from("listings").select("id,title")
          .eq("id", listingId).eq("landlord_id", user.id).maybeSingle();
        ownedListing = data;
      }
      if (!ownedListing) return respond({ error: "Could not verify the listing for this payment alert." }, 403);
      const attemptIdRaw = String(body.attempt_id ?? "");
      const attemptId = /^[a-f0-9-]{36}$/i.test(attemptIdRaw) ? attemptIdRaw : crypto.randomUUID();
      const stage = ["create", "card-checkout", "capture", "cancel", "sdk-load", "eligibility", "recording", "activation"].includes(String(body.stage))
        ? String(body.stage) : "checkout";
      const reason = String(body.reason ?? "The buyer's checkout did not complete.").slice(0, 450);
      if (stage === "cancel") return respond({ ok: true, emailed: false, ignored: "user_cancelled" });
      const emailed = await sendPaymentFailureAlert(
        admin, user, "Landlord Listing Premium — " + String(ownedListing.title ?? "Listing").slice(0, 80),
        PRICE, stage, reason, orderId || null, attemptId,
      );
      return respond({ ok: true, emailed });
    }

    if (action === "create") {
      const listingId = String(body.listing_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(listingId)) return respond({ error: "Choose a valid listing." }, 400);

      const { data: listing, error: listingError } = await admin
        .from("listings")
        .select("id,title,status,deleted_at,landlord_id,premium_priority,premium_priority_until")
        .eq("id", listingId)
        .eq("landlord_id", user.id)
        .maybeSingle();
      if (listingError) throw new Error("Could not verify your listing.");
      if (!listing || listing.deleted_at || !["approved", "inactive"].includes(listing.status)) {
        return respond({ error: "Only your live listing can be upgraded. Make it live first." }, 409);
      }
      if (listing.premium_priority && (!listing.premium_priority_until || new Date(listing.premium_priority_until).getTime() > Date.now())) {
        return respond({ error: "This listing already has active Premium priority." }, 409);
      }

      // Never supersede a pending order until PayPal confirms it is not approved or captured.
      // This prevents a second checkout from racing an earlier card capture.
      let tokenForCreate: string | null = null;
      const { data: previousOrder, error: previousOrderError } = await admin
        .from("listing_premium_orders")
        .select("id,paypal_order_id,paypal_environment")
        .eq("listing_id", listingId)
        .eq("user_id", user.id)
        .eq("status", "pending")
        .maybeSingle();
      if (previousOrderError) throw new Error("Could not verify your previous checkout.");
      if (previousOrder) {
        if (previousOrder.paypal_environment && previousOrder.paypal_environment !== PAYPAL_ENVIRONMENT) {
          return respond({
            error: "A previous checkout used a different PayPal environment and needs review. Please contact support@renterhere.com before trying again.",
          }, 409);
        }
        try {
          tokenForCreate = await paypalToken();
          const previousPayPalOrder = await paypalApi(
            "/v2/checkout/orders/" + encodeURIComponent(previousOrder.paypal_order_id),
            tokenForCreate,
          );
          const previousUnits = Array.isArray(previousPayPalOrder.purchase_units) ? previousPayPalOrder.purchase_units : [];
          const previousCaptures = previousUnits.flatMap((unit: any) =>
            Array.isArray(unit?.payments?.captures) ? unit.payments.captures : []
          );
          if (previousPayPalOrder.status === "COMPLETED" || previousCaptures.some((capture: any) => capture.status === "COMPLETED")) {
            await sendPaymentFailureAlert(
              admin, user, "Landlord Listing Premium — " + String(listing.title ?? "Listing"),
              PRICE, "capture",
              "A previous PayPal order reports a completed payment, but its local order is still pending. Do not create another charge until this order is reconciled.",
              previousOrder.paypal_order_id, crypto.randomUUID(),
            );
            return respond({
              error: "A previous payment may already have completed. Please do not pay again. Contact support@renterhere.com with your previous order reference.",
              code: "PREVIOUS_PAYMENT_NEEDS_REVIEW",
            }, 409);
          }
          if (!["CREATED", "SAVED", "VOIDED"].includes(String(previousPayPalOrder.status))) {
            return respond({
              error: "Your previous PayPal checkout is still active or needs verification. Please do not start another payment. Contact support@renterhere.com before retrying.",
              code: "PREVIOUS_CHECKOUT_ACTIVE",
            }, 409);
          }
        } catch (previousCheckError) {
          console.error("Could not verify previous Listing Premium PayPal order:", (previousCheckError as Error)?.message ?? "Unknown error");
          return respond({
            error: "We could not safely verify your previous PayPal checkout. No new payment was started. Please contact support@renterhere.com before retrying.",
            code: "PREVIOUS_CHECKOUT_UNVERIFIED",
          }, 409);
        }
        const { error: cancelOldError } = await admin.from("listing_premium_orders")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", previousOrder.id)
          .eq("user_id", user.id)
          .eq("status", "pending");
        if (cancelOldError) throw new Error("Could not close the verified previous checkout.");
      }

      const { data: activeOrder, error: activeError } = await admin
        .from("listing_premium_orders")
        .select("id,expires_at,status")
        .eq("listing_id", listingId)
        .eq("user_id", user.id)
        .eq("status", "completed")
        .gt("expires_at", new Date().toISOString())
        .order("expires_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activeError) throw new Error("Could not check this listing's Premium status.");
      if (activeOrder) return respond({ error: "Listing Premium is already active for this property." }, 409);

      const token = tokenForCreate ?? await paypalToken();
      // No payment_source here on purpose: the order must stay open to whichever method the buyer
      // picks in the PayPal button (card checkout), so it is not locked to a PayPal wallet login.
      const order = await paypalApi("/v2/checkout/orders", token, "POST", {
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: REFERENCE_ID,
          custom_id: listingId,
          invoice_id: "RH-LIST-" + crypto.randomUUID(),
          description: "RenterHere Listing Premium - " + TERM_DAYS + " days",
          amount: { currency_code: "USD", value: PRICE },
        }],
        // Digital service: do not ask the buyer for a shipping address.
        application_context: { shipping_preference: "NO_SHIPPING" },
      });
      if (!order.id) throw new Error("PayPal did not return a valid order.");

      const { error: saveError } = await admin.from("listing_premium_orders").insert({
        listing_id: listingId,
        user_id: user.id,
        paypal_order_id: order.id,
        amount: Number(PRICE),
        currency: "USD",
        status: "pending",
        term_days: TERM_DAYS,
        account_role: profile.role,
        paypal_environment: PAYPAL_ENVIRONMENT,
      });
      if (saveError) throw new Error("The payment order could not be saved. Contact support before retrying.");
      return respond({ id: order.id });
    }

    if (action === "cancel") {
      const orderId = String(body.orderID ?? "");
      if (!/^[A-Z0-9-]{8,40}$/i.test(orderId)) return respond({ error: "Invalid PayPal order." }, 400);

      // Verify the server-owned order and PayPal's latest state before marking it cancelled.
      // A browser/network error must never overwrite a completed payment.
      const { data: localOrder, error: lookupError } = await admin
        .from("listing_premium_orders")
        .select("id,status")
        .eq("paypal_order_id", orderId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (lookupError) throw new Error("Could not verify the checkout record.");
      if (!localOrder) return respond({ error: "This PayPal order was not created for your account." }, 404);
      if (localOrder.status === "completed") {
        return respond({ ok: true, cancelled: false, already_completed: true });
      }

      const token = await paypalToken();
      const paypalOrder = await paypalApi("/v2/checkout/orders/" + encodeURIComponent(orderId), token);
      const units = Array.isArray(paypalOrder.purchase_units) ? paypalOrder.purchase_units : [];
      const captures = units.flatMap((unit: any) =>
        Array.isArray(unit?.payments?.captures) ? unit.payments.captures : []
      );
      if (paypalOrder.status === "COMPLETED" || captures.some((capture: any) => capture.status === "COMPLETED")) {
        // Restore an old locally-cancelled row only after PayPal confirms a completed capture,
        // so the normal capture handler can safely record it and activate Premium.
        if (localOrder.status === "cancelled") {
          const { error: restoreError } = await admin.from("listing_premium_orders")
            .update({ status: "pending", updated_at: new Date().toISOString() })
            .eq("id", localOrder.id)
            .eq("user_id", user.id)
            .eq("status", "cancelled");
          if (restoreError) throw new Error("PayPal completed this payment, but the order could not be restored for activation. Contact support.");
        }
        return respond({ ok: true, cancelled: false, already_completed: true });
      }
      if (paypalOrder.status === "PENDING" || captures.some((capture: any) => capture.status === "PENDING")) {
        return respond({ ok: true, cancelled: false, pending: true, paypal_status: paypalOrder.status ?? "PENDING" });
      }
      // APPROVED is not safe to mark cancelled: a capture request may be in flight
      // at the same time as this browser callback. Leave it pending for reconciliation.
      if (!["CREATED", "SAVED", "VOIDED"].includes(String(paypalOrder.status))) {
        return respond({
          ok: true, cancelled: false, verification_required: true,
          paypal_status: String(paypalOrder.status ?? "UNKNOWN"),
        });
      }
      if (localOrder.status !== "pending") {
        return respond({ ok: true, cancelled: false, status: localOrder.status, paypal_status: paypalOrder.status });
      }

      const { data: cancelled, error: cancelError } = await admin.from("listing_premium_orders")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", localOrder.id)
        .eq("user_id", user.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (cancelError) throw new Error("Could not update the canceled checkout.");
      return respond({ ok: true, cancelled: Boolean(cancelled), paypal_status: paypalOrder.status });
    }

    if (action === "capture") {
      const orderId = String(body.orderID ?? "");
      if (!/^[A-Z0-9-]{8,40}$/i.test(orderId)) return respond({ error: "Invalid PayPal order." }, 400);

      const { data: pending, error: pendingError } = await admin
        .from("listing_premium_orders")
        .select("id,listing_id,user_id,amount,currency,status,expires_at,paypal_capture_id,payment_method")
        .eq("paypal_order_id", orderId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (pendingError) throw new Error("Could not verify the pending payment.");
      if (!pending) return respond({ error: "This PayPal order was not created for your account." }, 403);
      if (pending.status === "completed") {
        const { data: completedListing } = await admin.from("listings").select("title")
          .eq("id", pending.listing_id).eq("landlord_id", user.id).maybeSingle();
        await sendPaymentSuccessAlert(user, "Landlord Listing Premium — " + String(completedListing?.title ?? "Listing"), String(pending.amount), orderId, String(pending.paypal_capture_id ?? "Unknown capture"), pending.expires_at, String(pending.payment_method ?? "unknown"));
        return respond({ ok: true, already_completed: true, expires_at: pending.expires_at });
      }
      if (pending.status !== "pending" || Number(pending.amount) !== Number(PRICE) || pending.currency !== "USD") {
        return respond({ error: "This payment is not in a payable state." }, 409);
      }

      // Re-check ownership and non-deleted state before taking payment; role may be renter or landlord.
      const { data: listing, error: listingError } = await admin
        .from("listings")
        .select("id,title,status,deleted_at,landlord_id")
        .eq("id", pending.listing_id)
        .eq("landlord_id", user.id)
        .maybeSingle();
      if (listingError) throw new Error("Could not recheck listing ownership.");
      if (!listing || listing.deleted_at) return respond({ error: "This listing is no longer available for upgrade." }, 409);
      if (!["approved", "inactive"].includes(String(listing.status))) {
        return respond({
          error: "This listing is not eligible for Premium right now. Only approved or paused listings can be upgraded. No payment was taken.",
          code: "LISTING_NOT_ELIGIBLE",
        }, 409);
      }

      const token = await paypalToken();
      let order = await paypalApi("/v2/checkout/orders/" + encodeURIComponent(orderId), token);
      const findOriginalUnit = (value: any) => Array.isArray(value.purchase_units)
        ? value.purchase_units.find((item: any) => item.reference_id === REFERENCE_ID && item.custom_id === pending.listing_id)
        : null;
      const moneyMatches = (value: any) =>
        value?.currency_code === "USD" &&
        Number.isFinite(Number(value?.value)) &&
        Number(value.value).toFixed(2) === PRICE;

      // Before capturing any money, the GET order response must identify this exact
      // Listing Premium purchase unit and its $35.00 USD amount.
      const originalUnit = findOriginalUnit(order);
      if (!originalUnit || !moneyMatches(originalUnit.amount)) {
        console.error("Listing Premium original PayPal order validation failed:", {
          orderId,
          orderStatus: order.status,
          purchaseUnitCount: Array.isArray(order.purchase_units) ? order.purchase_units.length : 0,
          matchingListingUnitFound: Boolean(originalUnit),
          receivedCurrency: originalUnit?.amount?.currency_code ?? null,
          receivedAmount: originalUnit?.amount?.value ?? null,
          expectedAmount: PRICE,
        });
        return respond({ ok: false, error: "We could not verify the PayPal order for this listing. Please contact support before trying again.", code: "ORDER_AMOUNT_MISMATCH" });
      }

      if (order.status === "PAYER_ACTION_REQUIRED") {
        console.warn("Listing Premium payment requires additional payer authentication:", { orderId });
        return respond({
          ok: false, requires_action: true, code: "PAYER_ACTION_REQUIRED",
          error: "Your bank requires an additional security check. PayPal has not confirmed the payment yet. Please complete the verification and try again.",
        });
      }

      if (order.status !== "COMPLETED") {
        if (order.status !== "APPROVED") {
          console.warn("Listing Premium order is not approved for capture:", { orderId, orderStatus: order.status });
          return respond({ ok: false, error: "PayPal has not approved this payment yet. No successful charge has been confirmed. Please try again.", code: "ORDER_NOT_APPROVED" });
        }
        try {
          order = await paypalApi(
            "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture",
            token,
            "POST",
            {},
            "rh-listing-" + orderId,
          );
        } catch (captureError) {
          const issue = String((captureError as any)?.paypalIssue ?? "");
          const debugId = String((captureError as any)?.paypalDebugId ?? "");
          console.error("Listing Premium PayPal capture API error:", { orderId, issue: issue || "unknown", debugId: debugId || null });
          if (issue === "INSTRUMENT_DECLINED") {
            return respond({
              ok: false, restart: true, issue,
              error: "Your card was declined. Please try another debit or credit card.",
            });
          }
          if (issue === "PAYER_ACTION_REQUIRED") {
            return respond({
              ok: false, requires_action: true, code: issue,
              error: "Your bank requires an additional security check. Please complete the PayPal verification, then try again.",
            });
          }
          return respond({
            ok: false, error: "PayPal could not capture this card payment. Please try another card or contact your card issuer.",
            code: issue || "CAPTURE_FAILED",
          });
        }
      }

      if (order.status !== "COMPLETED") {
        console.info("Listing Premium PayPal order is not complete yet:", { orderId, orderStatus: order.status });
        return respond({
          ok: false, pending: true, code: "PAYMENT_PENDING",
          error: "PayPal is still confirming this payment. Please keep this window open.",
        });
      }

      // PayPal may omit optional purchase-unit identifiers in the capture response.
      // This is still safe: the pre-capture GET above already matched the exact server-created
      // order to this user/listing, and the captured amount below is independently verified.
      const completedUnits = Array.isArray(order.purchase_units) ? order.purchase_units : [];
      const completedUnit = findOriginalUnit(order) ??
        (completedUnits.length === 1 ? completedUnits[0] : null);
      if (!completedUnit) {
        console.error("Listing Premium completed PayPal order has no unambiguous purchase unit:", {
          orderId,
          purchaseUnitCount: completedUnits.length,
          purchaseUnitKeys: completedUnits.map((item: any) => Object.keys(item ?? {})),
        });
        return respond({
          ok: false, error: "PayPal confirmed the order but its purchase details could not be matched. Please contact support before trying again.",
          code: "CAPTURE_UNIT_MISSING",
        });
      }
      // If PayPal includes the order-level amount in the capture response, verify it too.
      // Some capture responses omit it; the required capture.amount check below remains authoritative.
      if (completedUnit.amount && !moneyMatches(completedUnit.amount)) {
        console.error("Listing Premium capture response order amount mismatch:", {
          orderId,
          receivedCurrency: completedUnit.amount?.currency_code ?? null,
          receivedAmount: completedUnit.amount?.value ?? null,
          expectedAmount: PRICE,
        });
        return respond({
          ok: false, error: "The PayPal order amount did not match the Listing Premium price. Please contact support.",
          code: "ORDER_AMOUNT_MISMATCH",
        });
      }

      const captures = Array.isArray(completedUnit?.payments?.captures) ? completedUnit.payments.captures : [];
      const capture = captures.find((item: any) => item.status === "COMPLETED");
      if (!capture) {
        const declinedCapture = captures.find((item: any) => item.status === "DECLINED");
        const pendingCapture = captures.find((item: any) => item.status === "PENDING");
        const failedCapture = captures.find((item: any) => item.status === "FAILED");
        if (declinedCapture) {
          const reason = String(declinedCapture.status_details?.reason ?? "");
          console.warn("Listing Premium PayPal capture was declined:", { orderId, reason: reason || "not supplied" });
          return respond({
            ok: false, error: "PayPal could not approve this card payment. Please use a different card or contact your card issuer.",
            code: "CARD_DECLINED",
          });
        }
        if (pendingCapture) {
          console.info("Listing Premium PayPal capture is still pending:", { orderId, reason: pendingCapture.status_details?.reason ?? null });
          return respond({
            ok: false, pending: true, code: "PAYMENT_PENDING",
            error: "Your card payment is still being processed by PayPal. Please do not submit another payment.",
          });
        }
        if (failedCapture) {
          console.error("Listing Premium PayPal capture failed:", { orderId, reason: failedCapture.status_details?.reason ?? null });
          return respond({
            ok: false, error: "PayPal could not complete this card payment. Please try another card or contact your card issuer.",
            code: "CAPTURE_FAILED",
          });
        }
        console.error("Listing Premium PayPal order has no completed capture:", {
          orderId, orderStatus: order.status, captureStatuses: captures.map((item: any) => item.status),
        });
        return respond({
          ok: false, error: "PayPal has not confirmed a completed payment. Listing Premium has not been activated. Please contact support before trying again.",
          code: "CAPTURE_NOT_CONFIRMED",
        });
      }

      if (!moneyMatches(capture.amount)) {
        console.error("Listing Premium captured amount did not match the requested price:", {
          orderId, captureId: capture.id, receivedCurrency: capture.amount?.currency_code ?? null,
          receivedAmount: capture.amount?.value ?? null, expectedAmount: PRICE,
        });
        return respond({
          ok: false, error: "We could not verify the captured amount with PayPal. Please contact support before trying again.",
          code: "CAPTURE_AMOUNT_MISMATCH",
        });
      }

      const payer = order.payer ?? {};
      const source = order.payment_source ?? {};
      const card = source.card ?? {};
      const paypalSource = source.paypal ?? {};
      const breakdown = capture.seller_receivable_breakdown ?? {};
      const fee = Number(breakdown.paypal_fee?.value);
      const net = Number(breakdown.net_amount?.value);
      const paymentMethod = card.last_digits ? "card" : (Object.keys(paypalSource).length ? "paypal" : "unknown");
      const { error: metadataError } = await admin.from("listing_premium_orders").update({
        paypal_payer_id: payer.payer_id ?? null,
        payer_name: [payer.name?.given_name, payer.name?.surname].filter(Boolean).join(" ") || card.name || null,
        payer_email: payer.email_address ?? null,
        payment_method: paymentMethod,
        card_brand: card.brand ?? null,
        card_last4: /^\d{4}$/.test(String(card.last_digits ?? "")) ? String(card.last_digits) : null,
        paypal_fee_amount: Number.isFinite(fee) ? fee : null,
        paypal_net_amount: Number.isFinite(net) ? net : null,
        paypal_environment: PAYPAL_ENVIRONMENT,
        updated_at: new Date().toISOString(),
      }).eq("id", pending.id).eq("user_id", user.id);
      if (metadataError) {
        console.error("Listing Premium payment metadata could not be saved:", metadataError.message);
        await sendPaymentFailureAlert(admin, user, "Landlord Listing Premium — " + String(listing.title ?? "Listing"), PRICE, "recording", "PayPal captured the payment, but payer and card audit details could not be saved: " + metadataError.message, orderId, crypto.randomUUID());
      }

      const { data: expiry, error: activationError } = await admin.rpc("activate_listing_premium_payment", {
        p_order_id: orderId,
        p_capture_id: capture.id,
        p_amount: Number(PRICE),
      });
      if (activationError || !expiry) {
        console.error("Listing Premium activation error:", activationError?.message ?? "No expiry returned");
        await sendPaymentFailureAlert(admin, user, "Landlord Listing Premium — " + String(listing.title ?? "Listing"), PRICE, "activation", "PayPal confirmed the charge, but Listing Premium could not be activated: " + (activationError?.message ?? "No expiry returned"), orderId, crypto.randomUUID());
        return respond({ error: "PayPal received the payment, but Premium activation needs support. Contact us with PayPal order ID " + orderId + "." }, 500);
      }

      // Notify the site owner only after PayPal confirms capture and Listing Premium activation succeeds.
      await sendPaymentSuccessAlert(user, "Landlord Listing Premium — " + String(listing.title ?? "Listing"), PRICE, orderId, capture.id, String(expiry), paymentMethod);
      return respond({ ok: true, expires_at: expiry });
    }

    return respond({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Listing Premium error:", error);
    return respond({ error: error instanceof Error ? error.message : "Something went wrong. Please try again." }, 500);
  }
});
