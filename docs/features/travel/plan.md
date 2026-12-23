# Поездки — план

## Сделано

- Миграция `022_travel.sql`.
- Экран и тулы агента на общем слое.
- Поиск: ссылка всегда, живые цены когда заданы ключи. С экрана `/travel` форма поиска снята.

## Слежение за ценами

- [ ] Миграция `023_fare_watch.sql`: `fare_watches`, `fare_snapshots`.
- [ ] Слой `lib/features/travel/fareWatch.ts`: горизонт год, снимок month-matrix, карточка.
- [ ] Блок на `/travel`: направление без дат, календарь, мин/макс, график истории.
- [ ] GitHub Actions раз в сутки, без модели.
- [ ] Тулы `list_fare_watches`, `save_fare_watch`, `delete_fare_watch`.
- [x] Миграция `024_fare_watch_roundtrip.sql`: в снимке отдельно одна сторона и туда-обратно на 1–4 недели (±2 дня).
- [x] Миграция `025_fare_watch_open_return.sql`: горизонт год, календарь обратно и склейка пар с проверкой цельного билета.
- [x] Экран слежения: минимумы, лента месяцев, склейка и общая история.
- [x] Миграция `026_fare_watch_alerts.sql` применена. Алерты в Telegram после съёма готовы в коде; нужны `TELEGRAM_FARE_BOT_TOKEN` и `TELEGRAM_FARE_CHAT_ID`.

## Дальше, когда будут ключи

- Подставить `AVIASALES_API_KEY`, `AMADEUS_API_KEY` / `AMADEUS_API_SECRET`, `TOURVISOR_LOGIN` / `TOURVISOR_PASSWORD`.
- Применить `022`, `023`, `024` и `025` в Supabase, если таблиц или колонок ещё нет.
- Добавить секреты съёма в GitHub Actions.
