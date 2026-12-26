import { describe, expect, it } from "vitest";
import { leaveDemo } from "@/lib/desk/leave-demo";
import { readDemoRole, writeDemoRole } from "@/lib/desk/session";

// The desk opens as the demo whenever a demo role is stored, even with a session.
// Signing in therefore has to forget the role, or the person lands in the fictional desk.
describe("leaving the demo", () => {
  it("forgets the stored demo role, so the next visit opens the signed-in workspace", () => {
    writeDemoRole("risk_lead");
    expect(readDemoRole()).toBe("risk_lead");
    leaveDemo();
    expect(readDemoRole()).toBeNull();
  });
});
