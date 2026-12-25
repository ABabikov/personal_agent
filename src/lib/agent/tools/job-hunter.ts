import type { AgentTool } from "@/lib/agent/tools/types";
import {
  JOB_STATUSES,
  loadJobApplication,
  loadJobMarket,
  saveJobSearchSettings,
  setJobHidden,
} from "@/lib/db/jobHunter";
import { buildJobResumeFile } from "@/lib/features/job-hunter/resume";
import { scanJobMarket } from "@/lib/features/job-hunter/scan";
import { updateApplicationStatus } from "@/lib/features/job-hunter/status";
import { generateTailoredMaterials } from "@/lib/features/job-hunter/tailor";
import type { JobApplicationStatus } from "@/types/database";

function compactMarket(feed: Awaited<ReturnType<typeof loadJobMarket>>, minScore: number, limit: number) {
  if ("error" in feed) return feed;
  const visible = feed.feed.jobs.filter((job) => !job.hidden);
  const ranked = visible
    .filter((job) => (job.matchScore ?? 0) >= minScore)
    .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0));
  return {
    refreshedAt: feed.feed.settings.refreshedAt,
    stale: feed.feed.stale,
    digest: feed.feed.settings.lastDigest,
    collected: visible.length,
    shown: Math.min(limit, ranked.length),
    jobs: ranked.slice(0, limit).map((job) => ({
      id: job.id,
      score: job.matchScore,
      title: job.title,
      company: job.company,
      location: job.location,
      source: job.source,
      status: job.status,
      why: job.matchWhy,
      url: job.url,
    })),
  };
}

export const getJobMarketTool: AgentTool = {
  name: "get_job_market",
  description:
    "Читает каталог рынка вакансий (/job-hunter): рейтинг, статусы, ссылки. Сам рынок не сканирует. Если каталог пустой или stale=true, вызови scan_job_market. Не выдумывай вакансии.",
  parameters: {
    type: "object",
    properties: {
      min_score: { type: "integer", minimum: 0, maximum: 100 },
      limit: { type: "integer", minimum: 1, maximum: 40 },
    },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const feed = await loadJobMarket(ctx.userId);
    if ("error" in feed) return { ok: false, error: feed.error };
    const minScore = typeof args.min_score === "number" ? Math.max(0, Math.min(100, Math.round(args.min_score))) : 0;
    const limit = typeof args.limit === "number" ? Math.max(1, Math.min(40, Math.round(args.limit))) : 20;
    return { ok: true, data: compactMarket(feed, minScore, limit) };
  },
};

export const scanJobMarketTool: AgentTool = {
  name: "scan_job_market",
  description:
    "Сканирует рынок: сначала оригинальные сайты работодателей, потом агрегаторы, затем ранжирует весь каталог. Пишет кэш. Вызывай на «что на рынке» или «обнови вакансии».",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  execute: async (_args, ctx) => {
    const scanned = await scanJobMarket(ctx.userId);
    if ("error" in scanned) return { ok: false, error: scanned.error };
    return {
      ok: true,
      data: {
        ...compactMarket({ feed: scanned.result.feed }, 0, 20),
        notes: scanned.result.notes,
        rankedByModel: scanned.result.rankedByModel,
        collectedNow: scanned.result.collected,
      },
    };
  },
};

