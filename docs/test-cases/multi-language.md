# Test cases: language button and app translation

What's covered: the language button (文A) next to the model picker in the message box. It sets the language the assistant replies in, and the language of the app's own buttons, menus and messages.

The automated tests are listed at the end. The cases below cover what those tests can't: clicking through the real app in a browser.

## Before you start

- Run the app (`docker compose up -d --build`, then open http://localhost:8088, or `scripts\dev.ps1` and http://localhost:5173) with a model that's running.
- Start from a clean state for each section: open the browser's developer tools → Application → Local storage, and delete `assistant.language` and every `assistant.interface.*` key. Then reload.
- Built-in languages: Korean, Vietnamese, Japanese, Chinese (Simplified), Spanish, French, German. Every other language is translated by the model.

## 1. The button and the list

| ID | Steps | Expected |
|----|-------|----------|
| LM-01 | Look at the message box toolbar. | A 文A button shows next to the model picker, reading "Auto" in grey. |
| LM-02 | Click the button. | A list opens above it: a search box, "Auto" with a ✓, then every language with its own name on the right (e.g. "Korean 한국어"). On a computer the search box has the cursor. |
| LM-03 | Type `viet` in the search. | Only Vietnamese is listed. "Auto" is hidden while searching. |
| LM-04 | Type `tieng viet`, then `日本`, then `deutsch`. | Vietnamese, Japanese and German are found: case and accents don't matter, and own names work. |
| LM-05 | Type `Tagalog`, then press Enter. | Tagalog is listed and Enter picks it. |
| LM-06 | Type `Swiss German`. | The list shows "Use “Swiss German”". Clicking it picks that language. The button shows "Swiss German". |
| LM-07 | Type `Klingon 2`. | Nothing to pick, and a hint asks for letters only. |
| LM-08 | Open the list, then click elsewhere on the page. Open it again and press Esc. | The list closes both times without changing the language. |
| LM-09 | Pick Korean, then open the list again. | Korean has the ✓ and is scrolled into view. The search is empty again. |
| LM-10 | Pick "Swiss German" (LM-06), then open the list again. | "Swiss German" shows at the bottom with a ✓. |
| LM-11 | Send a message. While the reply is coming, hover over and click the button. | The button is faded and can't be clicked. The hover text says to change the language when the reply is done. The same goes while dictating or drafting a task. |
| LM-12 | On a phone (or a narrow window), open the list. | The list fits on screen, and the keyboard doesn't pop up by itself. Only the 文A icon shows on the button (no name). |

## 2. Built-in languages

| ID | Steps | Expected |
|----|-------|----------|
| BI-01 | Pick Korean. | Right away, with no wait: sidebar ("새 채팅"), message box, model picker, voice bar and the button itself ("한국어", in indigo) are in Korean. |
| BI-02 | Open Settings, the notification bell, the Plugins screen, the rates dashboard, Translate on a message, and the task (+) menu. | All their labels, buttons and hints are in Korean. |
| BI-03 | Hover over buttons in the sidebar and the message box. | Hover texts are in Korean. |
| BI-04 | Look at times in the sidebar and the notification feed ("5 minutes ago"). | Times and dates use Korean wording and format. |
| BI-05 | Send "hello". | The assistant replies in Korean. |
| BI-06 | Reload the page. | The app opens in Korean straight away, with no flash of English. |
| BI-07 | Sign out, or open the app from another device on the LAN (https://…:8443) after picking Korean there. | The sign-in screen is in Korean too. |
| BI-08 | Repeat BI-01 for Vietnamese, Japanese, Chinese (Simplified), Spanish, French and German. | Each one switches the whole app immediately. |
| BI-09 | With developer tools → Network open, pick Korean. | A small `ko-….js` file loads, and there is no request to `/chat/api/translate/interface`. |
| BI-10 | Look at a sentence with a command or bold word in it (Settings → Models: "Pull new ones with `ollama pull …`"). | The command keeps its code style and sits where Korean grammar puts it. |

## 3. Languages translated by the model

| ID | Steps | Expected |
|----|-------|----------|
| MT-01 | Pick Italian. | The app shows English for a moment and the 文A icon pulses. The note at the bottom of the list says the app is being translated. Within a few seconds the texts change to Italian and the pulsing stops. |
| MT-02 | Watch developer tools → Network during MT-01. | A few POSTs to `/chat/api/translate/interface` go out one after another (at most 60 texts each), not one per text. |
| MT-03 | Open Settings and other screens not yet seen in Italian. | Each shows in English briefly, then in Italian. |
| MT-04 | Reload the page. | Italian shows straight away and no translation request is made (saved under `assistant.interface.Italian`). |
| MT-05 | On a second device, pick Italian. | It's translated quickly: the server already has the texts and doesn't ask the model again. |
| MT-06 | Look for texts with names or numbers in them ("Remove {name}", file counts). | Each one is either in Italian with the right name or number filled in, or still in English. You should never see a raw `{name}` or a missing value. |
| MT-07 | Stop the model (e.g. stop Ollama), clear `assistant.interface.Italian`, reload and pick Italian. | The app stays in English and keeps working. The icon stops pulsing. No error pop-up. |
| MT-08 | Start the model again, then pick another language and Italian again. | Translation is tried again and works. |
| MT-09 | Pick Italian, then switch to Korean before the pulsing stops. | The app ends up in Korean. No Italian text appears later. |
| MT-10 | Switch the model in the model picker, clear `assistant.interface.Italian`, and pick Italian. | The new model translates the texts (a new request is sent). |

## 4. Auto and switching back

| ID | Steps | Expected |
|----|-------|----------|
| AU-01 | Set the browser language to German, then pick "Auto". | The app shows in German. The button reads "Auto", in grey. |
| AU-02 | In Auto, write to the assistant in Vietnamese. | It replies in Vietnamese, while the app stays in the browser's language. |
| AU-03 | Pick English. | Everything is English again, immediately. |
| AU-04 | Set the browser language to one with no catalog (e.g. Dutch) and pick "Auto". | The app is translated by the model, as in MT-01. |
| AU-05 | Change the reply language in Settings → Language instead of the button. | The button and the app's language change to match. |

## 5. What stays as it is

| ID | Steps | Expected |
|----|-------|----------|
| NT-01 | In Korean, look at existing chat titles, your messages and the assistant's old replies. | They are unchanged. Only a chat still called "New chat" shows as "새 채팅". |
| NT-02 | Cause a server message (e.g. stop the model and send a message). | The error text from the server may be in English. The app's own buttons around it are in Korean. |
| NT-03 | Look at the status lines at the bottom of the sidebar (speech model, wake word). | Model names and details stay as the server reports them. |
| NT-04 | Open the rates dashboard in Korean. | Words are in Korean. Numbers keep the Vietnamese format (e.g. 25.450). |

## Automated tests

Run everything with `scripts\test.ps1`, or just these:

```powershell
cd frontend
npx vitest run src/lib/i18n.test.ts src/lib/rich.test.ts src/lib/languages.test.ts src/lib/api.test.ts src/hooks/useLanguage.test.ts src/components/LanguageMenu.test.ts
cd ..\services\chat
..\..\.venv\Scripts\python.exe -m pytest tests/test_interface_translation.py tests/test_translate.py -q
```

| File | What it checks |
|------|----------------|
| `frontend/src/lib/i18n.test.ts` | Every text in the code is in all seven catalogs, with the same placeholders, and no catalog has leftovers. The translator: English passthrough, built-in catalogs never go to the model, batching (60 texts / 6,000 characters), asking once per text, saving and reloading, broken or full storage, model failures, late answers for a language no longer shown, subscribe/unsubscribe. |
| `frontend/src/lib/rich.test.ts` | Elements placed where the translation puts them, escaping, missing parts. |
| `frontend/src/lib/languages.test.ts` | Searching by English name, own name or code, ignoring case and accents, prefix matches first. Browser language mapping. |
| `frontend/src/hooks/useLanguage.test.ts` | The interface language from the reply language (own names, blank = browser), the page's `lang`, reading the saved choice safely. |
| `frontend/src/components/LanguageMenu.test.ts` | The button: Auto / own name / typed name, colours, disabled state, its own texts translated. |
| `frontend/src/lib/api.test.ts` | The request sent to `/chat/api/translate/interface` and how errors come back. |
| `services/chat/tests/test_interface_translation.py` | The prompt, schema and placeholder check, answers in order with unusable ones as null, token cap, request validation, caching per language and per model, unusable answers not cached, 502 on model errors, a rejected key notifies, nothing saved to chat history. |
| `services/chat/tests/test_translate.py` | The endpoint end to end with batching, caching and validation, next to the message translation tests. |
