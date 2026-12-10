import { describe, expect, it } from "vitest";
import { tools } from "./tools";
import { localeCatalogs } from "./i18n";

describe("tool translations", () => {
  it("translates every tool description in each supported language", () => {
    for (const [locale, catalog] of Object.entries(localeCatalogs)) {
      if (locale === "en") continue;
      const messages: Readonly<Record<string, string>> = catalog.messages;
      for (const { description } of tools) {
        expect(messages[description]?.trim(), `${locale} ${description}`).toBeTruthy();
      }
    }
  });
});
