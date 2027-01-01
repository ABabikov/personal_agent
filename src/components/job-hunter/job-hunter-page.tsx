"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { usePageChatContext, useRegisterPageChatContext } from "@/contexts/page-chat-context";
import { loadJobMarket, saveJobSearchSettings } from "@/lib/db/jobHunter";
import { getWorkoutUserId } from "@/lib/db/workoutUserId";
import type { JobApplicationView, JobSearchSettingsView } from "@/lib/features/job-hunter/types";
import type { JobApplicationStatus } from "@/types/database";

const STATUSES: { id: JobApplicationStatus; label: string }[] = [
  { id: "new", label: "новая" },
  { id: "reviewed", label: "разобрана" },
  { id: "applied", label: "подано заявление" },
  { id: "interview", label: "собес" },
  { id: "offer", label: "оффер" },
  { id: "rejected", label: "отказ" },
];

const fieldClass =
  "h-8 rounded-lg border border-glow-primary/30 bg-card/30 px-2.5 text-sm outline-none focus-visible:border-glow-primary/60";

function statusLabel(status: JobApplicationStatus): string {
  return STATUSES.find((item) => item.id === status)?.label ?? status;
}

export function JobHunterPage() {
  const { openChat } = usePageChatContext();
  const [userId, setUserId] = useState<string | null>(null);
  const [settings, setSettings] = useState<JobSearchSettingsView | null>(null);
  const [jobs, setJobs] = useState<JobApplicationView[]>([]);
  const [stale, setStale] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [minScore, setMinScore] = useState(35);
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [profileDraft, setProfileDraft] = useState("");

  const visibleJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs
      .filter((job) => (showHidden ? true : !job.hidden))
      .filter((job) => (job.matchScore ?? 0) >= minScore)
      .filter((job) => !q || `${job.title} ${job.company} ${job.location ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0));
  }, [jobs, minScore, query, showHidden]);

  const openJob = jobs.find((job) => job.id === openId) ?? null;
  const summary = useMemo(() => {
    if (openJob) {
      return [
        `application_id: ${openJob.id}`,
        `Роль: ${openJob.title}`,
        `Компания: ${openJob.company}`,
        `Рейтинг: ${openJob.matchScore ?? "нет"}`,
        `Статус: ${openJob.status}`,
        openJob.matchWhy ?? "",
        openJob.description ?? "",
        openJob.notes ? `Заметки: ${openJob.notes}` : "",
        openJob.tailoredCv ? "Резюме под эту роль уже собрано." : "Резюме под эту роль ещё нет.",
      ]
        .filter(Boolean)
        .join("\n");
    }
    const top = visibleJobs[0];
    return `В каталоге ${jobs.filter((job) => !job.hidden).length}, на экране ${visibleJobs.length}. ${settings?.lastDigest ?? ""} ${
      top ? `Лидер: ${top.title}, ${top.company}, ${top.matchScore ?? ""}.` : ""
    }`;
  }, [jobs, visibleJobs, settings?.lastDigest, openJob]);

  useRegisterPageChatContext(openJob ? "Вакансия" : "Вакансии", summary);

  const reload = useCallback(async (uid: string) => {
    const loaded = await loadJobMarket(uid);
    if ("error" in loaded) {
      setError(loaded.error);
      return;
    }
    setError(null);
    setSettings(loaded.feed.settings);
    setJobs(loaded.feed.jobs);
    setStale(loaded.feed.stale);
    setNotes(loaded.feed.settings.lastNotes);
    setProfileDraft(loaded.feed.settings.profileSummary);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getWorkoutUserId().then(async (result) => {
      if (cancelled) return;
      if ("error" in result) {
        setError(result.error);
        setLoading(false);
        return;
      }
      setUserId(result.userId);
      await reload(result.userId);
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function scan() {
    if (!userId) return;
    setScanning(true);
    setError(null);
    try {
      const res = await fetch("/api/job-hunter/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const json = (await res.json()) as { error?: string; notes?: string[] };
      if (!res.ok || json.error) {
        setError(json.error ?? "Не удалось просканировать рынок.");
        return;
      }
      setNotes(json.notes ?? []);
      await reload(userId);
    } catch {
      setError("Не удалось просканировать рынок.");
    } finally {
      setScanning(false);
    }
  }

  async function saveProfile() {
    if (!userId) return;
    const saved = await saveJobSearchSettings(userId, { profileSummary: profileDraft });
    if ("error" in saved) setError(saved.error);
    else await reload(userId);
  }

  async function resumeAction(job: JobApplicationView, rebuild = false) {
    if (!userId) return;
    setBusyId(job.id);
    setError(null);
    try {
      const res = await fetch("/api/job-hunter/resume-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, applicationId: job.id, rebuild }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error ?? "Не удалось собрать резюме.");
        return;
      }
      if (job.resumeReady && !rebuild) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${job.company}-${job.title}.pdf`;
        link.click();
        URL.revokeObjectURL(url);
      }
      await reload(userId);
    } catch {
      setError("Не удалось собрать резюме.");
    } finally {
      setBusyId(null);
    }
  }

  async function changeStatus(job: JobApplicationView, status: JobApplicationStatus, notesText?: string) {
    if (!userId) return;
    const res = await fetch("/api/job-hunter/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, applicationId: job.id, status, notes: notesText ?? job.notes ?? "" }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok || json.error) setError(json.error ?? "Не удалось обновить статус.");
    else await reload(userId);
  }

  async function hideJob(job: JobApplicationView, hidden: boolean) {
    if (!userId) return;
    const res = await fetch("/api/job-hunter/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, applicationId: job.id, hidden }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok || json.error) setError(json.error ?? "Не удалось скрыть вакансию.");
    else {
      if (hidden) setOpenId(null);
      await reload(userId);
    }
  }

  if (loading) return <p className="text-sm text-muted-foreground">Загружаю мониторинг рынка…</p>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Рынок вакансий</h1>
        <p className="mt-1 text-sm text-muted-foreground">Сначала сайты работодателей, потом агрегаторы. Список по рейтингу.</p>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Мониторинг</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">
            {settings?.refreshedAt
              ? `Съём: ${new Date(settings.refreshedAt).toLocaleString("ru-RU")}. Собрано ${settings.collectedCount}.`
              : "Рынок ещё не снимали."}
            {stale ? " Каталог устарел." : ""}
          </p>
          {settings?.lastDigest && <p className="text-sm text-muted-foreground">{settings.lastDigest}</p>}
          {notes.length > 0 && (
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <Button onClick={() => void scan()} disabled={scanning || !userId}>
            {scanning ? "Сканирую рынок…" : "Сканировать рынок"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Профиль ранжирования</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <textarea
            className="min-h-20 w-full rounded-lg border border-glow-primary/30 bg-card/30 px-2.5 py-2 text-sm outline-none"
            value={profileDraft}
            onChange={(event) => setProfileDraft(event.target.value)}
          />
          <Button variant="outline" onClick={() => void saveProfile()} disabled={!userId}>
            Сохранить профиль
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <Input placeholder="Фильтр" value={query} onChange={(event) => setQuery(event.target.value)} />
        <label className="block text-xs text-muted-foreground">
          Мин. рейтинг {minScore}
          <input className="mt-1 w-full" type="range" min={0} max={90} value={minScore} onChange={(event) => setMinScore(Number(event.target.value))} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} />
          Показать скрытые
        </label>
      </div>

      <div className="space-y-2">
        {visibleJobs.map((job) => {
          const open = openId === job.id;
          return (
            <Card key={job.id} size="sm">
              <CardContent className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(open ? null : job.id)}>
                    <div className="text-sm font-medium">
                      {job.matchScore ?? "—"} · {job.title}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {job.company}
                      {job.location ? ` · ${job.location}` : ""}
                      {` · ${statusLabel(job.status)}`}
                    </div>
                  </button>
                  <a href={job.url} target="_blank" rel="noreferrer" className="text-muted-foreground">
                    <ExternalLink className="size-4" />
                  </a>
                </div>
                {open && (
                  <div className="space-y-2 border-t border-border/60 pt-2">
                    {job.matchWhy && <p className="text-sm">{job.matchWhy}</p>}
                    {job.description && (
                      <p className="max-h-40 overflow-y-auto text-xs leading-relaxed text-muted-foreground">{job.description}</p>
                    )}
                    {job.tailoredCv && (
                      <div>
                        <pre className="whitespace-pre-wrap text-xs">{job.tailoredCv}</pre>
                        <button type="button" className="text-xs text-primary underline-offset-2 hover:underline" onClick={() => void resumeAction(job, true)}>
                          Собрать заново
                        </button>
                      </div>
                    )}
                    <textarea
                      className="min-h-14 w-full rounded-lg border border-glow-primary/30 bg-card/30 px-2.5 py-2 text-sm outline-none"
                      defaultValue={job.notes ?? ""}
                      placeholder="Заметки"
                      onBlur={(event) => {
                        if ((job.notes ?? "") !== event.target.value) void changeStatus(job, job.status, event.target.value);
                      }}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" onClick={() => openChat()}>
                        Чат
                      </Button>
                      <Button size="sm" onClick={() => void resumeAction(job)} disabled={busyId === job.id}>
                        {busyId === job.id ? "…" : job.resumeReady ? "Скачать" : "Собрать"}
                      </Button>
                      <select
                        className={`${fieldClass} min-w-0 max-w-[11rem]`}
                        value={job.status}
                        onChange={(event) => void changeStatus(job, event.target.value as JobApplicationStatus)}
                      >
                        {STATUSES.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <Button size="sm" variant="ghost" onClick={() => void hideJob(job, !job.hidden)}>
                        {job.hidden ? "Вернуть" : "Не интересно"}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
        {visibleJobs.length === 0 && <p className="text-sm text-muted-foreground">По текущим фильтрам пусто. Снимите рынок или снизьте порог.</p>}
      </div>
    </div>
  );
}
