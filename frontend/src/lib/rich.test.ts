import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "./i18n";
import { rich } from "./rich";

const html = (node: ReturnType<typeof rich>) => renderToStaticMarkup(createElement("p", null, node));
const code = createElement("code", null, "ollama pull llama3.2");

/** Switch the app's translator to a built-in language and wait for its catalog. */
async function showIn(language: string, probe: string) {
  i18n.setLanguage(language);
  for (let i = 0; i < 50 && i18n.t(probe) === probe; i++) await new Promise((r) => setTimeout(r, 10));
}

afterEach(() => i18n.setLanguage("English"));

describe("rich", () => {
  it("puts elements where the placeholders are", () => {
    expect(html(rich("No models found. Pull one with {command}.", { command: code }))).toBe(
      "<p>No models found. Pull one with <code>ollama pull llama3.2</code>.</p>",
    );
  });

  it("follows the word order of the translation", async () => {
    await showIn("Korean", "Auto");
    expect(html(rich("No models found. Pull one with {command}.", { command: code }))).toBe(
      "<p>모델이 없어요. <code>ollama pull llama3.2</code>(으)로 하나 받으세요.</p>",
    );
  });

  it("escapes the text around elements", () => {
    // The sentence is text, never markup, even if a translation had < or & in it.
    expect(html(rich("Use <b> & {x}", { x: "y" }))).toBe("<p>Use &lt;b&gt; &amp; y</p>");
  });

  it("keeps a placeholder it has no element for, and accepts plain values", () => {
    expect(html(rich("{a} and {b}", { a: 3 }))).toBe("<p>3 and {b}</p>");
    expect(html(rich("No placeholders here", {}))).toBe("<p>No placeholders here</p>");
  });

  it("can use the same element twice and an element at either end", () => {
    const b = createElement("b", null, "x");
    expect(html(rich("{x} then {x}", { x: b }))).toBe("<p><b>x</b> then <b>x</b></p>");
  });
});
