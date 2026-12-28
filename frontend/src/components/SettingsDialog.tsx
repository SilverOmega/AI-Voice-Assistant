import { useEffect, useState } from "react";
import { api, auth as authApi } from "../lib/api";
import { announceConfig } from "../lib/models";
import { useT, type LanguagePrefs } from "../hooks/useLanguage";
import { tk } from "../lib/i18n";
import { rich } from "../lib/rich";
import { PETS, type PetKind } from "../hooks/usePet";
import type { AuthStatus, AutomationInfo, ChannelPrefs, ChatConfig, NotificationSettings, ProviderName, VoicePrefs } from "../lib/types";
import { XIcon } from "./icons";
import { LanguagePicker } from "./Translate";

interface Props {
  open: boolean;
  onClose: () => void;
  prefs: VoicePrefs;
  onPrefs: (changes: Partial<VoicePrefs>) => void;
  auth: AuthStatus | null;
  onSignedOut: () => void;
  pet: PetKind;
  onPet: (pet: PetKind) => void;
  language: LanguagePrefs;
  onLanguage: (changes: Partial<LanguagePrefs>) => void;
  /** The sidebar is docked on wide screens: open next to it instead of on the right. */
  docked: boolean;
}

const PROVIDER_LABELS: Record<ProviderName, string> = {
  ollama: tk("Ollama (local)"),
  anthropic: tk("Claude (Anthropic API key)"),
  claude_cli: tk("Claude (your subscription, via Claude Code)"),
  echo: tk("Echo (offline test)"),
};

// Notification categories come from the chat service (notifications.py) and show translated.
tk("Sign-ins");
tk("A new browser or phone opens the assistant, a device signs in, or a wrong passcode is entered");
tk("Rejected keys and tokens");
tk("Claude's API key, the Gmail app password or the mail server login is refused");
tk("Tasks to review");
tk("A drafted email or task waits for your approval");
tk("Task results");
tk("An approved task is done, or failed");
tk("Photo limit");
tk("More pictures than one message can carry");
tk("Token limit");
tk("A reply is cut off at the output token limit");

