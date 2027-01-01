import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const ALLOWED_ORIGINS = new Set([
  "https://kiranpatel001200-code.github.io",
  "https://renterhere.com",
  "https://www.renterhere.com",
]);
const DEFAULT_ORIGIN = "https://kiranpatel001200-code.github.io";
const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Vary": "Origin",
});
const reply = (body: unknown, status = 200, origin = DEFAULT_ORIGIN) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function getPublishableKey(): string {
  const direct = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (direct) return direct;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : "";
  } catch {
    return "";
  }
}

const LOCK_MESSAGE = "You’ve reached the verification limit. Please come back tomorrow and try again.";

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405, origin);
  if (!ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed." }, 403, origin);

  try {
    const body = await req.json();
    const action = typeof body.action === "string" ? body.action : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return reply({ error: "Please check the email address and try again." }, 400, origin);
    }
    if (action !== "check" && action !== "verify") {
      return reply({ error: "Unsupported verification request." }, 400, origin);
    }

    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
    const publishableKey = getPublishableKey();
    if (!url || !serviceKey || !publishableKey) {
      return reply({ error: "Email verification is temporarily unavailable. Please try again shortly." }, 503, origin);
    }

    const emailHash = await sha256(email);
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    if (action === "verify") {
      const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
      const clientIp = req.headers.get("cf-connecting-ip")?.trim()
        || req.headers.get("x-real-ip")?.trim()
        || forwarded.at(-1)
        || "";
      if (!clientIp) {
        return reply({ error: "Email verification is temporarily unavailable. Please try again shortly." }, 503, origin);
      }
      const ipHash = await sha256(clientIp);
      const { data: ipAllowed, error: ipLimitError } = await admin.rpc("consume_signup_otp_ip_limit", {
        p_ip_hash: ipHash,
      });
      if (ipLimitError || ipAllowed !== true) {
        return reply({
          ok: false,
          locked: false,
          message: "Too many verification attempts from this connection. Please try again in 10 minutes.",
        }, 429, origin);
      }
    }

    const { data: locked, error: lockError } = await admin.rpc("check_signup_otp_lock", {
      p_email_hash: emailHash,
    });
    if (lockError) {
      return reply({ error: "We couldn’t check the verification status. Please try again." }, 503, origin);
    }
    if (locked === true) {
      return reply({ ok: false, locked: true, message: LOCK_MESSAGE }, 200, origin);
    }
    if (action === "check") {
      return reply({ ok: true, locked: false }, 200, origin);
    }

    const token = typeof body.token === "string" ? body.token.replace(/\D/g, "") : "";
    if (!/^\d{6}$/.test(token)) {
      return reply({ ok: false, locked: false, message: "Enter all 6 digits from your email." }, 200, origin);
    }

    const authClient = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await authClient.auth.verifyOtp({
      email,
      token,
      type: "signup",
    });

    if (error) {
      const status = Number((error as { status?: number }).status || 0);
      if ([400, 401, 403, 422].includes(status)) {
        const { data: attemptRows, error: attemptError } = await admin.rpc("record_signup_otp_failure", {
          p_email_hash: emailHash,
        });
        if (attemptError) {
          return reply({ error: "We couldn’t record the verification attempt. Please try again." }, 503, origin);
        }
        const attempt = Array.isArray(attemptRows) ? attemptRows[0] : attemptRows;
        if (attempt?.is_locked === true) {
          return reply({ ok: false, locked: true, message: LOCK_MESSAGE }, 200, origin);
        }
        return reply({
          ok: false,
          locked: false,
          message: "That code doesn’t look right or may have expired. Please check it and try again.",
        }, 200, origin);
      }
      if (status === 429) {
        return reply({
          ok: false,
          locked: false,
          message: "Too many verification requests. Please try again shortly.",
        }, 200, origin);
      }
      return reply({
        error: "We couldn’t verify that code right now. Please try again.",
      }, 502, origin);
    }

    const { error: clearError } = await admin.rpc("clear_signup_otp_failures", {
      p_email_hash: emailHash,
    });
    if (clearError) {
      return reply({ error: "Your email was verified, but we couldn’t finish the sign-in. Please try logging in." }, 503, origin);
    }

    if (!data.session?.access_token || !data.session?.refresh_token) {
      return reply({ error: "Your email was verified, but a sign-in session could not be created. Please log in." }, 502, origin);
    }

    return reply({
      ok: true,
      verified: true,
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    }, 200, origin);
  } catch {
    return reply({ error: "Unexpected verification error. Please try again." }, 500, origin);
  }
});
