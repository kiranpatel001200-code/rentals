import { createClient } from "npm:@supabase/supabase-js@2";

// Same allow-list idea as paypal-pass: add a custom domain later with the ALLOWED_ORIGINS secret.
const DEFAULT_ORIGIN = "https://kiranpatel001200-code.github.io";
const ALLOWED_ORIGINS = Array.from(new Set([
  DEFAULT_ORIGIN,
  "https://renterhere.com",
  "https://www.renterhere.com",
  ...(Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]));
const MAX_PER_WINDOW = 30;           // lookups per IP ...
const WINDOW_MINUTES = 10;           // ... per 10 minutes

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  const CORS = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : DEFAULT_ORIGIN,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "Enter a valid email address." }, 400);
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Throttle by IP so nobody can use this to scan for registered emails.
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const since = new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString();
    const { count } = await admin.from("auth_email_check_log")
      .select("id", { count: "exact", head: true }).eq("ip", ip).gte("created_at", since);
    if ((count ?? 0) >= MAX_PER_WINDOW) {
      return json({ error: "Too many attempts. Please wait a few minutes and try again." }, 429);
    }
    await admin.from("auth_email_check_log").insert({ ip });
    // Tidy up old rows now and then (cheap, keeps the table tiny).
    if (Math.random() < 0.05) {
      await admin.from("auth_email_check_log").delete().lt("created_at", new Date(Date.now() - 24 * 3600 * 1000).toISOString());
    }

    const { data, error } = await admin.rpc("auth_email_status", { p_email: email });
    if (error) throw new Error("Could not check this email right now.");
    return json({ status: data }); // "new" | "password" | "social" | "unconfirmed"
  } catch (e) {
    console.error("check-email error:", (e as Error).message);
    return json({ error: "We could not check this email right now. Please try again." }, 500);
  }
});
