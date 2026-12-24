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
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
  const m = xml.match(re);
  return m ? stripHtml(m[1].replace(/<!\[CDATA\[|\]\]>/g, "")) : "";
}
export async function collectRss(): Promise<RssItem[]> {
  const results: RssItem[] = [];
  for (const feed of FEEDS) {
    const url = "https://news.google.com/rss/search?q=" +
      encodeURIComponent(feed.query) + "&hl=it&gl=IT&ceid=IT:it";
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "WorldIntelligence/0.1 (+https://github.com/granchi0/World-Intelligence)" },
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) continue;
      const xml = await response.text();
      const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
      for (const raw of items.slice(0, 15)) {
        const title = tag(raw, "title");
        const link = raw.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() ?? "";
        const pub = tag(raw, "pubDate");
        const description = tag(raw, "description").slice(0, 1400);
        if (!title || !/^https?:\/\//i.test(link)) continue;
        results.push({
          title, link, source: "Google News RSS",
          publishedAt: pub ? new Date(pub).toISOString() : null,
          description, category: feed.category
        });
      }
    } catch { /* A failing feed must not stop other categories. */ }
  }
  return results;
}


export async function collectRssSearch(query: string): Promise<RssItem[]> {
  const url = "https://news.google.com/rss/search?q=" +
    encodeURIComponent(query) + "&hl=it&gl=IT&ceid=IT:it";
  const response = await fetch(url, {
    headers: { "User-Agent": "WorldIntelligence/0.1 (+https://github.com/granchi0/World-Intelligence)" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("RSS search failed: " + response.status);
  const xml = await response.text();
  const items = xml.match(/<item>[\\s\\S]*?<\\/item>/gi) ?? [];
  const results: RssItem[] = [];
  for (const raw of items.slice(0, 12)) {
    const title = tag(raw, "title");
    const link = raw.match(/<link>([\\s\\S]*?)<\\/link>/i)?.[1]?.trim() ?? "";
    const pub = tag(raw, "pubDate");
    const description = tag(raw, "description").slice(0, 1400);
    if (!title || !/^https?:\\/\\//i.test(link)) continue;
    results.push({
      title, link, source: "Google News RSS",
      publishedAt: pub ? new Date(pub).toISOString() : null,
      description, category: "Ricerca: " + query.slice(0, 80)
    });
  }
  return results;
}
