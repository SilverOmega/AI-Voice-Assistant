import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../lib/i18n";
import { LanguageMenu } from "./LanguageMenu";

// The button as it first shows (the list opens on a click, covered by the manual test cases).
const render = (value: string, disabled = false) =>
  renderToStaticMarkup(createElement(LanguageMenu, { value, onChange: vi.fn(), disabled }));

async function showIn(language: string, probe: string) {
  i18n.setLanguage(language);
  for (let i = 0; i < 50 && i18n.t(probe) === probe; i++) await new Promise((r) => setTimeout(r, 10));
}

afterEach(() => i18n.setLanguage("English"));

describe("LanguageMenu button", () => {
  it("shows Auto in grey when no language is chosen", () => {
    const out = render("");
    expect(out).toContain(">Auto</span>");
    expect(out).toContain('aria-label="Language: The language you write or speak in"');
    expect(out).toContain("text-slate-400");
    expect(out).not.toContain("text-indigo-600");
  });

  it("shows a listed language by its own name, marked as that language", () => {
    const out = render("Korean");
    expect(out).toContain('lang="ko"');
    expect(out).toContain(">한국어</span>");
    expect(out).toContain('aria-label="Language: Korean · 한국어"');
    expect(out).toContain("text-indigo-600");
  });

  it("shows a language typed by hand as it was typed", () => {
    const out = render("Swiss German");
    expect(out).toContain(">Swiss German</span>");
    expect(out).toContain('aria-label="Language: Swiss German"');
  });

  it("starts closed and can be turned off while a reply is coming", () => {
    expect(render("")).toContain('aria-expanded="false"');
    expect(render("")).not.toContain('role="menu"');
    const out = render("", true);
    expect(out).toMatch(/<button[^>]* disabled=""/);
    expect(out).toContain('title="Change the language when the reply is done"');
    expect(render("")).toContain('title="Language: The language you write or speak in. Click to change."');
  });

  it("is itself translated into the app's language", async () => {
    await showIn("Korean", "Auto");
    expect(render("")).toContain(">자동</span>");
    expect(render("")).toContain('aria-label="언어: 내가 쓰거나 말하는 언어"');
    expect(render("", true)).toContain('title="답변이 끝난 후에 언어를 바꾸세요"');
  });

  it("does not pulse while nothing is being translated", () => {
    expect(render("")).not.toContain("animate-pulse");
  });
});
