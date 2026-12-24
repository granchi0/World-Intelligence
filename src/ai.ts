import type { Env, RssItem } from "./types";

export async function summarizeBatch(env: Env, items: RssItem[]): Promise<Map<string, { summary: string; importance: number; eventKey: string }>> {
  const output = new Map<string, { summary: string; importance: number; eventKey: string }>();
  if (!items.length || !env.GEMINI_API_KEY) return output;
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const payload = {
    contents: [{
      role: "user",
      parts: [{ text:
        "Sei un desk editor italiano. Valuta questi articoli. Non inventare fatti. " +
        "Restituisci SOLO JSON valido: {items:[{url,summary,importance,event_key}]}. " +
        "summary in italiano, massimo 2 frasi, attribuisci le dichiarazioni. " +
        "importance da 0 a 100 basata su impatto, novità e rilevanza internazionale. " +
        "event_key breve e stabile per raggruppare articoli sullo stesso evento. " +
        "Se i dati sono insufficienti, dichiaralo nella sintesi.\n" +
        JSON.stringify(items.map(i => ({ url: i.link, title: i.title, description: i.description, category: i.category })))
      }]
    }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.2 }
  };
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) }
    );
    if (!response.ok) return output;
    const data = await response.json() as any;
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return output;
    const parsed = JSON.parse(text);
    for (const item of parsed.items ?? []) {
      if (typeof item.url === "string") output.set(item.url, {
        summary: String(item.summary ?? "").slice(0, 900),
        importance: Math.max(0, Math.min(100, Number(item.importance) || 0)),
        eventKey: String(item.event_key ?? "").slice(0, 120)
      });
    }
  } catch { /* Preserve RSS articles; synthesis is optional on transient failure. */ }
  return output;
}
