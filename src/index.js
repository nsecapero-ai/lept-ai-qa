export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    // AI Question Generation Endpoint
    if (url.pathname === "/api/generate" && request.method === "POST") {
      try {
        const body = await request.json();
        const prompt = String(body.prompt || "").trim();
        if (!prompt) {
          return jsonResponse({ error: "Missing prompt" }, 400);
        }

        const fullPrompt =
          prompt +
          "\n\nCRITICAL: Return ONLY a valid raw JSON array. Escape any double quotes inside strings with \\\". Do not wrap in markdown code fences.";

        // 1. Try Gemini API first if GEMINI_API_KEY is configured
        if (env.GEMINI_API_KEY) {
          const geminiUrl =
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" +
            encodeURIComponent(env.GEMINI_API_KEY);

          const payload = {
            contents: [{ parts: [{ text: fullPrompt }] }],
            generationConfig: {
              temperature: 0.65,
              maxOutputTokens: 8192,
              responseMimeType: "application/json"
            }
          };

          if (body.useSearch) {
            payload.tools = [{ google_search: {} }];
            delete payload.generationConfig.responseMimeType;
          }

          const gRes = await fetch(geminiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });

          if (gRes.ok) {
            const gData = await gRes.json();
            const rawText =
              gData?.candidates?.[0]?.content?.parts
                ?.map((p) => p.text || "")
                .join("") || "[]";
            return jsonResponse(
              { text: salvageJsonArray(rawText), model: "gemini-2.5-flash" },
              200
            );
          }
        }

        // 2. Fallback to Cloudflare Workers AI (with 8192 token limit + JSON repair)
        if (env.AI) {
          const aiRes = await env.AI.run(
            "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
            {
              messages: [
                {
                  role: "system",
                  content:
                    "You are a Philippine LEPT exam item writer. Output ONLY a valid raw JSON array. Escape all double quotes inside strings with \\\" and never include markdown fences."
                },
                { role: "user", content: fullPrompt }
              ],
              max_tokens: 8192,
              temperature: 0.6
            }
          );

          const rawText =
            typeof aiRes.response === "string"
              ? aiRes.response
              : JSON.stringify(aiRes.response || []);

          return jsonResponse(
            {
              text: salvageJsonArray(rawText),
              model: "workers-ai-llama-3.3-70b"
            },
            200
          );
        }

        return jsonResponse(
          { error: "Neither GEMINI_API_KEY nor AI binding is configured." },
          500
        );
      } catch (err) {
        return jsonResponse(
          { error: err.message || "Server generation error" },
          500
        );
      }
    }

    // Serve static frontend (index.html)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  }
};

function salvageJsonArray(raw) {
  let s = String(raw || "")
    .replace(/^```json\s*|```\s*$/g, "")
    .trim();
  const start = s.indexOf("[");
  if (start < 0) return "[]";
  s = s.slice(start);
  try {
    const parsed = JSON.parse(s);
    return Array.isArray(parsed) ? JSON.stringify(parsed) : "[]";
  } catch (_) {
    // If truncated mid-array, trim back to the last complete '}' object and close ']'
    let cut = s.lastIndexOf("}");
    while (cut > 0) {
      const candidate = s.slice(0, cut + 1) + "]";
      try {
        const parsed = JSON.parse(candidate);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return JSON.stringify(parsed);
        }
      } catch (__) {}
      cut = s.lastIndexOf("}", cut - 1);
    }
    return "[]";
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*"
    }
  });
}
