import type { Env, TelegramUpdate, RssItem } from "./types";
import { collectRss, collectRssSearch } from "./sources";
import { createResearchRecap, summarizeBatch } from "./ai";
import { answerCallback, articleMessage, researchRecapMessage, sendMessage, sourcesMessage } from "./telegram";
import { briefingSlot, localRomeParts } from "./util";

async function ingest(env: Env): Promise<number> {
  const items = await collectRss();
  const fresh: RssItem[] = [];
  for (const item of items) {
    const exists = await env.DB.prepare("SELECT id FROM articles WHERE url = ?").bind(item.link).first();
    if (!exists) fresh.push(item);
  }
  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 12) {
    const batch = fresh.slice(i, i + 12);
    const ai = await summarizeBatch(env, batch);
    for (const item of batch) {
      const enriched = ai.get(item.link);
      await env.DB.prepare(
        "INSERT OR IGNORE INTO articles (url,title,source,category,published_at,discovered_at,summary,importance,event_key) VALUES (?,?,?,?,?,?,?,?,?)"
      ).bind(item.link, item.title, item.source, item.category, item.publishedAt,
        new Date().toISOString(), enriched?.summary ?? "", enriched?.importance ?? 0,
        enriched?.eventKey ?? null).run();
      inserted++;
    }
  }
  return inserted;
}

async function deliverBriefing(env: Env, date: string, slot: string): Promise<void> {
  const startedAt = new Date().toISOString();
  const claimed = await env.DB.prepare(
    "INSERT OR IGNORE INTO briefing_runs (local_date,slot,started_at,status) VALUES (?,?,?,'running')"
  ).bind(date, slot, startedAt).run();

  if (!claimed.meta.changes) {
    const existing = await env.DB.prepare(
      "SELECT status,started_at FROM briefing_runs WHERE local_date=? AND slot=?"
    ).bind(date, slot).first<{ status: string; started_at: string }>();
    if (!existing || existing.status === "completed" || existing.status === "skipped") return;
    const isRecentRun = existing.status === "running" &&
      (Date.now() - new Date(existing.started_at).getTime()) < 10 * 60 * 1000;
    if (isRecentRun) return;
    await env.DB.prepare(
      "UPDATE briefing_runs SET started_at=?,completed_at=NULL,status='running' WHERE local_date=? AND slot=?"
    ).bind(startedAt, date, slot).run();
  }

  try {
    const chatRows = await env.DB.prepare("SELECT chat_id FROM telegram_chats").all<{ chat_id: string }>();
    const recipients = new Set((chatRows.results ?? []).map(row => String(row.chat_id)));
    if (env.TELEGRAM_CHAT_ID) recipients.add(String(env.TELEGRAM_CHAT_ID));

    if (recipients.size === 0) {
      await env.DB.prepare(
        "UPDATE briefing_runs SET status='skipped',completed_at=? WHERE local_date=? AND slot=?"
      ).bind(new Date().toISOString(), date, slot).run();
      return;
    }

    const windowMinutes = slot === "0645" ? 705 : slot === "1400" ? 435 : 300;
    const rows = await env.DB.prepare(
      "SELECT id,title,summary,source,url,category,importance FROM articles WHERE sent_at IS NULL AND julianday(discovered_at) >= julianday('now', ?) ORDER BY importance DESC, discovered_at DESC LIMIT 12"
    ).bind(`-${windowMinutes} minutes`).all<any>();

    for (const chatId of recipients) {
      if (!rows.results.length) {
        await sendMessage(env, chatId, "<b>World Intelligence</b>\\nNessuna nuova notizia raccolta in questa finestra.");
        continue;
      }
      await sendMessage(env, chatId,
        `<b>WORLD INTELLIGENCE · ${slot.slice(0, 2)}:${slot.slice(2)}</b>\\n${rows.results.length} notizie selezionate.`);
      for (const row of rows.results) {
        await sendMessage(env, chatId, articleMessage(row));
      }
    }

    // Mark articles as sent only after every registered chat has received the briefing.
    for (const row of rows.results) {
      await env.DB.prepare("UPDATE articles SET sent_at=? WHERE id=?")
        .bind(new Date().toISOString(), row.id).run();
    }
    await env.DB.prepare(
      "UPDATE briefing_runs SET status='completed',completed_at=? WHERE local_date=? AND slot=?"
    ).bind(new Date().toISOString(), date, slot).run();
  } catch (error) {
    await env.DB.prepare(
      "UPDATE briefing_runs SET status='failed',completed_at=? WHERE local_date=? AND slot=?"
    ).bind(new Date().toISOString(), date, slot).run();
    throw error;
  }
}

