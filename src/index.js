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
          const q = searchQuery || prompt.slice(0, 180);
          const sRes = await fetch("https://google.serper.dev/search", {
            method: "POST",
            headers: {
              "X-API-KEY": env.SEARCH_API_KEY,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ q, gl: "ph", num: 4 })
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
        }

        const models = ["gemini-3.8-flash", "gemini-3.8-flash-lite"];
        let lastError = "Gemini API error";
        let lastStatus = 500;

        for (const model of models) {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt + searchContext }] }],
                generationConfig: {
                  responseMimeType: "application/json",
                  temperature: 0.7,
                  thinkingConfig: { thinkingBudget: 0 }
                }
              })
            }
          );

          const data = await res.json();
          if (res.ok) {
            const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
            return jsonResponse({ text, model }, 200);
          }

          lastError = data.error?.message || lastError;
          lastStatus = res.status;

          // Retry on next model only if busy/overloaded (503 or 429)
          if (res.status !== 503 && res.status !== 429) {
            break;
          }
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
