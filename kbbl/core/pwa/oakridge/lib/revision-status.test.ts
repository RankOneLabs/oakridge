import { expect, it } from "vitest";
import { selectRevisionStatus } from "./revision-status";

const approval = { target_revision_id: "revision", approved_assessment_revision_id: null, effect: "approve" } as const;
const rejection = { target_revision_id: "revision", approved_assessment_revision_id: null, effect: "request_changes" } as const;

it("marks a revision with requested changes rejected", () => {
  expect(selectRevisionStatus("revision", [rejection])).toBe("rejected");
});

it("marks a revision with an approval approved", () => {
  expect(selectRevisionStatus("revision", [approval])).toBe("approved");
});

it("keeps a revision without a matching decision in draft", () => {
  expect(selectRevisionStatus("other", [approval, rejection])).toBe("draft");
});

it("gives a rejection precedence over approval on the same revision", () => {
  expect(selectRevisionStatus("revision", [rejection, approval])).toBe("rejected");
});
