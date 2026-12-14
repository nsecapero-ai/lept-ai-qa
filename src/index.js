/**
 * LEPT Hub — Unified Cloudflare Worker
 * 1. Routes POST /api/generate to Gemini with strict JSON schema
 * 2. Caches standard Drill requests at the Cloudflare Edge (1 hr TTL)
 * 3. Serves static assets from ./public via env.ASSETS
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // API Route: /api/generate
    if (url.pathname === "/api/generate") {
      if (request.method !== "POST") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }
      return handleGenerate(request, env, ctx);
    }

    // Serve static files from ./public (index.html, styles.css, interactions.js)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("LEPT Hub Worker Active", { status: 200 });
  }
};

async function handleGenerate(request, env, ctx) {
  try {
    const body = await request.json();
    const {
      mode = "drill",
      track = "BEEd",
      area = "ProfEd",
      topic = "",
      count = 10,
      notesText = ""
    } = body;

    const safeCount = Math.min(Math.max(parseInt(count, 10) || 10, 1), 30);
    const isCacheable = mode !== "notes" && !notesText;

    // 1. Check Cloudflare Edge Cache for standard topic drills
    const cache = caches.default;
    const cacheKey = new Request(
      `https://lept-hub.internal/cache/v1?mode=${mode}&track=${encodeURIComponent(track)}&area=${encodeURIComponent(area)}&topic=${encodeURIComponent(topic.toLowerCase())}&count=${safeCount}`
    );

    if (isCacheable) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set("X-Cache", "HIT");
        return new Response(cached.body, { status: 200, headers: hitHeaders });
      }
    }

    // 2. Build PRC TOS Prompt
    const systemPrompt = `You are a Philippine PRC Licensure Examination for Professional Teachers (LEPT) board exam item writer.
Generate ${safeCount} high-quality, situational multiple-choice items aligned with the latest PRC Table of Specifications (TOS) for the ${track} track (${area}).
Rules:
- Each item must have 4 plausible options (A-D style text without letter prefixes) and exactly 1 best answer.
- Include the specific PRC TOS competency name and a concise, board-review-grade rationale explaining why the correct answer is right and why distractors fail.
- Reference Philippine laws (e.g., RA 7836, RA 10533, RA 4670, DepEd Order No. 8 s. 2015) where applicable.`;

    const userPrompt = notesText
      ? `Generate ${safeCount} LEPT situational questions strictly based on these study notes:\n\n${notesText.slice(0, 6000)}`
      : `Track: ${track} | Area: ${area} | Topic/Competency Focus: ${topic || "Core PRC TOS Competencies"} | Items: ${safeCount}`;

    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: "Missing GEMINI_API_KEY secret in Cloudflare Worker." }, 500);
    }

    // 3. Call Gemini API with Structured Output Schema
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.65,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                questions: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      track: { type: "STRING" },
                      area: { type: "STRING" },
                      competency: { type: "STRING" },
                      question: { type: "STRING" },
                      options: {
                        type: "ARRAY",
                        items: { type: "STRING" }
                      },
                      answerIndex: { type: "INTEGER" },
                      rationale: { type: "STRING" }
                    },
                    required: ["competency", "question", "options", "answerIndex", "rationale"]
                  }
                }
              },
              required: ["questions"]
            }
          }
        })
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return jsonResponse({ error: "Gemini upstream error", details: errText }, 502);
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(rawText);

    const response = jsonResponse(
      { questions: parsed.questions || [], cached: false },
      200,
      {
        "Cache-Control": isCacheable ? "public, max-age=3600" : "no-store",
        "X-Cache": "MISS"
      }
    );

    // Store in Cloudflare Edge Cache asynchronously
    if (isCacheable && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
    }

    return response;
  } catch (err) {
    return jsonResponse({ error: err.message || "Internal Worker Error" }, 500);
  }
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}
