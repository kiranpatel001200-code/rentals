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

const PRICE = "35.00";
const PLAN_SLUG = "landlord-premium-yearly";
type PayPalEnvironment = "sandbox" | "live";
const ACTIVE_PAYPAL_ENVIRONMENT: PayPalEnvironment =
  (Deno.env.get("PAYPAL_ENV") ?? "").trim().toLowerCase() === "live" ? "live" : "sandbox";

function normalizePayPalEnvironment(value: unknown): PayPalEnvironment {
  const stored = String(value ?? "").trim().toLowerCase();
  if (stored === "live") return "live";
  if (stored === "sandbox") return "sandbox";
  // Older payment rows may predate the environment audit column; preserve the prior active-mode behavior.
  return ACTIVE_PAYPAL_ENVIRONMENT;
}
function paypalBaseFor(environment: PayPalEnvironment) {
  return environment === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}
function paypalCredentials(environment: PayPalEnvironment = ACTIVE_PAYPAL_ENVIRONMENT) {
  if (environment === "live") {
    return {
      clientId: (Deno.env.get("PAYPAL_LIVE_CLIENT_ID") ?? "").trim(),
      secret: (Deno.env.get("PAYPAL_LIVE_SECRET") ?? "").trim(),
    };
  }
  return {
    // Backward-compatible fallback keeps the currently working Sandbox pair online.
    clientId: (Deno.env.get("PAYPAL_SANDBOX_CLIENT_ID") ?? Deno.env.get("PAYPAL_CLIENT_ID") ?? "").trim(),
    secret: (Deno.env.get("PAYPAL_SANDBOX_SECRET") ?? Deno.env.get("PAYPAL_SECRET") ?? "").trim(),
  };
}

