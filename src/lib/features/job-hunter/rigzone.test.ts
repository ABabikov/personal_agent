import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRigzoneRelevant, parseRigzonePostedDate } from "./rigzone";

describe("parseRigzonePostedDate", () => {
  it("reads Rigzone listing dates", () => {
    assert.equal(parseRigzonePostedDate("December 14, 2026"), "2026-12-14T00:00:00.000Z");
    assert.equal(parseRigzonePostedDate("January 01, 2027"), "2027-01-01T00:00:00.000Z");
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
});
