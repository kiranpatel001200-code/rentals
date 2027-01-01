import { createClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ORIGIN = "https://renterhere.com";
const ALLOWED_ORIGINS = Array.from(new Set([
  DEFAULT_ORIGIN,
  "https://www.renterhere.com",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]));

const MAX_PER_WINDOW = 30;
const WINDOW_MINUTES = 10;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : DEFAULT_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Enter a valid email address." }, 400);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return json({ error: "Service temporarily unavailable." }, 503);
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Use gateway-provided client IP metadata only for abuse throttling.
    // Never use this endpoint to reveal whether an email is registered.
    const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",").map((v) => v.trim()).filter(Boolean);
    const ip = req.headers.get("cf-connecting-ip")?.trim()
      || req.headers.get("x-real-ip")?.trim()
      || forwarded.at(-1)
      || "unknown";
    const since = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString();
    const { count, error: countError } = await admin.from("auth_email_check_log")
      .select("id", { count: "exact", head: true }).eq("ip", ip).gte("created_at", since);
    if (countError) return json({ error: "We could not check this right now. Please try again." }, 503);
    if ((count ?? 0) >= MAX_PER_WINDOW) {
      return json({ error: "Too many attempts. Please wait a few minutes and try again." }, 429);
    }
    const { error: insertError } = await admin.from("auth_email_check_log").insert({ ip });
    if (insertError) return json({ error: "We could not check this right now. Please try again." }, 503);

    return json({ ok: true });
  } catch (error) {
    console.error("check-email error:", (error as Error).message);
    return json({ error: "We could not check this right now. Please try again." }, 500);
  }
});
