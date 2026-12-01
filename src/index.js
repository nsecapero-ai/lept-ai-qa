export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    if (url.pathname === "/api/generate" && request.method === "POST") {
      try {
        const body = await request.json();
        const prompt = String(body.prompt || "").trim();
        if (!prompt) {
          return jsonResponse({ error: "Missing prompt" }, 400);
        }

        const fullPrompt =
          prompt +
          "\n\nRULES: Return ONLY a raw JSON array. Keep 'why' to max 12 words and each 'x' item to max 8 words. Escape internal quotes with \\\". No markdown.";

        let geminiErr = "";

        // 1. Try Gemini 2.5 Flash & 2.0 Flash
        if (env.GEMINI_API_KEY) {
          const models = ["gemini-3.8-flash", "gemini-2.5-flash"];
          for (const model of models) {
            const geminiUrl =
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=` +
              encodeURIComponent(env.GEMINI_API_KEY);

            const payload = {
              contents: [{ parts: [{ text: fullPrompt }] }],
              generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 8192
              }
            };

            if (body.useSearch) {
              payload.tools = [{ google_search: {} }];
            } else {
              payload.generationConfig.responseMimeType = "application/json";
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
                { text: salvageJsonArray(rawText), model },
                200
              );
            } else {
              const errTxt = await gRes.text();
              geminiErr = `${model} (${gRes.status}): ${errTxt.slice(0, 180)}`;
            }
          }
        }

        // 2. Fallback to Cloudflare Workers AI if Gemini failed or key is missing
        if (env.AI) {
          try {
            const aiRes = await env.AI.run(
              "@cf/meta/llama-3.1-8b-instruct-fast",
              {
                messages: [
                  {
                    role: "system",
                    content:
                      "You write concise Philippine LEPT multiple-choice questions. Output ONLY a valid raw JSON array."
                  },
                  { role: "user", content: fullPrompt }
                ],
                max_tokens: 4096,
                temperature: 0.65
              }
            );

            const rawText =
              typeof aiRes.response === "string"
                ? aiRes.response
                : JSON.stringify(aiRes.response || []);

            return jsonResponse(
              {
                text: salvageJsonArray(rawText),
                model: "workers-ai-llama-3.1-8b-fast"
              },
              200
            );
          } catch (aiErr) {
            return jsonResponse(
              {
                error: geminiErr
                  ? `Gemini failed [${geminiErr}] & Workers AI failed [${aiErr.message}]`
                  : aiErr.message
              },
              502
            );
          }
        }

        return jsonResponse(
          { error: geminiErr || "No AI provider configured." },
          500
        );
      } catch (err) {
        return jsonResponse(
          { error: err.message || "Server generation error" },
          500
        );
      }
    }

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
