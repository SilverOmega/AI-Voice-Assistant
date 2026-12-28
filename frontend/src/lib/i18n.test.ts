import { describe, expect, it, vi } from "vitest";
import { interfaceLanguage } from "../hooks/useLanguage";
import { BUILT_IN, format, keepsPlaceholders, Translator, type Catalog } from "./i18n";
import { LANGUAGES } from "./languages";

// ---- every text in the code has a translation in every built-in catalog -----------

const sources = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.ts", "!./locales/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The English texts passed to t(), tk() and rich() as string literals (comments left out). */
function textsInCode(): Map<string, string> {
  const found = new Map<string, string>();
  const call = /\b(?:t|tk|rich)\(\s*"((?:[^"\\]|\\.)*)"/g;
  for (const [file, source] of Object.entries(sources)) {
    const code = source
      .split("\n")
      .filter((line) => !/^\s*(\*|\/\*|\/\/)/.test(line))
      .join("\n");
    for (const match of code.matchAll(call)) {
      const text = JSON.parse(`"${match[1]}"`) as string;
      if (!found.has(text)) found.set(text, file);
    }
  }
  return found;
}

describe("built-in catalogs", () => {
  const texts = textsInCode();

  it("finds the app's texts", () => {
    expect(texts.size).toBeGreaterThan(400);
    expect(texts.has("New chat")).toBe(true);
    expect(texts.has("Researcher")).toBe(true); // registered with tk()
  });

  it("are named after languages in the language list", () => {
    const names = new Set(LANGUAGES.map((l) => l.name));
    for (const language of Object.keys(BUILT_IN)) expect(names.has(language), language).toBe(true);
  });

  for (const [language, load] of Object.entries(BUILT_IN)) {
    it(`${language} translates every text, keeping its placeholders`, async () => {
      const catalog: Catalog = await load();
      const missing = [...texts.keys()].filter((text) => !catalog[text]?.trim());
      expect(missing, `missing in ${language} (add them to its file in lib/locales)`).toEqual([]);
      const broken = [...texts.keys()].filter((text) => !keepsPlaceholders(text, catalog[text]));
      expect(broken, `placeholders changed in ${language}`).toEqual([]);
      const unused = Object.keys(catalog).filter((key) => !texts.has(key));
      expect(unused, `no longer in the code: remove from ${language}`).toEqual([]);
    });
  }
});

// ---- the translator ---------------------------------------------------------------

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("format", () => {
  it("fills in placeholders and leaves unknown ones", () => {
    expect(format("{count} files in {where}", { count: 3 })).toBe("3 files in {where}");
    expect(format("No placeholders")).toBe("No placeholders");
  });

  it("checks placeholders survive translation", () => {
    expect(keepsPlaceholders("Open {name}", "{name} 열기")).toBe(true);
    expect(keepsPlaceholders("Open {name}", "열기")).toBe(false);
    expect(keepsPlaceholders("Open {name}", "{nome} aprire")).toBe(false);
  });
});

