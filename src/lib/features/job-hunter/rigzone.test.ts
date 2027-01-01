import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRigzoneKeywordHit, isRigzoneRelevant, parseRigzonePostedDate, parseRigzoneSearchHtml } from "./rigzone";

describe("parseRigzonePostedDate", () => {
  it("reads Rigzone listing dates", () => {
    assert.equal(parseRigzonePostedDate("December 14, 2026"), "2026-12-14T00:00:00.000Z");
    assert.equal(parseRigzonePostedDate("January 01, 2027"), "2027-01-01T00:00:00.000Z");
  });
});

describe("parseRigzoneSearchHtml", () => {
  it("reads a keyword search card", () => {
    const rows = parseRigzoneSearchHtml(
      `<article class="update-block">
        <div class="heading" id="1298660">
          <h3><a href="/oil/jobs/postings/1298660_IT_Applications_AnalystDeveloper">IT Applications Analyst/Developer</a></h3>
          <address>Halliburton<br />Houston</address>
        </div>
        <div class="description"><div class="text"><p>business requirements</p></div></div>
        <footer class="details">
          <span class="responsibility">IT</span>
          <time><span>Posted: </span>December 31, 2026</time>
        </footer>
      </article>`,
      "business-analyst"
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.id, "1298660");
    assert.equal(rows[0]?.company, "Halliburton");
    assert.equal(rows[0]?.location, "Houston");
    assert.equal(rows[0]?.publishedAt, "2026-12-31T00:00:00.000Z");
  });
});

describe("isRigzoneRelevant", () => {
  it("keeps geology and energy data roles", () => {
    assert.equal(
      isRigzoneRelevant({
        title: "Geological Data Scientist",
        company: "Saudi Aramco (ASC)",
        location: "Saudi Arabia",
        description: "subsurface data and machine learning",
        skills: "Data Scientist",
        lane: "data",
      }),
      true
    );
    assert.equal(
      isRigzoneRelevant({
        title: "Petrophysicist",
        company: "SLB",
        location: "Houston",
        description: "formation evaluation",
        skills: "Petrophysics",
        lane: "petrophysics",
      }),
      true
    );
  });

  it("drops broad category noise outside the target market", () => {
    assert.equal(
      isRigzoneRelevant({
        title: "Nuclear Chemistry Analyst Senior",
        company: "NextEra",
        location: "Florida",
        description: "chemistry support for the plant",
        skills: "Data Scientist",
        lane: "data",
      }),
      false
    );
    assert.equal(
      isRigzoneRelevant({
        title: "Inside Sales Representative",
        company: "NextEra",
        location: "Remote",
        description: "sell services",
        skills: "Sales",
        lane: "software",
      }),
      false
    );
    assert.equal(
      isRigzoneRelevant({
        title: "Nuclear Simulator Software Engineering Analyst Senior",
        company: "NextEra",
        location: "Florida",
        description: "software for the simulator",
        skills: "Software Engineer",
        lane: "software",
      }),
      false
    );
    assert.equal(
      isRigzoneRelevant({
        title: "Drilling Fluids Engineer",
        company: "Halliburton",
        location: "Midland, Texas",
        description: "oilfield drilling fluids",
        skills: "Drilling",
        lane: "petroleum",
      }),
      false
    );
  });

  it("keeps analyst and AI titles from keyword search and drops lift noise", () => {
    assert.equal(
      isRigzoneKeywordHit({
        title: "IT Applications Analyst/Developer",
        company: "Halliburton",
        location: "Houston",
        description: "business requirements for enterprise applications",
        skills: "IT",
        lane: "business-analyst",
      }),
      true
    );
    assert.equal(
      isRigzoneKeywordHit({
        title: "AI Engineer, Agent Platform",
        company: "Halliburton",
        location: "Houston",
        description: "production agents for oil and gas workflows",
        skills: "AI",
        lane: "ai",
      }),
      true
    );
    assert.equal(
      isRigzoneKeywordHit({
        title: "Wind Technician III",
        company: "NextEra",
        location: "Texas",
        description: "field service",
        skills: "Systems Analyst",
        lane: "systems-analyst",
      }),
      false
    );
    assert.equal(
      isRigzoneKeywordHit({
        title: "Service Specialist - Artificial Lift",
        company: "Halliburton",
        location: "Odessa",
        description: "artificial lift operations",
        skills: "Artificial Lift",
        lane: "artificial-intelligence",
      }),
      false
    );
  });
});
