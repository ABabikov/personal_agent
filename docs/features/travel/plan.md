# Поездки — план

## Сделано

- Миграция `022_travel.sql`.
- Экран и тулы агента на общем слое.
- Поиск: ссылка всегда, живые цены когда заданы ключи.

## Слежение за ценами

- [ ] Миграция `023_fare_watch.sql`: `fare_watches`, `fare_snapshots`.
- [ ] Слой `lib/features/travel/fareWatch.ts`: горизонт полгода, снимок month-matrix, карточка.
- [ ] Блок на `/travel`: направление без дат, календарь, мин/макс, график истории.
- [ ] GitHub Actions раз в сутки, без модели.
- [ ] Тулы `list_fare_watches`, `save_fare_watch`, `delete_fare_watch`.

## Дальше, когда будут ключи

- Подставить `AVIASALES_API_KEY`, `AMADEUS_API_KEY` / `AMADEUS_API_SECRET`, `TOURVISOR_LOGIN` / `TOURVISOR_PASSWORD`.
- Применить `022` и `023` в Supabase, если таблиц ещё нет.
- Добавить секреты съёма в GitHub Actions.
