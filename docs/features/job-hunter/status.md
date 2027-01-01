# Job Hunter — Status

## Current Phase: Phase 1 MVP
## Status: Код есть, миграцию `027` надо применить

## Progress
| Task | Status | Date |
|------|--------|------|
| PRD в `docs/features/job-hunter/` | Done | 2026-12-25 |
| Миграция `027_job_hunter.sql` | Написана, в облако ещё не применена | 2026-12-25 |
| Съём: оригинальные сайты, затем агрегаторы; дедуп; рейтинг | Done | 2026-12-25 |
| Rigzone: срезы категорий, свежие страницы, отбор профиля | Done | 2027-01-01 |
| Ключевые слова: business analyst, systems analyst, AI | Done | 2027-01-01 |
| Экран `/job-hunter`, карточка, PDF, статусы, скрытие | Done | 2026-12-25 |
| Тулы чата | Done | 2026-12-25 |
| Суточный съём и тесты `npm run test:job-hunter` | Done | 2026-12-25 |

## Blockers
- Пока миграция не применена в Supabase, страница покажет, что таблиц нет.
- Workday части работодателей может ответить 429/422: съём идёт дальше, роль может прийти с агрегатора.

## Notes
- Журнал фичи ведётся в этом файле.
- Проверки: `npm run test:job-hunter`, `npx tsc --noEmit`, `npm run lint`.
- Работа идёт в ветке `cursor/job-hunter-prd-bd36`.