describe("Translator", () => {
  it("shows English as it is, without asking the model", () => {
    const fetcher = vi.fn();
    const tr = new Translator({ fetcher, builtIn: {} });
    expect(tr.t("Hello {name}", { name: "Ann" })).toBe("Hello Ann");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("uses a built-in catalog and never the model for it", async () => {
    const fetcher = vi.fn();
    const tr = new Translator({ fetcher, builtIn: { Korean: async () => ({ "New chat": "새 채팅" }) } });
    const changed = vi.fn();
    tr.subscribe(changed);
    tr.setLanguage("Korean");
    await flush();
    expect(tr.t("New chat")).toBe("새 채팅");
    expect(tr.t("Not in the catalog")).toBe("Not in the catalog");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetcher).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalled();
  });

  it("asks the model for other languages in one batch, then keeps the answers", async () => {
    const storage = memoryStorage();
    const fetcher = vi.fn(async (texts: string[]) => texts.map((t) => (t === "Open {name}" ? "Ouvrir" : `«${t}»`)));
    const tr = new Translator({ fetcher, storage, builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    expect(tr.t("Settings")).toBe("Settings"); // English until the translation arrives
    expect(tr.t("Open {name}", { name: "x" })).toBe("Open x");
    expect(tr.busy).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(["Settings", "Open {name}"], "Occitan");
    expect(tr.t("Settings")).toBe("«Settings»");
    // A translation that lost its placeholder is not used.
    expect(tr.t("Open {name}", { name: "x" })).toBe("Open x");
    expect(tr.busy).toBe(false);

    // Saved on the device: another page load needs no model call.
    const again = new Translator({ fetcher, storage, builtIn: {}, delay: 1 });
    again.setLanguage("Occitan");
    expect(again.t("Settings")).toBe("«Settings»");
  });

  it("splits large batches and asks for each text only once", async () => {
    const fetcher = vi.fn(async (texts: string[]) => texts.map(() => null));
    const tr = new Translator({ fetcher, builtIn: {}, batch: 2, delay: 1 });
    tr.setLanguage("Occitan");
    for (const text of ["a", "b", "c", "a", "b"]) tr.t(text);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetcher.mock.calls.map(([texts]) => texts)).toEqual([["a", "b"], ["c"]]);
    tr.t("a");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("keeps English when the model fails, and drops answers for a language no longer shown", async () => {
    let answer: (value: (string | null)[]) => void = () => {};
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("model down"))
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const tr = new Translator({ fetcher, builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    tr.t("Settings");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(tr.t("Settings")).toBe("Settings");
    expect(tr.busy).toBe(false);

    tr.setLanguage("Breton");
    tr.t("Settings");
    await new Promise((resolve) => setTimeout(resolve, 5));
    tr.setLanguage("English");
    answer(["Arventennoù"]);
    await flush();
    expect(tr.t("Settings")).toBe("Settings");
  });
});

describe("interfaceLanguage", () => {
  it("follows the reply language, else the browser's", () => {
    expect(interfaceLanguage("Korean", () => "German")).toBe("Korean");
    expect(interfaceLanguage("tiếng việt", () => "German")).toBe("Vietnamese");
    expect(interfaceLanguage("Swiss German", () => "German")).toBe("Swiss German");
    expect(interfaceLanguage("", () => "German")).toBe("German");
  });
});

describe("Translator edge cases", () => {
  const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

  it("keeps each request under the character limit", async () => {
    const fetcher = vi.fn(async (texts: string[]) => texts.map(() => null));
    const tr = new Translator({ fetcher, builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    const long = (c: string) => c.repeat(2500);
    for (const text of [long("a"), long("b"), long("c")]) tr.t(text); // 7,500 characters in all
    await wait(20);
    expect(fetcher.mock.calls.map(([texts]) => texts.length)).toEqual([2, 1]);
  });

  it("tells listeners about changes, and stops after unsubscribing", async () => {
    const tr = new Translator({ builtIn: { Korean: async () => ({ Settings: "설정" }) } });
    const listener = vi.fn();
    const stop = tr.subscribe(listener);
    const before = tr.version;
    tr.setLanguage("Korean");
    await flush();
    expect(listener).toHaveBeenCalledTimes(2); // the language changed, then its catalog arrived
    expect(tr.version).toBe(before + 2);
    stop();
    tr.setLanguage("English");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("does nothing when the same language is picked again", () => {
    const tr = new Translator({ builtIn: {} });
    tr.setLanguage("Occitan");
    const version = tr.version;
    tr.setLanguage("Occitan");
    expect(tr.version).toBe(version);
  });

  it("shows English when a built-in catalog can't be loaded", async () => {
    const fetcher = vi.fn();
    const tr = new Translator({ fetcher, builtIn: { Korean: () => Promise.reject(new Error("offline")) } });
    tr.setLanguage("Korean");
    await flush();
    expect(tr.t("Settings")).toBe("Settings");
    await wait();
    expect(fetcher).not.toHaveBeenCalled(); // built-in languages never go to the model
  });

  it("drops a catalog that arrives after the language changed", async () => {
    let arrive: (c: Catalog) => void = () => {};
    const tr = new Translator({ builtIn: { Korean: () => new Promise((resolve) => (arrive = resolve)) } });
    tr.setLanguage("Korean");
    tr.setLanguage("English");
    arrive({ Settings: "설정" });
    await flush();
    expect(tr.language).toBe("English");
    expect(tr.t("Settings")).toBe("Settings");
  });

  it("ignores broken saved translations and survives storage that is full", async () => {
    const storage = {
      getItem: vi.fn(() => "[not an object"),
      setItem: vi.fn(() => {
        throw new Error("quota");
      }),
    };
    const fetcher = vi.fn(async (texts: string[]) => texts.map((text) => `~${text}`));
    const tr = new Translator({ fetcher, storage, builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    expect(tr.t("Settings")).toBe("Settings");
    await wait();
    expect(tr.t("Settings")).toBe("~Settings"); // shown for now, even though it couldn't be saved
    expect(storage.setItem).toHaveBeenCalledWith("assistant.interface.Occitan", expect.any(String));

    storage.getItem.mockReturnValue('["a list"]');
    const other = new Translator({ storage, builtIn: {} });
    other.setLanguage("Breton");
    expect(other.t("Settings")).toBe("Settings");
  });

  it("asks again for texts that failed once the language is picked again", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(["Reglatges"]);
    const tr = new Translator({ fetcher, builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    tr.t("Settings");
    await wait();
    tr.t("Settings"); // not asked again in this language
    await wait();
    expect(fetcher).toHaveBeenCalledTimes(1);
    tr.setLanguage("English");
    tr.setLanguage("Occitan");
    tr.t("Settings");
    await wait();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(tr.t("Settings")).toBe("Reglatges");
  });

  it("waits for a fetcher before asking, and doesn't ask for empty answers twice", async () => {
    const tr = new Translator({ builtIn: {}, delay: 1 });
    tr.setLanguage("Occitan");
    expect(tr.t("Settings")).toBe("Settings");
    expect(tr.busy).toBe(false); // nothing to ask with
    const fetcher = vi.fn(async () => [""]);
    tr.setFetcher(fetcher);
    tr.t("Help");
    await wait();
    expect(fetcher).toHaveBeenCalledWith(["Help"], "Occitan");
    expect(tr.t("Help")).toBe("Help"); // an empty answer is not a translation
  });

  it("fills placeholders in translated texts", async () => {
    const tr = new Translator({ builtIn: { French: async () => ({ "{count} files": "{count} fichiers" }) } });
    tr.setLanguage("French");
    await flush();
    expect(tr.t("{count} files", { count: 2 })).toBe("2 fichiers");
  });
});

describe("format", () => {
  it("fills a placeholder used twice and accepts zero", () => {
    expect(format("{n} of {n}", { n: 0 })).toBe("0 of 0");
    expect(format("{not a placeholder} {1x}", { "1x": "y" })).toBe("{not a placeholder} {1x}");
  });

  it("compares placeholders whatever their order", () => {
    expect(keepsPlaceholders("{a} to {b}", "{b} ← {a}")).toBe(true);
    expect(keepsPlaceholders("{a} {a}", "{a}")).toBe(false);
    expect(keepsPlaceholders("No placeholder", "Pas de {x}")).toBe(false);
  });
});
