import { expect, it } from "vitest";

import { startTour, setTourStep, takeMove } from "@/components/desk/tour-state";
import { translate } from "@/i18n";

it("the tour moves the visitor once per step they choose, and never when it closes", () => {
  expect(takeMove()).toBe(false);
  startTour();
  expect(takeMove()).toBe(true);
  expect(takeMove()).toBe(false);
  setTourStep(1);
  expect(takeMove()).toBe(true);
  setTourStep(null);
  expect(takeMove()).toBe(false);
});

it.each(["en", "fr"] as const)("every step of every role has its text in %s", (locale) => {
  for (const role of ["risk_analyst", "risk_lead", "disputes_specialist", "auditor"])
    for (const n of [1, 2, 3])
      for (const part of ["title", "body"]) {
        const key = `tour.${role}.${n}.${part}`;
        const text = translate(locale, key as never);
        expect(text).not.toBe(key);
        expect(text.length).toBeGreaterThan(10);
      }
});
