# Agent Core — статус

## Current Phase: Phase 1 (MVP) — готов; запланирован рефакторинг «настоящий тренер»
## Status: Done (MVP). Аудит качества чата: [audit.md](./audit.md). План работ: [refactor-plan.md](./refactor-plan.md).

## Progress

25.12.2026 — `/api/chat`: Cursor SDK с персональным ключом, ручное переключение
на OpenRouter через `CHAT_PROVIDER`. Проверен вызов тестового инструмента на
`composer-2.5`. Настройка и ограничения — [logic.md](./logic.md).

25.12.2026 — чат еды: поиск по словам, блюда в `search_food_products`, прошлые
приёмы и блюда в снимке сессии.

| Task                                                                     | Status      | Date       |
|--------------------------------------------------------------------------|-------------|------------|
| Миграция `003_chat_memory.sql`: chat_messages + user_context + pgvector | Done        | 2026-05-11 |
| Типы Supabase для новых таблиц                                           | Done        | 2026-05-11 |
| LLM-клиент OpenRouter с фоллбеками (claude-sonnet-4 → gpt-4o-mini → gemini-2.0-flash-001 → deepseek-chat) | Done | 2026-05-11 |
| Embeddings (text-embedding-3-large 1536, фоллбек на 3-small)             | Done        | 2026-05-11 |
| Тулы: профиль (get_profile / save_profile / compute_bmr_tdee)             | Done        | 2026-05-11 |
| Тулы: чтение тренировок (last gym/swim, recent, in-range, details, week) | Done        | 2026-05-11 |
| Тулы: аналитика (period_stats, list_exercises, exercise_dynamics, tonnage_by_weekday) | Done | 2026-05-11 |
| Тулы: запись (save_gym_workout, save_swim_workout, estimate_gym_calories, suggest_next_gym_sets) | Done | 2026-05-11 |
| Тулы: редактирование (update_workout, update_gym_exercises, update_swim_series) | Done        | 2026-05-11 |
| Тулы: безопасное удаление (delete_workout soft + restore_workout + list_deleted_workouts) + миграция 004 | Done | 2026-05-11 |
| Тулы: память (remember_fact, list_facts, forget_fact)                    | Done        | 2026-05-11 |
| Тулы: питание (get_meal_plan_state, set_meal_plan_state) + `mealPlan` в POST /api/chat, применение на клиенте | Done | 2026-05-14 |
| Loop: ReAct-цикл с сохранением каждого сообщения в БД                    | Done        | 2026-05-11 |
| Recall: семантический поиск по чатам и фактам (косинус-фоллбек)          | Done        | 2026-05-11 |
| System prompt с инъекцией фактов и обрывков прошлых разговоров           | Done        | 2026-05-11 |
| `POST /api/chat` handler                                                 | Done        | 2026-05-11 |
| UI `/chat`: пузыри, новая сессия, trace тулов                            | Done        | 2026-05-11 |
| Доки (description / plan / status / logic)                                | Done        | 2026-05-11 |
| Рефакторинг «тренер» Фаза 0: лимит токенов 4096, temperature в конфиг, бейдж модели в UI, `diagnose:llm` | Done | 2026-06-04 |
| Стриминг (SSE)                                                            | Not Started | -          |
| PG-функция `match_chat_messages` (RPC через pgvector index)              | Not Started | -          |
| Авто-извлечение фактов из переписки                                       | Not Started | -          |
| История чатов в UI (переключение между conversation_id)                  | Done        | `ChatConversationPicker` |
| Диктовка в чат: микрофон → qwen3-asr-flash → текст в поле, запись после «да» | Done   | 2026-10-12 |

## Известные ограничения

- Сейчас `userId` приходит с клиента (env `NEXT_PUBLIC_WORKOUT_USER_ID` или localStorage). Боевой вариант с auth — Phase 2.
- Семантический поиск — клиентский косинус на сервере по последним 300 сообщениям. На переписке в десятки тысяч сообщений нужен PG-RPC, см. plan.md.
- Тул `save_*` пишет через анонимные политики Supabase. В продакшене перейти на service-role-key + строгий RLS.
