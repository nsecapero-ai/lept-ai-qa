export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/generate") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }

      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
      }

      if (!env.GEMINI_API_KEY) {
        return jsonResponse({ error: "Missing GEMINI_API_KEY on Worker." }, 500);
      }

      try {
        const body = await request.json().catch(() => ({}));
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";

        if (!prompt) {
          return jsonResponse({ error: "Prompt is required." }, 400);
        }

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
            }),
          }
        );

        const data = await geminiRes.json();

        if (!geminiRes.ok) {
          return jsonResponse(
            { error: data?.error?.message || "Gemini API error" },
            geminiRes.status
          );
        }

        const text =
          data?.candidates?.[0]?.content?.parts
            ?.map((part) => part.text || "")
            .join("") || "";

        return jsonResponse({ text, raw: data }, 200);
      } catch (err) {
        return jsonResponse({ error: err?.message || "Server error" }, 500);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(),
    },
  });
}
