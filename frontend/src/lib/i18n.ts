/**
 * The app's own words (buttons, labels, messages) in the chosen language.
 *
 * Texts are written in English in the code and wrapped in `t("…")`; the English text is the key.
 * A few common languages have a built-in catalog in `locales/`. Any other language is translated
 * by the active model the first time its texts show, a batch at a time, and kept on the device.
 * Until a translation arrives, or if the model can't help, the English text shows.
 */

export type Catalog = Record<string, string>;
export type Vars = Record<string, string | number>;
/** Translations in order, null where the model gave none. */
export type InterfaceFetcher = (texts: string[], target: string) => Promise<(string | null)[]>;
type Loader = () => Promise<Catalog>;

/** Languages with a hand-written catalog, by the English name used in the language list. */
export const BUILT_IN: Record<string, Loader> = {
  Korean: () => import("./locales/ko").then((m) => m.default),
  Vietnamese: () => import("./locales/vi").then((m) => m.default),
  Japanese: () => import("./locales/ja").then((m) => m.default),
  "Chinese (Simplified)": () => import("./locales/zh").then((m) => m.default),
  Spanish: () => import("./locales/es").then((m) => m.default),
  French: () => import("./locales/fr").then((m) => m.default),
  German: () => import("./locales/de").then((m) => m.default),
};

export const SOURCE_LANGUAGE = "English";
const STORE_PREFIX = "assistant.interface.";
const MAX_BATCH_CHARS = 6000;

/** "{count} files" with count = 3 -> "3 files". Unknown names stay as they are. */
export function format(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{([A-Za-z]\w*)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

const placeholders = (text: string) => (text.match(/\{[A-Za-z]\w*\}/g) ?? []).sort().join(" ");

/** A translation is usable when it keeps every {placeholder} of the English text. */
export function keepsPlaceholders(source: string, translation: string): boolean {
  return placeholders(source) === placeholders(translation);
}

interface Options {
  fetcher?: InterfaceFetcher;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  builtIn?: Record<string, Loader>;
  /** Texts per model request (the server takes up to 60). */
  batch?: number;
  /** How long to gather texts that show together before asking the model. */
  delay?: number;
}

export class Translator {
  private _language = SOURCE_LANGUAGE;
  private catalog: Catalog = {};
  private fromCatalog = false;
  /** Waiting for the model, and asked already (answered or not) in this language. */
  private queue = new Set<string>();
  private asked = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private _version = 0;
  private listeners = new Set<() => void>();
  private opts: Required<Omit<Options, "fetcher" | "storage">> & Pick<Options, "fetcher" | "storage">;

  constructor(options: Options = {}) {
    this.opts = { builtIn: BUILT_IN, batch: 60, delay: 120, ...options };
  }

  get language(): string {
    return this._language;
  }
  get version(): number {
    return this._version;
  }
  /** The model is translating texts that show in English for now. */
  get busy(): boolean {
    return this.running || this.queue.size > 0;
  }

  setFetcher(fetcher: InterfaceFetcher) {
    this.opts.fetcher = fetcher;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private changed() {
    this._version++;
    for (const listener of this.listeners) listener();
  }

  setLanguage(language: string) {
    if (language === this._language) return;
    this._language = language;
    this.catalog = {};
    this.queue.clear();
    this.asked.clear();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const loader = this.opts.builtIn[language];
    this.fromCatalog = Boolean(loader);
    if (loader) {
      loader().then(
        (catalog) => {
          if (this._language !== language) return;
          this.catalog = catalog;
          this.changed();
        },
        () => {}, // the English texts stay
      );
    } else if (language !== SOURCE_LANGUAGE) {
      this.catalog = this.load(language);
    }
    this.changed();
  }

  /** `text` (English, the key) in the current language, with {placeholders} filled in. */
  t = (text: string, vars?: Vars): string => {
    if (this._language === SOURCE_LANGUAGE) return format(text, vars);
    const translated = this.catalog[text];
    if (translated) return format(translated, vars);
    if (!this.fromCatalog && this.opts.fetcher && !this.asked.has(text)) this.enqueue(text);
    return format(text, vars);
  };

  private enqueue(text: string) {
    this.asked.add(text);
    this.queue.add(text);
    // Called while rendering: never update listeners from here, only later.
    if (!this.timer && !this.running) this.timer = setTimeout(() => void this.flush(), this.opts.delay);
  }

  private async flush() {
    this.timer = null;
    const fetcher = this.opts.fetcher;
    if (this.running || !fetcher || this.queue.size === 0) return;
    const language = this._language;
    const texts: string[] = [];
    let chars = 0;
    for (const text of this.queue) {
      if (texts.length >= this.opts.batch || (texts.length > 0 && chars + text.length > MAX_BATCH_CHARS)) break;
      texts.push(text);
      chars += text.length;
    }
    for (const text of texts) this.queue.delete(text);
    this.running = true;
    this.changed();
    try {
      const result = await fetcher(texts, language);
      if (this._language === language) {
        texts.forEach((text, i) => {
          const value = result[i];
          if (value && keepsPlaceholders(text, value)) this.catalog[text] = value;
        });
        this.save(language);
      }
    } catch {
      // The model is busy or unreachable: these stay in English until the language is picked again.
    } finally {
      this.running = false;
      if (this._language === language && this.queue.size > 0) {
        this.timer = setTimeout(() => void this.flush(), this.opts.delay);
      }
      this.changed();
    }
  }

  private load(language: string): Catalog {
    try {
      const saved = JSON.parse(this.opts.storage?.getItem(STORE_PREFIX + language) ?? "{}");
      return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    } catch {
      return {};
    }
  }

  private save(language: string) {
    try {
      this.opts.storage?.setItem(STORE_PREFIX + language, JSON.stringify(this.catalog));
    } catch {
      /* storage full or unavailable: translated again next time */
    }
  }
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The one translator the app uses. */
export const i18n = new Translator({ storage: browserStorage() });

/** Translate a text. Components call `useT()` instead, so they show a new language right away. */
export const t = i18n.t;

/** The app's language code for dates and numbers ("ko"); undefined = the browser's. */
export function appLocale(): string | undefined {
  return (typeof document !== "undefined" && document.documentElement.lang) || undefined;
}

/** Marks a text kept in a list or table for translation where it shows: `t(item.label)`. */
export const tk = (text: string) => text;
