import type { RssItem } from "./types";

const FEEDS: Array<{ category: string; query: string }> = [
  { category: "AI e tecnologia", query: "intelligenza artificiale OR tecnologia" },
  { category: "Geopolitica e conflitti", query: "geopolitica OR conflitto OR diplomazia" },
  { category: "Scienza e medicina", query: "scienza OR medicina OR ricerca scientifica" },
  { category: "Economia e finanza", query: "economia OR mercati OR finanza" },
  { category: "Ambiente e spazio", query: "ambiente OR clima OR spazio" },
  { category: "Società e mondo", query: "notizie mondo OR società internazionale" }
];

function stripHtml(input: string): string {
  return input.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function tag(xml: string, name: string): string {
  const re = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + name + ">", "i");
  const m = xml.match(re);
  return m ? stripHtml(m[1].replace(/<!\[CDATA\[|\]\]>/g, "")) : "";
}

function parseRss(xml: string, source: string, category: string): RssItem[] {
  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  const results: RssItem[] = [];
  for (const raw of items.slice(0, 15)) {
    const title = tag(raw, "title");
    const link = raw.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i)?.[1]?.trim() ?? "";
    const pub = tag(raw, "pubDate");
    const description = tag(raw, "description").slice(0, 1400);
    if (!title || !/^https?:\/\//i.test(link)) continue;
    results.push({
      title, link, source,
      publishedAt: pub && !Number.isNaN(Date.parse(pub)) ? new Date(pub).toISOString() : null,
      description, category
    });
  }
  return results;
}

async function fetchFeed(url: string): Promise<Response> {
  return fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; WorldIntelligence/0.1; +https://github.com/granchi0/World-Intelligence)",
      "Accept": "application/rss+xml, application/xml, text/xml, */*"
    },
    signal: AbortSignal.timeout(12000)
  });
}

export async function collectRss(): Promise<RssItem[]> {
  const results: RssItem[] = [];
  for (const feed of FEEDS) {
    const q = encodeURIComponent(feed.query);
    const candidates = [
      { url: "https://news.google.com/rss/search?q=" + q + "&hl=it&gl=IT&ceid=IT:it", source: "Google News RSS" },
      { url: "https://www.bing.com/news/search?q=" + q + "&format=rss&setlang=it-IT", source: "Bing News RSS" }
    ];
    for (const candidate of candidates) {
      try {
        const response = await fetchFeed(candidate.url);
        if (!response.ok) continue;
        const parsed = parseRss(await response.text(), candidate.source, feed.category);
        if (parsed.length) {
          results.push(...parsed);
          break;
        }
      } catch {
        // Prova la fonte alternativa per questa categoria.
      }
    }
  }
  return results;
}

export async function collectRssSearch(query: string): Promise<RssItem[]> {
  const q = encodeURIComponent(query);
  const candidates = [
    {
      url: "https://news.google.com/rss/search?q=" + q + "&hl=it&gl=IT&ceid=IT:it",
      source: "Google News RSS"
    },
    {
      url: "https://www.bing.com/news/search?q=" + q + "&format=rss&setlang=it-IT",
      source: "Bing News RSS"
    }
  ];
  const errors: string[] = [];
  const combined: RssItem[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    try {
      const response = await fetchFeed(candidate.url);
      if (!response.ok) {
        errors.push(candidate.source + ": HTTP " + response.status);
        continue;
      }
      const parsed = parseRss(await response.text(), candidate.source, "Ricerca: " + query.slice(0, 80));
      for (const item of parsed) {
        if (!seen.has(item.link)) {
          seen.add(item.link);
          combined.push(item);
        }
      }
      if (combined.length >= 12) break;
    } catch (error) {
      errors.push(candidate.source + ": " + (error instanceof Error ? error.message : String(error)));
    }
  }

  if (!combined.length && errors.length) {
    throw new Error("Nessuna fonte RSS disponibile (" + errors.join("; ") + ")");
  }
  return combined.slice(0, 12);
}