export const getJobApplicationTool: AgentTool = {
  name: "get_job_application",
  description: "Карточка одной вакансии: описание, рейтинг, резюме, статус и заметки. Первый шаг обсуждения конкретной роли.",
  parameters: {
    type: "object",
    properties: { application_id: { type: "string" } },
    required: ["application_id"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.application_id === "string" ? args.application_id.trim() : "";
    if (!id) return { ok: false, error: "Нужен application_id." };
    const loaded = await loadJobApplication(ctx.userId, id);
    if ("error" in loaded) return { ok: false, error: loaded.error };
    return { ok: true, data: loaded.job };
  },
};

export const tailorAndPrepareApplicationTool: AgentTool = {
  name: "tailor_and_prepare_application",
  description:
    "Собирает резюме и cover letter под одну вакансию. Контакты в модель не передаются. Никуда не откликается. Покажи текст пользователю.",
  parameters: {
    type: "object",
    properties: { application_id: { type: "string" } },
    required: ["application_id"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.application_id === "string" ? args.application_id.trim() : "";
    if (!id) return { ok: false, error: "Нужен application_id." };
    const tailored = await generateTailoredMaterials(ctx.userId, id);
    if ("error" in tailored) return { ok: false, error: tailored.error };
    return { ok: true, data: tailored };
  },
};

export const buildJobResumeFileTool: AgentTool = {
  name: "build_job_resume_file",
  description:
    "Собирает PDF резюме этой вакансии. Контакты подставляются только в файл. Если черновика ещё нет, сначала готовит его. Возвращает имя файла; скачивание — с экрана /job-hunter.",
  parameters: {
    type: "object",
    properties: {
      application_id: { type: "string" },
      rebuild: { type: "boolean" },
    },
    required: ["application_id"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.application_id === "string" ? args.application_id.trim() : "";
    if (!id) return { ok: false, error: "Нужен application_id." };
    const file = await buildJobResumeFile(ctx.userId, id, args.rebuild === true);
    if ("error" in file) return { ok: false, error: file.error };
    return { ok: true, data: { filename: file.filename, bytes: file.bytes.byteLength, download: `/api/job-hunter/resume-file` } };
  },
};

export const updateApplicationStatusTool: AgentTool = {
  name: "update_application_status",
  description:
    "Обновляет статус и заметки вакансии. Только после явного «да». Статусы: new, reviewed, applied, interview, offer, rejected.",
  parameters: {
    type: "object",
    properties: {
      application_id: { type: "string" },
      status: { type: "string", enum: [...JOB_STATUSES] },
      notes: { type: "string" },
    },
    required: ["application_id", "status"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.application_id === "string" ? args.application_id.trim() : "";
    const status = typeof args.status === "string" ? args.status : "";
    if (!id) return { ok: false, error: "Нужен application_id." };
    if (!JOB_STATUSES.includes(status as JobApplicationStatus)) {
      return { ok: false, error: "Статус: new, reviewed, applied, interview, offer или rejected." };
    }
    const saved = await updateApplicationStatus(
      ctx.userId,
      id,
      status as JobApplicationStatus,
      typeof args.notes === "string" ? args.notes : undefined
    );
    if ("error" in saved) return { ok: false, error: saved.error };
    return { ok: true, data: saved.job };
  },
};

export const hideJobApplicationTool: AgentTool = {
  name: "hide_job_application",
  description: "Скрывает вакансию как «не интересно». Только после явного «да». При следующем съёме она не вернётся в список.",
  parameters: {
    type: "object",
    properties: {
      application_id: { type: "string" },
      hidden: { type: "boolean" },
    },
    required: ["application_id"],
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const id = typeof args.application_id === "string" ? args.application_id.trim() : "";
    if (!id) return { ok: false, error: "Нужен application_id." };
    const hidden = args.hidden === false ? false : true;
    const saved = await setJobHidden(ctx.userId, id, hidden);
    if ("error" in saved) return { ok: false, error: saved.error };
    return { ok: true, data: saved.job };
  },
};

export const saveJobSearchSettingsTool: AgentTool = {
  name: "save_job_search_settings",
  description: "Меняет профиль мониторинга: текст профиля, окно дней, только удалёнка. Только после явного «да».",
  parameters: {
    type: "object",
    properties: {
      profile_summary: { type: "string" },
      days_back: { type: "integer", minimum: 3, maximum: 60 },
      remote_only: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: async (args, ctx) => {
    const saved = await saveJobSearchSettings(ctx.userId, {
      profileSummary: typeof args.profile_summary === "string" ? args.profile_summary : undefined,
      daysBack: typeof args.days_back === "number" ? args.days_back : undefined,
      remoteOnly: typeof args.remote_only === "boolean" ? args.remote_only : undefined,
    });
    if ("error" in saved) return { ok: false, error: saved.error };
    return { ok: true, data: saved.settings };
  },
};
