# Поездки — как устроено

Экран `/travel` и чат зовут один слой.

- Планы и брони: `src/lib/db/travel.ts` → таблицы `trip_plans` и `travel_bookings`.
- Поиск: `src/lib/features/travel/search.ts`. Экран ходит в `POST /api/travel/search`, чат — в тулы `search_flights`, `search_hotels`, `search_tours`.
- Без ключа билеты и отели не выдумывают цену: возвращается ссылка на Aviasales или Booking.com.
- Карта цен на `/travel` — виджет Aviasales `tpwgt.com` (`promo_id=4054`), тот же, что в surf_travel. Город вылета берётся из поля «Откуда», иначе Новосибирск (OVB). Маркер партнёра: `NEXT_PUBLIC_TRAVELPAYOUTS_MARKER` и `NEXT_PUBLIC_TRAVELPAYOUTS_TRS`, иначе маркеры старого проекта. Виджет грузится только в браузере и без сети не открывается. Чат карту не вызывает: цены в чате по-прежнему через `search_flights`.
- С ключом Aviasales отдаёт кэш цен, Amadeus — предложения отелей, Турвизор — пакетные туры. Поиск не создаёт заказ.
- Расписание поездки лежит в `trip_plans.plan_data.events`: дата, время, длительность в минутах, место, тип `flight | hotel | activity | transport`. Экран `/travel` показывает месяц с отметками и список выбранного дня. Чат пишет те же пункты через `add_trip_event`, `update_trip_event`, `delete_trip_event`. Заметка плана (`notes`) при правке не затирает события.
- Запись плана и брони в чате только после «да». `status=booked` значит «человек сказал, что купил». `cancelled` снимает запись у нас и не отменяет бронь у перевозчика.
- Слежение: `fare_watches` и `fare_snapshots`. Горизонт — ближайшие полгода от сегодняшнего дня по Новосибирску. Снимок берёт `v2/prices/month-matrix` помесячно, пишет самый дешёвый любой рейс и самый дешёвый прямой на каждую дату вылета. Экран и чат читают `/api/travel/fare-watch` и тулы `list_fare_watches` / `save_fare_watch` / `delete_fare_watch`. Суточный съём — `npm run fare-watch:snapshot` и workflow `fare-watch.yml`, без модели. Без ключа Aviasales ряд не строится.
