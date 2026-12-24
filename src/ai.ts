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


export async function createResearchRecap(
  env: Env,
  query: string,
  items: Array<{ title: string; summary: string; source: string }>
): Promise<string> {
  const fallback = items.map((item, index) =>
    `${index + 1}. ${item.title}\n${item.summary || "Dettagli non sufficienti nella scheda RSS."}`
  ).join("\n\n");
  if (!env.GEMINI_API_KEY || !items.length) return fallback.slice(0, 3400);

  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const prompt = [
    "Sei il caporedattore di World Intelligence. Scrivi in italiano un unico recap giornalistico leggibile per Telegram.",
    "Integra tutte le notizie fornite in un testo coerente, non una lista di schede separate.",
    "Raggruppa i temi collegati, spiega cosa è successo, perché conta e quali sviluppi o conseguenze emergono.",
    "Distingui fatti confermati, dichiarazioni e aspetti ancora incerti. Non aggiungere informazioni esterne e non inventare nessi causali.",
    "Evita ripetizioni, punteggi di rilevanza, formule generiche e introduzioni prolisse.",
    "Usa brevi sezioni con titoletti in testo semplice. Massimo 3000 caratteri. Non includere URL o un elenco di fonti: saranno disponibili con il comando /fonti.",
    "Argomento richiesto: " + query,
    "Materiale raccolto:\n" + JSON.stringify(items)
  ].join("\n\n");

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.25, maxOutputTokens: 1100 }
        }),
        signal: AbortSignal.timeout(25000)
      }
    );
    if (!response.ok) return fallback.slice(0, 3400);
    const data = await response.json() as any;
    const recap = data.candidates?.[0]?.content?.parts?.map((part: any) => part.text ?? "").join("").trim();
    return recap ? recap.slice(0, 3400) : fallback.slice(0, 3400);
  } catch {
    return fallback.slice(0, 3400);
  }
}
