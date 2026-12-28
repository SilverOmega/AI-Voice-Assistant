import { createElement, Fragment, type ReactNode } from "react";
import { i18n } from "./i18n";

/**
 * A translated sentence with elements inside it, such as code or bold words:
 * rich("Set {setting} in .env", { setting: <code>STT_MODEL</code> }).
 * Translators move the {placeholders} to where their language puts them.
 */
export function rich(text: string, parts: Record<string, ReactNode>): ReactNode {
  const pieces = i18n.t(text).split(/\{([A-Za-z]\w*)\}/);
  // split() with a group alternates text and placeholder names.
  const children = pieces.map((piece, i) => (i % 2 === 0 ? piece : piece in parts ? parts[piece] : `{${piece}}`));
  return createElement(Fragment, null, ...children);
}
