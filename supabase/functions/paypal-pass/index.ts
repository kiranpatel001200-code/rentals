Deno.serve(async (_req: Request) => {
  return new Response(JSON.stringify({
    ok: false,
    provider: "paypal",
    retired: true,
    error: "PayPal checkout has been removed from RenterHere. Please use Cashfree card checkout."
  }), {
    status: 410,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
});