async function paypalToken(environment: PayPalEnvironment = ACTIVE_PAYPAL_ENVIRONMENT): Promise<string> {
  const { clientId, secret } = paypalCredentials(environment);
  if (!clientId || !secret) throw new Error("PayPal credentials are not configured for the selected environment.");
  const r = await fetch(paypalBaseFor(environment) + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(clientId + ":" + secret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("Could not authenticate with PayPal. Check the REST app credentials and environment.");
  return d.access_token as string;
}

async function paypalApi(path: string, token: string, method = "GET", body?: unknown, environment: PayPalEnvironment = ACTIVE_PAYPAL_ENVIRONMENT) {
  const r = await fetch(paypalBaseFor(environment) + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const issue = Array.isArray(d.details) ? d.details[0]?.issue : null;
    throw new Error(issue ? "PayPal could not complete this request (" + issue + ")." : "PayPal request failed. Please try again or contact support.");
  }
  return d;
}

function escapeRefundHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

async function sendRefundStatusAlert(
  payment: any, status: string, amount: number, refundId: string | null,
  requestId: string, details: string,
): Promise<boolean> {
  const apiKey = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
  const from = (Deno.env.get("RESEND_FROM") ?? "RenterHere <notifications@mail.renterhere.com>").trim();
  if (!apiKey || !from) {
    console.error("Refund alert email is not configured (RESEND_API_KEY / RESEND_FROM).");
    return false;
  }
  const to = ["kiranpatel001200@gmail.com"];
  const safeStatus = String(status).slice(0, 80);
  const safeDetails = String(details).slice(0, 450);
  const safeRefund = String(refundId || "Not returned").slice(0, 80);
  const environment = normalizePayPalEnvironment(payment.paypal_environment).toUpperCase();
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;line-height:1.6">
    <h2 style="margin-bottom:8px">RenterHere [${environment}] refund status: ${escapeRefundHtml(safeStatus)}</h2>
    <table cellpadding="7" cellspacing="0" style="border-collapse:collapse">
      <tr><td><b>Environment</b></td><td>${escapeRefundHtml(environment)}</td></tr>
      <tr><td><b>Product</b></td><td>Landlord Premium</td></tr>
      <tr><td><b>Payment record</b></td><td>${escapeRefundHtml(payment.id)}</td></tr>
      <tr><td><b>Buyer user ID</b></td><td>${escapeRefundHtml(payment.user_id)}</td></tr>
      <tr><td><b>Original amount</b></td><td>${escapeRefundHtml(payment.amount)} ${escapeRefundHtml(payment.currency)}</td></tr>
      <tr><td><b>Refund amount</b></td><td>${escapeRefundHtml(amount.toFixed(2))} ${escapeRefundHtml(payment.currency)}</td></tr>
      <tr><td><b>PayPal capture ID</b></td><td>${escapeRefundHtml(payment.paypal_capture_id)}</td></tr>
      <tr><td><b>PayPal refund ID</b></td><td>${escapeRefundHtml(safeRefund)}</td></tr>
      <tr><td><b>Details</b></td><td>${escapeRefundHtml(safeDetails)}</td></tr>
    </table>
    <p>RenterHere automated refund alert.</p>
  </div>`;
  const textBody = [
    "RenterHere refund status: " + safeStatus,
    "Environment: " + environment,
    "Product: Landlord Premium",
    "Payment record: " + String(payment.id),
    "Buyer user ID: " + String(payment.user_id),
    "Original amount: " + String(payment.amount) + " " + String(payment.currency),
    "Refund amount: " + amount.toFixed(2) + " " + String(payment.currency),
    "PayPal capture ID: " + String(payment.paypal_capture_id),
    "PayPal refund ID: " + safeRefund,
    "Details: " + safeDetails,
  ].join("\n");
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "renterhere-refund-alert-" + environment.toLowerCase() + "-" + requestId + "-" + safeStatus.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      },
      body: JSON.stringify({ from, to, subject: "RenterHere [" + environment + "] refund " + safeStatus + " — Landlord Premium", html, text: textBody }),
    });
    if (!response.ok) {
      console.error("Resend rejected the refund alert email. HTTP status:", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Refund alert email request failed:", error);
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
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    if (["create", "capture", "admin_refund"].includes(action)) {
      return respond({
        error: "PayPal payment processing has been removed from RenterHere. New payments use Cashfree; historic refunds must be handled in the PayPal dashboard."
      }, 410);
    }

    // Account-wide Landlord Premium has been retired. Keep capture available only
    // for previously created orders; no new yearly account-wide purchases are accepted.
    if (action === "config") return respond({ ready: false, retired: true, error: "Account-wide Landlord Premium is no longer sold. Each listing has its own 7-month Listing Premium." });
    if (action === "create") return respond({ error: "Account-wide Landlord Premium is no longer available. Use Listing Premium on the property you want to promote." }, 410);

    // Administrator-only payment management. The browser never receives PayPal credentials.
    if (action === "admin_list" || action === "admin_refund") {
      if (!profile || profile.role !== "admin") return respond({ error: "Administrator access required." }, 403);
      if (action === "admin_list") {
        const [landlordResult, renterResult, listingResult] = await Promise.all([
          admin.from("payments")
            .select("id,user_id,payment_type,subscription_id,paypal_order_id,paypal_capture_id,amount,currency,status,created_at,payer_name,payer_email,paypal_payer_id,payment_method,card_brand,card_last4,paypal_fee_amount,paypal_net_amount,paypal_environment,account_role,refund_status,refunded_amount,paypal_refund_id,refund_note,refunded_at,profiles!payments_user_id_fkey(full_name,email,user_code,role,is_banned)")
            .eq("payment_type", "subscription")
            .in("status", ["completed", "refunded"])
            .not("paypal_capture_id", "is", null)
            .order("created_at", { ascending: false }).limit(200),
          admin.from("pass_payments")
            .select("order_id,user_id,amount,currency,created_at,paypal_capture_id,paypal_payer_id,payer_name,payer_email,payment_method,card_brand,card_last4,paypal_fee_amount,paypal_net_amount,paypal_environment,account_role,profiles!pass_payments_user_id_fkey(full_name,email,user_code,role,is_banned)")
            .not("paypal_capture_id", "is", null)
            .order("created_at", { ascending: false }).limit(200),
          admin.from("listing_premium_orders")
            .select("id,listing_id,user_id,paypal_order_id,paypal_capture_id,amount,currency,status,created_at,completed_at,expires_at,paypal_payer_id,payer_name,payer_email,payment_method,card_brand,card_last4,paypal_fee_amount,paypal_net_amount,paypal_environment,account_role,profiles!listing_premium_orders_user_id_fkey(full_name,email,user_code,role,is_banned),listings!listing_premium_orders_listing_id_fkey(title,city,state)")
            .in("status", ["completed", "refunded"])
            .not("paypal_capture_id", "is", null)
            .order("created_at", { ascending: false }).limit(200),
        ]);
        if (landlordResult.error || renterResult.error || listingResult.error) {
          console.error("Admin payment report query failed:", landlordResult.error?.message, renterResult.error?.message, listingResult.error?.message);
          throw new Error("Could not load all PayPal payment records. Check payment audit columns and admin permissions.");
        }
        const landlordPayments = (landlordResult.data ?? []).map((row: any) => ({
          ...row,
          purchase_type: "Landlord Premium",
          account_role: row.account_role ?? "landlord",
        }));
        const renterPayments = (renterResult.data ?? []).map((row: any) => ({
          ...row,
          id: "pass-" + row.order_id,
          paypal_order_id: row.order_id,
          payment_type: "contact_pass",
          subscription_id: null,
          status: "completed",
          refund_status: "none",
          refunded_amount: 0,
          purchase_type: row.account_role === "landlord" ? "Landlord Contact Pass" : "Renter Contact Pass",
          account_role: row.account_role ?? row.profiles?.role ?? "renter",
        }));
        const listingPayments = (listingResult.data ?? []).map((row: any) => ({
          ...row,
          payment_type: "listing_premium",
          subscription_id: null,
          refund_status: "none",
          refunded_amount: 0,
          purchase_type: "Listing Premium",
          listing_title: row.listings?.title ?? null,
          listing_location: [row.listings?.city, row.listings?.state].filter(Boolean).join(", "),
          account_role: row.account_role ?? row.profiles?.role ?? "landlord",
        }));
        const payments = [...landlordPayments, ...renterPayments, ...listingPayments]
          .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
          .slice(0, 500);
        return respond({ ok: true, environment: ACTIVE_PAYPAL_ENVIRONMENT, total: payments.length, payments });
      }

      const paymentId = String(body.payment_id ?? "");
      const note = String(body.note ?? "").trim().slice(0, 500);
      const requested = Number(body.amount);
      if (!/^[0-9a-f-]{36}$/i.test(paymentId) || !Number.isFinite(requested) || requested <= 0) {
        return respond({ error: "Choose a valid payment and refund amount." }, 400);
      }
      const { data: payment, error: paymentError } = await admin.from("payments")
        .select("id,user_id,payment_type,subscription_id,paypal_capture_id,amount,currency,status,refund_status,refund_request_id,refunded_amount,paypal_environment")
        .eq("id", paymentId).maybeSingle();
      if (paymentError || !payment) return respond({ error: "Payment record was not found." }, 404);
      if (payment.payment_type !== "subscription" || payment.status !== "completed" || !payment.paypal_capture_id) {
        return respond({ error: "Only completed PayPal Premium payments can be refunded here." }, 409);
      }
      if (payment.refund_status === "completed") return respond({ error: "This payment has already been fully refunded." }, 409);
      if (payment.refund_status === "pending") return respond({ error: "A refund request is already pending. Check PayPal before trying again." }, 409);
      const remaining = Math.round((Number(payment.amount) - Number(payment.refunded_amount || 0)) * 100) / 100;
      const refundAmount = Math.round(requested * 100) / 100;
      if (refundAmount > remaining || refundAmount <= 0) return respond({ error: "Refund amount exceeds the remaining captured amount." }, 400);

      const requestId = crypto.randomUUID(); // Every distinct partial/full refund gets its own idempotency key.
      const { data: locked, error: lockError } = await admin.from("payments")
        .update({ refund_status: "pending", refund_request_id: requestId, refund_note: note || null, refund_error: null })
        .eq("id", paymentId).eq("refund_status", payment.refund_status)
        .select("id").maybeSingle();
      if (lockError || !locked) return respond({ error: "This payment is already being processed. Refresh the dashboard." }, 409);

      const refundEnvironment = normalizePayPalEnvironment(payment.paypal_environment);
      const token = await paypalToken(refundEnvironment);
      let refund: any;
      try {
        const response = await fetch(paypalBaseFor(refundEnvironment) + "/v2/payments/captures/" + encodeURIComponent(payment.paypal_capture_id) + "/refund", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
            "PayPal-Request-Id": requestId,
          },
          body: JSON.stringify({
            amount: { value: refundAmount.toFixed(2), currency_code: payment.currency },
            ...(note ? { note_to_payer: note } : {}),
          }),
        });
        refund = await response.json().catch(() => ({}));
        if (!response.ok) {
          const issue = Array.isArray(refund.details) ? refund.details[0]?.issue : null;
          await admin.from("payments").update({ refund_status: "failed", refund_error: issue || "PayPal rejected the refund request." }).eq("id", paymentId).eq("refund_request_id", requestId);
          await sendRefundStatusAlert(payment, "failed", refundAmount, null, requestId, issue || "PayPal rejected the refund request.");
          return respond({ error: issue ? "PayPal could not issue the refund (" + issue + ")." : "PayPal could not issue the refund. Check PayPal activity." }, 502);
        }
      } catch (_networkError) {
        // Keep the request pending: PayPal may have received it even if the connection dropped.
        await sendRefundStatusAlert(payment, "needs review", refundAmount, null, requestId, "The connection dropped before PayPal returned a final refund result. Check PayPal activity before retrying.");
        return respond({ error: "Refund result is not yet confirmed. Check PayPal activity before retrying.", pending: true }, 202);
      }

      if (!refund?.id || !["COMPLETED", "PENDING"].includes(String(refund.status || ""))) {
        await admin.from("payments").update({ refund_status: "pending", refund_error: "PayPal refund status is not final. Verify in PayPal." }).eq("id", paymentId).eq("refund_request_id", requestId);
        await sendRefundStatusAlert(payment, "pending review", refundAmount, refund?.id ?? null, requestId, "PayPal has not returned a final refund status. Verify the refund in PayPal.");
        return respond({ error: "PayPal accepted or is processing the request, but the final refund status is not confirmed yet.", pending: true }, 202);
      }
      if (refund.status === "PENDING") {
        await admin.from("payments").update({ refund_status: "pending", paypal_refund_id: refund.id, refund_error: "PayPal is processing this refund." }).eq("id", paymentId).eq("refund_request_id", requestId);
        await sendRefundStatusAlert(payment, "pending", refundAmount, refund.id, requestId, "PayPal accepted the refund and is still processing it.");
        return respond({ ok: true, pending: true, refund_id: refund.id });
      }

      const totalRefunded = Math.round((Number(payment.refunded_amount || 0) + refundAmount) * 100) / 100;
      const fullyRefunded = totalRefunded >= Number(payment.amount);
      const { error: saveError } = await admin.from("payments").update({
        refunded_amount: totalRefunded,
        refund_status: fullyRefunded ? "completed" : "none",
        status: fullyRefunded ? "refunded" : "completed",
        paypal_refund_id: refund.id,
        refund_error: null,
        refunded_at: new Date().toISOString(),
      }).eq("id", paymentId).eq("refund_request_id", requestId);
      if (saveError) {
        await sendRefundStatusAlert(payment, "completed - database save failed", refundAmount, refund.id, requestId, "PayPal completed the refund, but RenterHere could not save the refund status: " + saveError.message);
        return respond({ error: "PayPal refunded the payment, but RenterHere could not save the result. Keep PayPal refund ID " + refund.id + " for reconciliation." }, 500);
      }

      if (fullyRefunded && payment.subscription_id) {
        const { count } = await admin.from("payments").select("id", { count: "exact", head: true })
          .eq("subscription_id", payment.subscription_id).eq("status", "completed");
        if (!count || count === 0) {
          await admin.from("landlord_subscriptions").update({ status: "cancelled", current_period_end: new Date().toISOString(), cancel_at_period_end: false })
            .eq("id", payment.subscription_id);
        }
      }
      await sendRefundStatusAlert(payment, fullyRefunded ? "completed" : "partial completed", refundAmount, refund.id, requestId, fullyRefunded ? "The full payment has been refunded successfully." : "A partial refund has been completed successfully.");
      await admin.from("admin_audit_logs").insert({
        admin_id: user.id, action: "paypal_premium_refund",
        target_table: "payments", target_id: paymentId,
        details: { refund_id: refund.id, amount: refundAmount, currency: payment.currency, fully_refunded: fullyRefunded, note: note || null },
      });
      return respond({ ok: true, refund_id: refund.id, refunded_amount: totalRefunded, fully_refunded: fullyRefunded });
    }

    if (!profile || profile.role !== "landlord") return respond({ error: "Landlord accounts only can buy Landlord Premium." }, 403);
    if (profile.is_banned) return respond({ error: "This account cannot make purchases. Contact support." }, 403);

    if (action === "config") {
      const clientId = Deno.env.get("PAYPAL_CLIENT_ID") ?? "";
      const secret = Deno.env.get("PAYPAL_SECRET") ?? "";
      return respond({
        ready: Boolean(clientId && secret),
        client_id: clientId || null,
        environment: ACTIVE_PAYPAL_ENVIRONMENT,
        amount: PRICE,
        currency: "USD",
      });
    }

    if (!user.email_confirmed_at) return respond({ error: "Please verify your email address before purchasing." }, 403);

    const { data: blocked, error: blockedError } = await admin.rpc("is_blocked", { p_uid: user.id });
    if (blockedError) throw new Error("Could not verify account eligibility.");
    if (blocked === true) return respond({ error: "This account cannot make purchases. Contact support." }, 403);

    const { data: plan, error: planError } = await admin
      .from("subscription_plans")
      .select("id")
      .eq("slug", PLAN_SLUG)
      .maybeSingle();
    if (planError || !plan) throw new Error("The annual Landlord Premium plan is not available yet.");

    if (action === "create") {
      const { data: active, error: activeError } = await admin
        .from("landlord_subscriptions")
        .select("id,current_period_end,status")
        .eq("landlord_id", user.id)
        .eq("plan_id", plan.id)
        .in("status", ["active", "trialing"])
        .order("current_period_start", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (activeError) throw new Error("Could not check the current Premium status.");
      if (active && (!active.current_period_end || new Date(active.current_period_end).getTime() > Date.now())) {
        return respond({ error: "Your Landlord Premium is already active. You can renew after it expires." }, 409);
      }

      const token = await paypalToken();
      const order = await paypalApi("/v2/checkout/orders", token, "POST", {
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: PLAN_SLUG,
          custom_id: user.id,
          invoice_id: "RH-LP-" + crypto.randomUUID(),
          description: "RenterHere Landlord Premium - 1 year",
          amount: { currency_code: "USD", value: PRICE },
        }],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "RenterHere",
              shipping_preference: "NO_SHIPPING",
              user_action: "PAY_NOW",
            },
          },
        },
      });
      if (!order.id) throw new Error("PayPal did not return a valid order.");

      const { error: pendingError } = await admin.from("payments").insert({
        user_id: user.id,
        payment_type: "subscription",
        paypal_order_id: order.id,
        amount: Number(PRICE),
        currency: "USD",
        status: "pending",
        account_role: profile.role,
        paypal_environment: ACTIVE_PAYPAL_ENVIRONMENT,
      });
      if (pendingError) throw new Error("The payment order could not be saved. Please contact support before trying again.");
      return respond({ id: order.id });
    }

    if (action === "capture") {
      const orderId = String(body.orderID ?? "");
      if (!/^[A-Z0-9-]{8,40}$/i.test(orderId)) return respond({ error: "Invalid PayPal order." }, 400);

      const { data: pending, error: pendingError } = await admin
        .from("payments")
        .select("id,user_id,amount,currency,status,subscription_id")
        .eq("paypal_order_id", orderId)
        .eq("user_id", user.id)
        .eq("payment_type", "subscription")
        .maybeSingle();
      if (pendingError) throw new Error("Could not verify the pending payment.");
      if (!pending) return respond({ error: "This PayPal order was not created for your account." }, 403);
      if (pending.status === "completed" && pending.subscription_id) {
        const { data: existing } = await admin
          .from("landlord_subscriptions")
          .select("current_period_end")
          .eq("id", pending.subscription_id)
          .maybeSingle();
        return respond({ ok: true, already_completed: true, expires_at: existing?.current_period_end ?? null });
      }
      if (pending.status !== "pending" || Number(pending.amount) !== 35 || pending.currency !== "USD") {
        return respond({ error: "This payment is not in a payable state." }, 409);
      }

      const token = await paypalToken();
      const order = await paypalApi("/v2/checkout/orders/" + encodeURIComponent(orderId), token);
      let orderDetails: any = order;
      const unit = Array.isArray(order.purchase_units)
        ? order.purchase_units.find((item: any) => item.reference_id === PLAN_SLUG && item.custom_id === user.id)
        : null;
      if (!unit || unit.amount?.currency_code !== "USD" || String(unit.amount?.value) !== PRICE) {
        return respond({ error: "The PayPal order amount or account did not match this purchase." }, 402);
      }

      let capture = unit.payments?.captures?.find((item: any) => item.status === "COMPLETED");
      if (order.status !== "COMPLETED") {
        if (order.status !== "APPROVED") return respond({ error: "Approve the PayPal payment before returning here." }, 409);
        const capturedOrder = await paypalApi(
          "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture",
          token,
          "POST",
          {},
        );
        orderDetails = capturedOrder;
        const capturedUnit = capturedOrder.purchase_units?.find((item: any) => item.reference_id === PLAN_SLUG && item.custom_id === user.id);
        capture = capturedUnit?.payments?.captures?.find((item: any) => item.status === "COMPLETED");
        if (capturedOrder.status !== "COMPLETED") return respond({ error: "PayPal has not marked this payment as completed." }, 402);
      }
      if (!capture?.id || capture.amount?.currency_code !== "USD" || String(capture.amount?.value) !== PRICE) {
        return respond({ error: "The captured payment did not match the $35.00 USD annual plan." }, 402);
      }

      const { data: subscriptionId, error: activationError } = await admin.rpc("activate_landlord_premium_payment", {
        p_user_id: user.id,
        p_order_id: orderId,
        p_capture_id: capture.id,
        p_amount: 35.00,
      });
      if (activationError || !subscriptionId) {
        console.error("Landlord Premium activation error:", activationError?.message ?? "No subscription id returned");
        return respond({ error: "PayPal received the payment, but Premium activation needs support. Contact us and provide PayPal order ID " + orderId + "." }, 500);
      }

      const payer = orderDetails.payer ?? {};
      const source = orderDetails.payment_source ?? {};
      const card = source.card ?? {};
      const paypalSource = source.paypal ?? {};
      const breakdown = capture.seller_receivable_breakdown ?? {};
      const fee = Number(breakdown.paypal_fee?.value);
      const net = Number(breakdown.net_amount?.value);
      const paymentMethod = card.last_digits ? "card" : (Object.keys(paypalSource).length ? "paypal" : "unknown");
      const { error: metadataError } = await admin.from("payments").update({
        paypal_payer_id: payer.payer_id ?? null,
        payer_name: [payer.name?.given_name, payer.name?.surname].filter(Boolean).join(" ") || card.name || null,
        payer_email: payer.email_address ?? null,
        payment_method: paymentMethod,
        card_brand: card.brand ?? null,
        card_last4: /^\d{4}$/.test(String(card.last_digits ?? "")) ? String(card.last_digits) : null,
        paypal_fee_amount: Number.isFinite(fee) ? fee : null,
        paypal_net_amount: Number.isFinite(net) ? net : null,
        account_role: profile.role,
        paypal_environment: ACTIVE_PAYPAL_ENVIRONMENT,
      }).eq("paypal_order_id", orderId).eq("user_id", user.id);
      if (metadataError) console.error("Payment metadata could not be saved:", metadataError.message);

      const { data: subscription } = await admin
        .from("landlord_subscriptions")
        .select("current_period_end")
        .eq("id", subscriptionId)
        .maybeSingle();
      return respond({ ok: true, expires_at: subscription?.current_period_end ?? null });
    }

    return respond({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Landlord Premium error:", error);
    return respond({ error: error instanceof Error ? error.message : "Something went wrong. Please try again." }, 500);
  }
});
