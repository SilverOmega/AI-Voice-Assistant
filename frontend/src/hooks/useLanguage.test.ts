import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appLocale, i18n } from "../lib/i18n";
import { applyInterfaceLanguage, interfaceLanguage, savedReplyLanguage } from "./useLanguage";

function fakeStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
}

describe("savedReplyLanguage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the reply language saved on this device", () => {
    vi.stubGlobal("localStorage", fakeStorage({ "assistant.language": '{"reply":"Korean","translateTo":"French"}' }));
    expect(savedReplyLanguage()).toBe("Korean");
  });

  it("is Auto when nothing usable is saved", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    expect(savedReplyLanguage()).toBe("");
    vi.stubGlobal("localStorage", fakeStorage({ "assistant.language": "not json" }));
    expect(savedReplyLanguage()).toBe("");
    vi.stubGlobal("localStorage", fakeStorage({ "assistant.language": '{"reply":42}' }));
    expect(savedReplyLanguage()).toBe("");
  });

  it("is Auto when storage can't be read (private browsing)", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
    });
    expect(savedReplyLanguage()).toBe("");
  });
});

describe("applyInterfaceLanguage", () => {
  const root = { lang: "en" };

  beforeEach(() => {
    root.lang = "en";
    vi.stubGlobal("document", { documentElement: root });
    vi.stubGlobal("navigator", { languages: ["de-DE"] });
  });
  afterEach(() => {
    i18n.setLanguage("English");
    vi.unstubAllGlobals();
  });

  it("shows the app in the reply language and marks the page with its code", () => {
    applyInterfaceLanguage("Korean");
    expect(i18n.language).toBe("Korean");
    expect(root.lang).toBe("ko");
    expect(appLocale()).toBe("ko");
  });

  it("accepts the language's own name", () => {
    applyInterfaceLanguage("Tiếng Việt");
    expect(i18n.language).toBe("Vietnamese");
    expect(root.lang).toBe("vi");
  });

  it("follows the browser for Auto", () => {
    applyInterfaceLanguage("");
    expect(i18n.language).toBe("German");
    expect(root.lang).toBe("de");
  });

  it("keeps the page code for a language that isn't listed", () => {
    applyInterfaceLanguage("Swiss German");
    expect(i18n.language).toBe("Swiss German");
    expect(root.lang).toBe("en");
  });
});

describe("appLocale", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is the browser's when the page has no language or there is no page", () => {
    expect(appLocale()).toBeUndefined(); // tests run without a page
    vi.stubGlobal("document", { documentElement: { lang: "" } });
    expect(appLocale()).toBeUndefined();
  });
});

describe("interfaceLanguage", () => {
  it("trims the reply language and treats blank as Auto", () => {
    expect(interfaceLanguage("  Korean ", () => "German")).toBe("Korean");
    expect(interfaceLanguage("   ", () => "German")).toBe("German");
  });
});
