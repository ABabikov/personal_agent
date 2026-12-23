const API = "https://api.telegram.org";

export function fareTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_FARE_BOT_TOKEN?.trim() && process.env.TELEGRAM_FARE_CHAT_ID?.trim());
}

export async function sendFareTelegram(text: string): Promise<void> {
  const token = process.env.TELEGRAM_FARE_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_FARE_CHAT_ID?.trim();
  if (!token || !chatId) {
    throw new Error("Нужны TELEGRAM_FARE_BOT_TOKEN и TELEGRAM_FARE_CHAT_ID.");
  }
  const res = await fetch(`${API}/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: text.slice(0, 3500),
      disable_web_page_preview: true,
    }),
  });
  const data = (await res.json()) as { ok: boolean; description?: string };
  if (!data.ok) throw new Error(data.description ?? "Telegram sendMessage failed");
}