export function SettingsDialog({
  open,
  onClose,
  prefs,
  onPrefs,
  auth,
  onSignedOut,
  pet,
  onPet,
  language,
  onLanguage,
  docked,
}: Props) {
  const t = useT();
  const [config, setConfig] = useState<ChatConfig | null>(null);
  const [draft, setDraft] = useState({ provider: "ollama" as ProviderName, model: "", system_prompt: "", temperature: 0.7 });
  const [models, setModels] = useState<string[]>([]);
  const [wakeModels, setWakeModels] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [automation, setAutomation] = useState<AutomationInfo | null>(null);
  const [phoneTest, setPhoneTest] = useState<string | null>(null);
  const [notify, setNotify] = useState<NotificationSettings | null>(null);
  const [access, setAccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    api
      .getConfig()
      .then((c) => {
        setConfig(c);
        setDraft({ provider: c.provider, model: c.model, system_prompt: c.system_prompt, temperature: c.temperature });
      })
      .catch((e) => setStatus(t("Could not load chat settings: {message}", { message: e.message })));
    api.listModels().then((m) => setModels(m.models)).catch(() => setModels([]));
    api.wakeModels().then((m) => setWakeModels(m.models)).catch(() => setWakeModels([]));
    api.automationInfo().then(setAutomation, () => setAutomation(null));
    api.notificationSettings().then(setNotify, () => setNotify(null));
    setPhoneTest(null);
    setAccess(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const testPhone = async () => {
    setPhoneTest(t("Sending…"));
    try {
      const { errors } = await api.testNotification();
      setPhoneTest(errors.length ? errors.join(" ") : t("Sent. Check your phone."));
    } catch (err) {
      setPhoneTest((err as Error).message);
    }
  };

  const setChannel = async (id: string, prefs: ChannelPrefs) => {
    setNotify((n) => n && { ...n, categories: n.categories.map((c) => (c.id === id ? { ...c, ...prefs } : c)) });
    try {
      setNotify(await api.updateNotificationSettings({ [id]: prefs }));
    } catch (err) {
      setStatus(t("Could not save notification settings: {message}", { message: (err as Error).message }));
    }
  };

  const signOut = async () => {
    await authApi.logout().catch(() => {});
    onSignedOut();
  };

  const signOutOthers = async () => {
    if (!confirm(t("Sign out every other phone, tablet and computer? They'll need the passcode again."))) return;
    try {
      await authApi.signOutOthers();
      setAccess(t("Done. Every other device needs the passcode again."));
    } catch (err) {
      setAccess((err as Error).message);
    }
  };

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const providerChanged = draft.provider !== config?.provider;
      const updated = await api.updateConfig({
        provider: draft.provider,
        // Switching provider with an untouched model name -> let the server pick its default.
        ...(providerChanged && draft.model === config?.model ? {} : { model: draft.model }),
        system_prompt: draft.system_prompt,
        temperature: draft.temperature,
      });
      setConfig(updated);
      announceConfig(updated);
      setDraft((d) => ({ ...d, model: updated.model }));
      setStatus(`${t("Saved.")} ${updated.provider_status[updated.provider] ?? ""}`);
      api.listModels().then((m) => setModels(m.models)).catch(() => setModels([]));
    } catch (e) {
      setStatus(t("Save failed: {message}", { message: (e as Error).message }));
    } finally {
      setSaving(false);
    }
  };

  const field = "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";

  return (
    <div
      className={`fixed inset-0 z-40 flex justify-end bg-black/40 ${docked ? "md:left-72 md:justify-start" : ""}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Settings")}
        className={`flex h-full w-full max-w-md flex-col bg-white shadow-xl dark:bg-slate-900 ${
          docked ? "md:border-r md:border-slate-200 dark:md:border-slate-800" : ""
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4 dark:border-slate-800">
          <h2 className="font-semibold">{t("Settings")}</h2>
          <button onClick={onClose} aria-label={t("Close settings")} className="-mr-1 rounded p-2 hover:bg-slate-100 dark:hover:bg-slate-800">
            <XIcon />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Language model")}</h3>
            <label className="block text-sm">
              {t("Provider")}
              <select
                className={field}
                value={draft.provider}
                onChange={(e) => setDraft({ ...draft, provider: e.target.value as ProviderName })}
              >
                {(config?.available_providers ?? ["ollama", "anthropic", "claude_cli", "echo"]).map((p) => (
                  <option key={p} value={p}>
                    {t(PROVIDER_LABELS[p])}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              {t("Model")}
              <input
                className={field}
                list="model-options"
                value={draft.model}
                placeholder={t("provider default")}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              />
              <datalist id="model-options">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              {draft.provider === "ollama" && (
                <span className="mt-1 block text-xs text-slate-500">
                  {rich("Pulled models appear as suggestions. Pull new ones with {command}.", {
                    command: <code>ollama pull &lt;name&gt;</code>,
                  })}
                </span>
              )}
            </label>
            <label className="block text-sm">
              {t("System prompt")}
              <textarea
                className={`${field} h-32 resize-y`}
                value={draft.system_prompt}
                onChange={(e) => setDraft({ ...draft, system_prompt: e.target.value })}
              />
            </label>
            {draft.provider !== "anthropic" && draft.provider !== "claude_cli" && (
              <label className="block text-sm">
                {t("Temperature: {value}", { value: draft.temperature.toFixed(1) })}
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={draft.temperature}
                  onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                  className="mt-1 w-full accent-indigo-600"
                />
              </label>
            )}
            <div className="flex items-center gap-3">
              <button
                onClick={save}
                disabled={saving}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {saving ? t("Saving…") : t("Save model settings")}
              </button>
              {status && <p className="text-xs text-slate-600 dark:text-slate-400">{status}</p>}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Language")}</h3>
            <label className="block text-sm">
              {t("The assistant replies in")}
              <LanguagePicker
                className={field}
                value={language.reply}
                autoLabel={t("The language you write or speak in")}
                onChange={(reply) => onLanguage({ reply })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {rich(
                  "Also the language of the app's buttons and menus. For typed and spoken chats on this device. Talking in a language other than English needs a multilingual speech model: set {setting} (or {small}) in {file}.",
                  { setting: <code>STT_MODEL=base</code>, small: <code>small</code>, file: <code>.env</code> },
                )}
              </span>
            </label>
            <label className="block text-sm">
              {t("Translate messages into")}
              <LanguagePicker
                className={field}
                value={language.translateTo}
                onChange={(translateTo) => onLanguage({ translateTo })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {rich(
                  "Following someone else's chat? Press {translate} under a message, or select any text in the conversation, to read it in this language.",
                  { translate: <strong>{t("Translate")}</strong> },
                )}
              </span>
            </label>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Voice")}</h3>
            <Toggle
              label={t("Speak replies aloud")}
              checked={prefs.speakReplies}
              onChange={(v) => onPrefs({ speakReplies: v })}
            />
            <Toggle
              label={t("Allow interrupting the assistant by talking (barge-in)")}
              hint={t("Best with headphones; with speakers the assistant may hear itself.")}
              checked={prefs.bargeIn}
              onChange={(v) => onPrefs({ bargeIn: v })}
            />
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Pet")}</h3>
            <label className="block text-sm">
              {t("Pet")}
              <select className={field} value={pet} onChange={(e) => onPet(e.target.value as PetKind)}>
                {PETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {t(p.label)}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-slate-500">
                {t(
                  "Sits next to the chat. It falls asleep while the assistant is offline; then point at it (or tap it) to hear it snore.",
                )}
              </span>
            </label>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Wake word")}</h3>
            <label className="block text-sm">
              {t("Wake phrase")}
              <select className={field} value={prefs.wakeModel} onChange={(e) => onPrefs({ wakeModel: e.target.value })}>
                {(wakeModels.length ? wakeModels : [prefs.wakeModel]).map((m) => (
                  <option key={m} value={m}>
                    {m.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              {t("Sensitivity threshold: {value}", { value: prefs.wakeThreshold.toFixed(2) })}
              <input
                type="range"
                min={0.2}
                max={0.9}
                step={0.05}
                value={prefs.wakeThreshold}
                onChange={(e) => onPrefs({ wakeThreshold: Number(e.target.value) })}
                className="mt-1 w-full accent-indigo-600"
              />
              <span className="block text-xs text-slate-500">{t("Lower = triggers more easily (more false wakes).")}</span>
            </label>
            <label className="block text-sm">
              {t("Follow-up window: {seconds}s", { seconds: prefs.followUpSeconds })}
              <input
                type="range"
                min={3}
                max={30}
                step={1}
                value={prefs.followUpSeconds}
                onChange={(e) => onPrefs({ followUpSeconds: Number(e.target.value) })}
                className="mt-1 w-full accent-indigo-600"
              />
              <span className="block text-xs text-slate-500">
                {t("How long to keep listening for a follow-up before waiting for the wake word again.")}
              </span>
            </label>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Notifications")}</h3>
            <p className="text-xs text-slate-500">
              {rich(
                "Every notification is kept under the bell. {browser} also pops it up in open tabs (and on the desktop when the tab is in the background); {phone} sends it to your phone.",
                { browser: <strong>{t("Browser")}</strong>, phone: <strong>{t("Phone")}</strong> },
              )}
            </p>
            {notify && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th className="pb-1 text-left font-medium">{t("When")}</th>
                    <th className="w-16 pb-1 font-medium">{t("Browser")}</th>
                    <th className="w-16 pb-1 font-medium">{t("Phone")}</th>
                  </tr>
                </thead>
                <tbody>
                  {notify.categories.map((c) => (
                    <tr key={c.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1.5 pr-2">
                        {t(c.label)}
                        <span className="block text-xs text-slate-500">{t(c.description)}</span>
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          aria-label={t("{category} in the browser", { category: t(c.label) })}
                          checked={c.web}
                          onChange={(e) => void setChannel(c.id, { web: e.target.checked, phone: c.phone })}
                          className="accent-indigo-600"
                        />
                      </td>
                      <td className="text-center">
                        <input
                          type="checkbox"
                          aria-label={t("{category} on the phone", { category: t(c.label) })}
                          checked={c.phone}
                          disabled={notify.phone_channels.length === 0}
                          onChange={(e) => void setChannel(c.id, { web: c.web, phone: e.target.checked })}
                          className="accent-indigo-600 disabled:opacity-40"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {automation?.notify_channels.length ? (
              <>
                <p className="text-sm">
                  {rich("Phone notifications go to: {channels}.", {
                    channels: <strong>{automation.notify_channels.join(", ")}</strong>,
                  })}
                  {automation.notify_remind_minutes > 0 &&
                    ` ${t("A task still waiting for review after {minutes} minutes gets one more reminder.", {
                      minutes: automation.notify_remind_minutes,
                    })}`}
                </p>
                <p className="text-xs text-slate-500">
                  {t("They only inform you. Approving still happens here, so nothing is sent from your phone.")}
                </p>
                <div className="flex items-center gap-3">
                  <button
                    onClick={testPhone}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    {t("Send test notification")}
                  </button>
                  {phoneTest && <span className="text-sm text-slate-600 dark:text-slate-400">{phoneTest}</span>}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {rich(
                  "Phone is off. For free push notifications, install the ntfy app and set {topic} in {file}; for text messages, set {phone} and the Twilio settings. Then restart. See the README.",
                  { topic: <code>NTFY_TOPIC</code>, file: <code>.env</code>, phone: <code>NOTIFY_PHONE</code> },
                )}
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Phones and tablets")}</h3>
            <DeviceAccess auth={auth} onSignOut={signOut} onSignOutOthers={signOutOthers} />
            {access && <p className="text-sm text-slate-600 dark:text-slate-400">{access}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}

function Toggle(props: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="mt-0.5 accent-indigo-600"
      />
      <span>
        {props.label}
        {props.hint && <span className="block text-xs text-slate-500">{props.hint}</span>}
      </span>
    </label>
  );
}

function DeviceAccess(props: { auth: AuthStatus | null; onSignOut: () => void; onSignOutOthers: () => void }) {
  const { auth } = props;
  const t = useT();
  const button =
    "rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800";
  if (!auth) return <p className="text-sm text-slate-500">{t("Can't check right now.")}</p>;
  if (auth.remote) {
    return (
      <>
        <p className="text-sm">{t("This device is signed in with the passcode.")}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={props.onSignOut} className={button}>
            {t("Sign out")}
          </button>
          <button onClick={props.onSignOutOthers} className={button}>
            {t("Sign out all other devices")}
          </button>
        </div>
      </>
    );
  }
  if (!auth.configured) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400">
        {rich(
          "Off: the assistant only opens on this computer. To use it on an iPhone, iPad or Android phone, run {script} (it sets {passcode} and the address in {file}), then restart. See the README.",
          { script: <code>scripts\lan.ps1</code>, passcode: <code>APP_PASSCODE</code>, file: <code>.env</code> },
        )}
      </p>
    );
  }
  const url = auth.app_url || `https://<${t("this computer's IP")}>:8443`;
  return (
    <>
      <p className="text-sm">
        {rich(
          "On a phone, tablet or another computer on the same Wi-Fi, open {address} and enter the passcode ({passcode} in {file}).",
          {
            address: auth.app_url ? <strong className="break-all">{url}</strong> : <code>{url}</code>,
            passcode: <code>APP_PASSCODE</code>,
            file: <code>.env</code>,
          },
        )}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>
          {rich(
            "The first visit warns about the certificate. Install {certificate} on the device to trust it; the README has the steps for iPhone, iPad and Android.",
            { certificate: <code className="break-all">{url}/ca.crt</code> },
          )}
        </li>
        <li>
          {t(
            "To keep it on the home screen: Share, then “Add to Home Screen” in Safari; or the menu, then “Add to Home screen” (or “Install app”) in Chrome and Samsung Internet.",
          )}
        </li>
      </ul>
      <button onClick={props.onSignOutOthers} className={button}>
        {t("Sign out all other devices")}
      </button>
    </>
  );
}
