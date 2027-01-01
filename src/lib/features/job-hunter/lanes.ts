import type { EmployerBoard } from "@/lib/features/job-hunter/types";

export type MarketLane = {
  id: string;
  label: string;
  query: string;
};

export const MARKET_LANES: MarketLane[] = [
  { id: "geology", label: "geology", query: "geologist OR petrophysicist OR geology" },
  { id: "wireline", label: "wireline", query: "wireline OR LWD OR MWD OR petrophysics" },
  { id: "petroleum", label: "petroleum data", query: "petroleum data OR reservoir engineer" },
  { id: "software", label: "energy software", query: "software engineer energy OR oil gas software" },
  { id: "data", label: "data ML", query: "data scientist OR machine learning energy" },
  { id: "digital", label: "digital oilfield", query: "digital oilfield OR energy tech" },
  { id: "analyst", label: "business and systems analyst", query: "business analyst OR systems analyst OR system analyst" },
  { id: "ai", label: "AI", query: "artificial intelligence OR AI engineer OR machine learning" },
];

export const DEFAULT_EMPLOYER_BOARDS: EmployerBoard[] = [
  {
    company: "SLB",
    workdayHost: "slb.wd3.myworkdayjobs.com",
    workdayTenant: "slb",
    workdaySite: "SLB",
    careerUrl: "https://www.slb.com/careers",
  },
  {
    company: "Halliburton",
    workdayHost: "halliburton.wd1.myworkdayjobs.com",
    workdayTenant: "halliburton",
    workdaySite: "Halliburton",
    careerUrl: "https://jobs.halliburton.com",
  },
  {
    company: "Baker Hughes",
    workdayHost: "bakerhughes.wd5.myworkdayjobs.com",
    workdayTenant: "bakerhughes",
    workdaySite: "BakerHughes",
    careerUrl: "https://careers.bakerhughes.com",
  },
  {
    company: "Weatherford",
    workdayHost: "weatherford.wd1.myworkdayjobs.com",
    workdayTenant: "weatherford",
    workdaySite: "Weatherford",
    careerUrl: "https://www.weatherford.com/careers",
  },
  {
    company: "bp",
    workdayHost: "bp.wd3.myworkdayjobs.com",
    workdayTenant: "bp",
    workdaySite: "bpCareers",
    careerUrl: "https://www.bp.com/en/global/corporate/careers.html",
  },
  {
    company: "Shell",
    workdayHost: "shell.wd3.myworkdayjobs.com",
    workdayTenant: "shell",
    workdaySite: "ShellCareers",
    careerUrl: "https://www.shell.com/careers",
  },
  {
    company: "Equinor",
    workdayHost: "equinor.wd3.myworkdayjobs.com",
    workdayTenant: "equinor",
    workdaySite: "EQNR",
    careerUrl: "https://www.equinor.com/careers",
  },
  {
    company: "ADNOC",
    careerUrl: "https://www.adnoc.ae/en/careers",
  },
];

export const DOMAIN_TERMS = [
  "geolog", "geophys", "petrophys", "wireline", "petroleum", "reservoir", "drilling",
  "oil", "gas", "schlumberger", "slb", "halliburton", "baker hughes", "weatherford",
  "lwd", "mwd", "mdt", "well",
];

export const IT_TERMS = [
  "python", "software", "developer", "engineer", "backend", "data",
  "machine learning", "ml", "llm", "agent", "sql", "cloud",
  "analyst", "artificial intelligence", "business analyst", "systems analyst",
];

export const NOISE_TERMS = ["intern", "internship", "driver", "cook", "cashier", "nurse"];

export const DEFAULT_PROFILE_SUMMARY =
  "Specialist at the intersection of geology / oil and gas and IT/AI. Field and domain experience plus software, data, business analysis, systems analysis, and AI agents. Target roles where domain and engineering or analysis matter.";
