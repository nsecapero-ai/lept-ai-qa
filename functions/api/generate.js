export async function onRequestPost(context) {
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };

  try {
    const body = await context.request.json();
    const {
      mode = "topic",
      track = "General Education",
      area = "English",
      topic = "",
      count = 10,
      notesText = "",
    } = body || {};

    const geminiKey = context.env.GEMINI_API_KEY;
    const tavilyKey = context.env.SEARCH_API_KEY;

    if (!geminiKey) {
      return new Response(
        JSON.stringify({ error: "Missing GEMINI_API_KEY in Cloudflare environment variables." }),
        { status: 500, headers: corsHeaders }
      );
    }

    const safeCount = Math.min(Math.max(Number(count) || 10, 1), 50);
    let sources = [];
    let searchContext = "";

    if (mode === "search") {
      if (!tavilyKey) {
        return new Response(
          JSON.stringify({ error: "Missing SEARCH_API_KEY (Tavily) in Cloudflare environment variables." }),
          { status: 500, headers: corsHeaders }
        );
      }

      const query = `LEPT reviewer practice questions ${track} ${area} ${topic}`.trim();
      const tavilyRes = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: tavilyKey,
          query,
          max_results: 5,
          include_answer: false,
        }),
      });

      if (tavilyRes.ok) {
        const tavilyData = await tavilyRes.json();
        sources = (tavilyData.results || []).map((r) => ({
          title: r.title || "Source",
          url: r.url || "",
        }));
        searchContext = (tavilyData.results || [])
          .map((r, idx) => `Source ${idx + 1} (${r.title}): ${r.content || ""}`)
          .join("\n\n");
      }
    }

    const prompt = `
You are an expert Licensure Examination for Teachers (LEPT) item writer in the Philippines.
Strictly stay within the selected Track: "${track}" and Area: "${area}".
Do NOT include Mathematics questions unless "${area}" is strictly Mathematics.
Generate ${safeCount} high-difficulty, situational LEPT-style multiple-choice questions (A, B, C, D).

Mode: ${mode}
Topic / Focus: ${topic || "Core competencies and situational applications"}
${mode === "notes" && notesText ? `User Notes / Reviewer Material:\n${notesText.slice(0, 12000)}\n` : ""}
${mode === "search" && searchContext ? `Search Reference Material:\n${searchContext.slice(0, 12000)}\n` : ""}

Return ONLY valid JSON matching this exact structure:
{
  "questions": [
    {
      "question": "Situational question stem...",
      "options": {
        "A": "Option A",
        "B": "Option B",
        "C": "Option C",
        "D": "Option D"
      },
      "answer": "A",
      "rationale": "Clear explanation of why the answer is correct and why key distractors are wrong."
    }
  ]
}
`.trim();

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiKey
    )}`;

    const geminiRes = await fetch(geminiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.7,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return new Response(
        JSON.stringify({ error: `Gemini API error: ${errText}` }),
        { status: 502, headers: corsHeaders }
      );
    }

    const geminiData = await geminiRes.json();
    const rawText =
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const cleaned = rawText.replace(/```json|```/g, "").trim();
      parsed = JSON.parse(cleaned);
    }

    return new Response(
      JSON.stringify({
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        sources,
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Unexpected server error." }),
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
