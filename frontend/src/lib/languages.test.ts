import { describe, expect, it } from "vitest";
import { browserLanguage, searchLanguages, validLanguageName } from "./languages";

const names = (q: string) => searchLanguages(q).map((l) => l.name);

describe("searchLanguages", () => {
  it("lists every language for an empty search", () => {
    expect(searchLanguages("  ").length).toBeGreaterThan(50);
  });

  it("finds by English name, native name or code", () => {
    expect(names("viet")).toEqual(["Vietnamese"]);
    expect(names("deutsch")).toEqual(["German"]);
    expect(names("ja")).toContain("Japanese");
    expect(names("日本")).toEqual(["Japanese"]);
  });

  it("ignores case and accents", () => {
    expect(names("TIENG VIET")).toEqual(["Vietnamese"]);
    expect(names("francais")).toEqual(["French"]);
  });

  it("matches any word of a name and puts prefix matches first", () => {
    expect(names("traditional")).toEqual(["Chinese (Traditional)"]);
    const result = names("ma");
    // Malay starts with it; German and Romanian only contain it.
    expect(result.indexOf("Malay")).toBeLessThan(result.indexOf("German"));
    expect(result.indexOf("Hungarian")).toBeLessThan(result.indexOf("Romanian")); // Magyar
    expect(result).toContain("German");
  });

  it("returns nothing for a language that isn't listed", () => {
    expect(names("Klingon")).toEqual([]);
    expect(validLanguageName("Klingon")).toBe(true);
  });
});

describe("browserLanguage", () => {
  it("maps locales to listed languages", () => {
    expect(browserLanguage(["vi-VN"])).toBe("Vietnamese");
    expect(browserLanguage(["zh-TW"])).toBe("Chinese (Traditional)");
    expect(browserLanguage(["xx"])).toBe("English");
  });
});
