// Gate that must return {allowed:true} before the demo page is allowed to
// start a Vapi call. Blocks (doesn't just meter) once a cap is hit.
const DAILY_CAP = 20;   // total demo starts/day, across all visitors
const PER_IP_CAP = 3;   // demo starts/day, per visitor
const TTL_SECONDS = 90000; // ~25h, so counters self-clear a bit past midnight UTC

const ALLOWED_ORIGINS = new Set([
  "https://fhdchnd.github.io",
  "https://vendflair.com",
]);

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.has(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = { "Content-Type": "application/json", ...corsHeaders(origin) };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    // Manual kill switch: `wrangler kv key put --binding=DEMO_GATE paused 1`
    const paused = await env.DEMO_GATE.get("paused");
    if (paused) {
      return new Response(JSON.stringify({ allowed: false, reason: "paused" }), { headers });
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const date = new Date().toISOString().slice(0, 10);
    const dailyKey = `daily:${date}`;
    const ipKey = `ip:${date}:${ip}`;

    const [dailyCount, ipCount] = await Promise.all([
      env.DEMO_GATE.get(dailyKey).then((v) => parseInt(v || "0", 10)),
      env.DEMO_GATE.get(ipKey).then((v) => parseInt(v || "0", 10)),
    ]);

    if (dailyCount >= DAILY_CAP) {
      return new Response(JSON.stringify({ allowed: false, reason: "daily_cap" }), { headers });
    }
    if (ipCount >= PER_IP_CAP) {
      return new Response(JSON.stringify({ allowed: false, reason: "ip_cap" }), { headers });
    }

    await Promise.all([
      env.DEMO_GATE.put(dailyKey, String(dailyCount + 1), { expirationTtl: TTL_SECONDS }),
      env.DEMO_GATE.put(ipKey, String(ipCount + 1), { expirationTtl: TTL_SECONDS }),
    ]);

    return new Response(JSON.stringify({ allowed: true }), { headers });
  },
};