async function handleTelegram(env: Env, update: TelegramUpdate): Promise<void> {
  if (update.callback_query) {
    const data = update.callback_query.data ?? "";
    const match = data.match(/^vote:([+-]?1):(\d+)$/);
    if (match && update.callback_query.message) {
      const chatId = String(update.callback_query.message.chat.id);
      await env.DB.prepare("INSERT INTO feedback (article_id,chat_id,vote) VALUES (?,?,?)")
        .bind(Number(match[2]), chatId, Number(match[1])).run();
      await answerCallback(env, update.callback_query.id, "Feedback ricevuto");
    } else await answerCallback(env, update.callback_query.id, "Azione non riconosciuta");
    return;
  }
  const message = update.message;
  if (!message?.text) return;
  const chatId = String(message.chat.id);
  await env.DB.prepare(
    "INSERT INTO telegram_chats(chat_id,last_seen_at) VALUES(?,?) ON CONFLICT(chat_id) DO UPDATE SET last_seen_at=excluded.last_seen_at"
  ).bind(chatId, new Date().toISOString()).run();
  const text = message.text.trim();
  if (/^\/(start|help)(\s|$)/i.test(text)) {
    await sendMessage(env, chatId,
      "<b>World Intelligence</b>\nLa tua agenzia stampa personale.\n\n" +
      "/briefing — ultime notizie raccolte\n/cerca argomento — ricerca e recap ragionato\n/fonti — link agli articoli dell’ultima ricerca.");
  } else if (/^\/briefing(\s|$)/i.test(text)) {
    let rows = await env.DB.prepare(
      "SELECT id,title,summary,source,url,category,importance FROM articles ORDER BY discovered_at DESC LIMIT 8"
    ).all<any>();
    if (!rows.results.length) {
      await sendMessage(env, chatId, "Non ci sono ancora notizie nel database. Avvio ora una raccolta delle fonti RSS: attendi qualche secondo.");
      try {
        await ingest(env);
        rows = await env.DB.prepare(
          "SELECT id,title,summary,source,url,category,importance FROM articles ORDER BY discovered_at DESC LIMIT 8"
        ).all<any>();
      } catch {
        await sendMessage(env, chatId, "La raccolta non è riuscita. Potrebbe esserci un problema temporaneo con le fonti o con Gemini. Riprova più tardi.");
        return;
      }
    }
    if (!rows.results.length) {
      await sendMessage(env, chatId, "Le fonti RSS non hanno restituito articoli. Riproverò al prossimo ciclo automatico.");
    } else {
      await sendMessage(env, chatId, `<b>WORLD INTELLIGENCE</b>\\nHo trovato ${rows.results.length} notizie:`);
      for (const row of rows.results) await sendMessage(env, chatId, articleMessage(row));
    }
  } else if (/^\/fonti(?:@\w+)?(?:\s|$)/i.test(text)) {
    const pattern = `Ricerca: % · chat ${chatId}`;
    const latest = await env.DB.prepare(
      "SELECT category FROM articles WHERE category LIKE ? ORDER BY discovered_at DESC LIMIT 1"
    ).bind(pattern).first<{ category: string }>();
    if (!latest) {
      await sendMessage(env, chatId, "Non ho ancora fonti salvate per una tua ricerca. Prima usa /cerca seguito da un argomento.");
      return;
    }
    const rows = await env.DB.prepare(
      "SELECT title,source,url FROM articles WHERE category=? ORDER BY discovered_at DESC LIMIT 12"
    ).bind(latest.category).all<{ title: string; source: string; url: string }>();
    await sendMessage(env, chatId, rows.results.length ? sourcesMessage(rows.results) : "Non trovo più i collegamenti di quella ricerca.");
  } else if (/^\/cerca(?:@\w+)?(?:\s|$)/i.test(text)) {
    const query = text.replace(/^\/cerca(?:@\w+)?/i, "").trim();
    if (!query) {
      await sendMessage(env, chatId, "Scrivi un argomento dopo il comando. Esempio: /cerca intelligenza artificiale");
      return;
    }
    if (query.length > 180) {
      await sendMessage(env, chatId, "La ricerca è troppo lunga. Riassumi l'argomento in massimo 180 caratteri.");
      return;
    }
    await sendMessage(env, chatId, "<b>World Intelligence</b>\nSto analizzando le notizie su: " + query);
    try {
      const found = await collectRssSearch(query);
      if (!found.length) {
        await sendMessage(env, chatId, "Non ho trovato risultati nelle fonti RSS per questo argomento. Prova con parole chiave diverse.");
        return;
      }
      const enriched = await summarizeBatch(env, found);
      const output = found.map((item) => {
        const ai = enriched.get(item.link);
        return {
          title: item.title, summary: ai?.summary ?? item.description ?? "",
          source: item.source, url: item.link
        };
      });
      const searchedAt = new Date().toISOString();
      const searchCategory = `Ricerca: ${query} · chat ${chatId}`;
      for (const row of output) {
        await env.DB.prepare(
          "INSERT INTO articles (url,title,source,category,published_at,discovered_at,summary,importance) VALUES (?,?,?,?,?,?,?,0) ON CONFLICT(url) DO UPDATE SET title=excluded.title,source=excluded.source,category=excluded.category,discovered_at=excluded.discovered_at,summary=excluded.summary"
        ).bind(row.url, row.title, row.source, searchCategory, null, searchedAt, row.summary).run();
      }
      const recap = await createResearchRecap(env, query, output);
      await sendMessage(env, chatId, researchRecapMessage(query, recap));
    } catch {
    } catch (error) {
      console.error("World Intelligence /cerca failed:", error instanceof Error ? error.message : String(error));
      await sendMessage(env, chatId, "La ricerca si è interrotta durante il recupero o l’elaborazione dei risultati. Ho registrato l’errore tecnico per poterlo correggere; riprova tra poco.");
    }
    await sendMessage(env, chatId, "Comando non riconosciuto. Usa /help.");
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true, service: "world-intelligence" });
    if (url.pathname !== "/telegram" || request.method !== "POST") return new Response("Not found", { status: 404 });
    if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }
    const update = await request.json() as TelegramUpdate;
    await handleTelegram(env, update);
    return new Response("ok");
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      const now = localRomeParts();
      const slot = briefingSlot(now.hour, now.minute);
      await ingest(env);
      if (slot) await deliverBriefing(env, now.date, slot);
    })());
  }
};
