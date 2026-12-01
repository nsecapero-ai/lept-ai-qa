export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/generate" && request.method === "POST") {
      try {
        const { prompt, useSearch, searchQuery } = await request.json();
        if (!prompt) {
          return jsonResponse({ error: "Missing prompt" }, 400);
        }

        let searchContext = "";
        if (useSearch && env.SEARCH_API_KEY) {
          try {
            const q = searchQuery || prompt.slice(0, 180);
            const sRes = await fetch("https://google.serper.dev/search", {
              method: "POST",
              headers: {
                "X-API-KEY": env.SEARCH_API_KEY,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ q, gl: "ph", num: 4 }),
              signal: AbortSignal.timeout(4000)
            });
            if (sRes.ok) {
              const sData = await sRes.json();
              const snippets = (sData.organic || [])
                .map((r) => `- ${r.title}: ${r.snippet}`)
                .join("\n");
              if (snippets) {
                searchContext = `\n\nReference Search Context:\n${snippets}\n`;
              }
            }
          } catch (_) {
            // Skip search grounding if key/endpoint times out
          }
        }

        const fullPrompt = prompt + searchContext;
        const models = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
        let lastError = "Gemini API error";
        let lastStatus = 500;

        if (env.GEMINI_API_KEY) {
          for (const model of models) {
            try {
              const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    contents: [{ parts: [{ text: fullPrompt }] }],
                    generationConfig: {
                      responseMimeType: "application/json",
                      thinkingConfig: { thinkingLevel: "minimal" }
                    }
                  }),
                  signal: AbortSignal.timeout(12000)
                }
              );

              const data = await res.json();
              if (res.ok) {
                const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
                return jsonResponse({ text, model }, 200);
              }

              lastError = data.error?.message || lastError;
              lastStatus = res.status;

              // If region-blocked (400), break straight to Workers AI fallback
              if (res.status === 400 && /location/i.test(lastError)) {
                break;
              }
            } catch (e) {
              lastError = e.message || lastError;
            }
          }
        }

        // Automatic fallback to Cloudflare Workers AI (runs locally on Cloudflare with zero region blocks)
        if (env.AI) {
          const aiRes = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
            messages: [
              {
                role: "system",
                content: "You are a Philippine LEPT exam item writer. Output ONLY a valid raw JSON array with no markdown fences or extra text."
              },
              { role: "user", content: fullPrompt }
            ],
            max_tokens: 4096,
            temperature: 0.6
          });

          const rawText = typeof aiRes.response === "string"
            ? aiRes.response
            : JSON.stringify(aiRes.response || []);
          const start = rawText.indexOf("[");
          const end = rawText.lastIndexOf("]");
          const cleanJson = start >= 0 && end > start ? rawText.slice(start, end + 1) : "[]";

          return jsonResponse({ text: cleanJson, model: "workers-ai-llama-3.3-70b" }, 200);
        }

        return jsonResponse({ error: lastError }, lastStatus);
      } catch (err) {
        return jsonResponse({ error: err.message || "Worker error" }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  }
};

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}
