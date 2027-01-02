import { requireAdmin } from "../../functions-lib/auth.js";
import {
  jsonResponse,
  methodNotAllowed,
  readJsonBody,
} from "../../functions-lib/http.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return methodNotAllowed(["POST"]);
  }

  const auth = requireAdmin(request, env);
  if (auth.response) return auth.response;

  try {
    const body = await readJsonBody(request);
    const lyrics = Array.isArray(body?.lyrics) ? body.lyrics : [];
    const durationSec = Number(body?.durationSec) || 180;

    let syncData = [];
    const apiKey = env?.GEMINI_API_KEY || env?.GOOGLE_API_KEY;

    if (apiKey && lyrics.length > 0) {
      try {
        const prompt = `Given a song of duration ${durationSec} seconds with the following lyrics lines:
${JSON.stringify(lyrics)}
Generate a JSON array of objects with "time" (in seconds, float) and "text" (lyric line) representing the precise timestamp when each line is sung. Return ONLY valid JSON array.`;

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
            }),
          }
        );
        const data = await geminiRes.json();
        const textOutput =
          data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const jsonMatch = textOutput.match(/\[\s*\{[\s\S]*\}\s*\]/);
        if (jsonMatch) {
          syncData = JSON.parse(jsonMatch[0]);
        }
      } catch (err) {
        console.error("Gemini API sync error:", err);
      }
    }

    if (syncData.length === 0 && lyrics.length > 0) {
      const interval = durationSec / (lyrics.length + 1);
      syncData = lyrics.map((text, idx) => ({
        time: Number(((idx + 1) * interval).toFixed(2)),
        text,
      }));
    }

    return jsonResponse(200, { syncData });
  } catch (err) {
    return jsonResponse(err?.statusCode || 500, {
      error: err?.message || "AI sync failed",
    });
  }
}
