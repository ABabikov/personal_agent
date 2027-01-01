import type { JobApplicationStatus, JobSource } from "@/types/database";

export type EmployerBoard = {
  company: string;
  greenhouse?: string;
  lever?: string;
  workdayHost?: string;
  workdayTenant?: string;
  workdaySite?: string;
  careerUrl?: string;
};

export type JobCandidate = {
  source: JobSource;
  externalKey: string;
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string;
  salaryText: string | null;
  publishedAt: string | null;
  lane: string;
  aggregatorUrl: string | null;
  original: boolean;
};

export type RankedJob = JobCandidate & {
  matchScore: number;
  matchWhy: string;
  embedding: number[] | null;
};

export type JobSearchSettingsView = {
  profileSummary: string;
  daysBack: number;
  remoteOnly: boolean;
  employerBoards: EmployerBoard[];
  lastDigest: string | null;
  lastNotes: string[];
  collectedCount: number;
  rankedCount: number;
  refreshedAt: string | null;
};

export type JobApplicationView = {
  id: string;
  source: JobSource;
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string | null;
  salaryText: string | null;
  publishedAt: string | null;
  lane: string | null;
  aggregatorUrl: string | null;
  matchScore: number | null;
  matchWhy: string | null;
  tailoredCv: string | null;
  coverLetter: string | null;
  resumeReady: boolean;
  status: JobApplicationStatus;
  notes: string | null;
  hidden: boolean;
  lastSeenAt: string;
};

export type JobMarketFeed = {
  settings: JobSearchSettingsView;
  jobs: JobApplicationView[];
  stale: boolean;
};

export type JobMarketScanResult = {
  feed: JobMarketFeed;
  notes: string[];
  rankedByModel: boolean;
  collected: number;
};
