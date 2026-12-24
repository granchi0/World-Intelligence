import type { Env } from "./types";
import { escapeHtml } from "./util";

export async function sendMessage(env: Env, chatId: string | number, html: string, replyMarkup?: unknown): Promise<void> {
  const body: Record<string, unknown> = {
    chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true
  };
  if (replyMarkup) body.reply_markup = replyMarkup;
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`Telegram sendMessage failed: ${response.status}`);
}
export async function answerCallback(env: Env, callbackId: string, text: string): Promise<void> {
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackId, text })
  });
}
export function articleMessage(article: { id: number; title: string; summary: string; source: string; url: string; category: string; importance: number }): string {
  const summary = article.summary || "Sintesi automatica non disponibile: consultare la fonte originale.";
  return `<b>${escapeHtml(article.title)}</b>\n` +
    `<i>${escapeHtml(article.category)} · rilevanza ${Math.round(article.importance)}/100</i>\n\n` +
    `${escapeHtml(summary)}\n\n` +
    `Fonte: ${escapeHtml(article.source)} · <a href="${escapeHtml(article.url)}">Leggi la notizia</a>`;
}
