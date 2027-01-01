import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dedupeJobs, sameKnownJob } from "./dedup";
import { normalizeUrl } from "./text";
import type { JobCandidate } from "./types";

function job(partial: Partial<JobCandidate> & Pick<JobCandidate, "externalKey" | "title" | "company" | "url">): JobCandidate {
  return {
    source: "remotive",
    location: "Remote",
    description: "desc",
    salaryText: null,
    publishedAt: null,
    lane: "data",
    aggregatorUrl: null,
    original: false,
    ...partial,
  };
}

describe("normalizeUrl", () => {
  it("strips tracking params, www and trailing slash", () => {
    assert.equal(
      normalizeUrl("https://www.Example.com/jobs/1/?utm_source=x&gh_src=y&s=8#top"),
      "https://example.com/jobs/1"
    );
  });
});

describe("dedupeJobs", () => {
  it("collapses the same normalized url", () => {
    const merged = dedupeJobs([
      job({ externalKey: "a", title: "Data Scientist", company: "SLB", url: "https://jobs.slb.com/1?utm_source=ad" }),
      job({ externalKey: "b", title: "Data Scientist", company: "SLB", url: "https://www.jobs.slb.com/1/", description: "longer description text" }),
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].description, "longer description text");
  });

  it("keeps employer url when aggregator mirrors the same role", () => {
    const merged = dedupeJobs([
      job({
        source: "rigzone",
        externalKey: "rigzone:1",
        title: "Software Engineer",
        company: "Baker Hughes",
        url: "https://rigzone.com/oil/jobs/postings/1",
        original: false,
      }),
      job({
        source: "workday",
        externalKey: "workday:bh:1",
        title: "Software Engineer",
        company: "Baker Hughes",
        url: "https://bakerhughes.wd5.myworkdayjobs.com/BakerHughes/job/1",
        original: true,
        description: "original posting",
      }),
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].original, true);
    assert.match(merged[0].url, /myworkdayjobs/);
  });

  it("does not merge different titles at the same company", () => {
    const merged = dedupeJobs([
      job({ externalKey: "a", title: "Geologist", company: "SLB", url: "https://example.com/a" }),
      job({ externalKey: "b", title: "Data Scientist", company: "SLB", url: "https://example.com/b" }),
    ]);
    assert.equal(merged.length, 2);
  });
});

describe("sameKnownJob", () => {
  it("matches hidden catalog rows by mirror key", () => {
    const incoming = job({
      externalKey: "remotive:9",
      title: "Petrophysicist",
      company: "SLB Inc",
      location: "Houston",
      url: "https://remotive.com/jobs/9",
    });
    assert.equal(
      sameKnownJob(incoming, {
        external_key: "workday:slb:1",
        url: "https://jobs.slb.com/1",
        company: "SLB",
        title: "Petrophysicist",
        location: "Houston",
      }),
      true
    );
  });
});
