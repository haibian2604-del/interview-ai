import { expect, it } from "vitest";
import { interviewRecordHref } from "@/lib/interview/record-link";

it("opens only interviews that can be entered or reviewed", () => {
  expect(interviewRecordHref("ready", "id")).toBe("/interview/id");
  expect(interviewRecordHref("in_progress", "id")).toBe("/interview/id");
  expect(interviewRecordHref("completed", "id")).toBe("/report/id");
  for (const status of ["generating", "draft", "abandoned", "unknown"]) {
    expect(interviewRecordHref(status, "id")).toBeNull();
  }
});
