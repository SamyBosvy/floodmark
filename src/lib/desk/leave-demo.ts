import { setTourStep } from "@/components/desk/tour-state";
import { sandbox } from "./sandbox";
import { writeDemoRole } from "./session";

/**
 * Forgets the demo: the chosen role, what the visitor did in it and the tour.
 * A stored demo role wins over a session when the desk opens, so a successful
 * sign-in must call this first, or the person lands in the fictional desk.
 */
export function leaveDemo() {
  writeDemoRole(null);
  sandbox.reset();
  setTourStep(null);
}
