import { expect, it } from "vitest";

import { translate } from "@/i18n";
import { en } from "@/i18n/en";
import { fr } from "@/i18n/fr";

it("picks the word for the number, also when the number is already written out", () => {
  expect(translate("en", "monitor.projectedEvents", { n: 1 })).toBe("1 event");
  expect(translate("en", "monitor.projectedEvents", { n: 0 })).toBe("0 events");
  expect(translate("en", "monitor.projectedEvents", { n: "1,001" })).toBe("1,001 events");
  expect(translate("fr", "monitor.projectedEvents", { n: 0 })).toBe("0 événement");
  expect(translate("fr", "monitor.projectedEvents", { n: "1 001" })).toBe("1 001 événements");
});

it("no text falls back on (s), and every choice of words names a number that is shown", () => {
  for (const text of [JSON.stringify(en), JSON.stringify(fr)]) {
    expect(text).not.toMatch(/\w\(s\)/);
    for (const m of text.matchAll(/\{(\w+)\|/g)) expect(text).toContain(`{${m[1]}}`);
  }
});
