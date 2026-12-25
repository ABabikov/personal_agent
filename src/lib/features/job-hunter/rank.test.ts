import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scoreHeuristic } from "./rank";
import type { JobCandidate } from "./types";

function job(title: string, description: string): JobCandidate {
  return {
    source: "workday",
    externalKey: title,
    title,
    company: "SLB",
    location: "Houston",
    url: "https://example.com/job",
    description,
    salaryText: null,
    publishedAt: null,
    lane: "software",
    aggregatorUrl: null,
    original: true,
  };
}

describe("scoreHeuristic", () => {
  it("ranks a domain+IT role above a noisy unrelated role", () => {
    const profile = "wireline petrophysics python data";
    const strong = scoreHeuristic(job("Petrophysics Data Scientist", "wireline python reservoir"), profile);
    const weak = scoreHeuristic(job("Office intern cashier", "driver cook"), profile);
    assert.ok(strong.matchScore > weak.matchScore);
    assert.ok(strong.matchScore >= 50);
  });
});
