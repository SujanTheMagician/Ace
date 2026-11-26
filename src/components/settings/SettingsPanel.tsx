import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CloseIcon } from "../ui/Icons";
import { useAuthStore, type ProviderId } from "../../state/authStore";
import { useChatStore } from "../../state/chatStore";
import { useUiStore } from "../../state/uiStore";
import { useUpdateStore } from "../../state/updateStore";
import {
  SHORTCUT_LABELS,
  shortcutLabel,
  useWindowStore,
  type ShortcutAction,
  type ToggleShortcut,
} from "../../state/windowStore";

const PROVIDER_LABEL: Record<ProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
};

// Modifier-only key codes we ignore while capturing — a shortcut needs a
// non-modifier key to land on.
const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
]);

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-semibold uppercase tracking-wider text-white/35">
      {children}
    </span>
  );
}

function ShortcutRecorder({ action }: { action: ShortcutAction }) {
  const combo = useWindowStore((s) => s.shortcuts[action]);
  const applyShortcut = useWindowStore((s) => s.applyShortcut);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startCapture = () => {
    setError(null);
    setCapturing(true);

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.code === "Escape") {
        cleanup();
        return;
      }
      if (MODIFIER_CODES.has(e.code)) return;

      const next: ToggleShortcut = {
        ctrl: e.ctrlKey,
        shift: e.shiftKey,
        alt: e.altKey,
        meta: e.metaKey,
        code: e.code,
      };
      cleanup();
      applyShortcut(action, next).catch((err) => setError(String(err)));
    };

    const cleanup = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      setCapturing(false);
    };

    window.addEventListener("keydown", onKeyDown, true);
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-white/70">{SHORTCUT_LABELS[action]}</span>
      <div className="flex flex-col items-end gap-0.5">
        <button
          type="button"
          onClick={startCapture}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium tabular-nums transition ${
            capturing
              ? "border-[color:var(--accent)] text-[color:var(--accent)]"
              : "border-white/12 text-white/80 hover:border-white/25"
          }`}
        >
          {capturing ? "Press keys… (Esc)" : shortcutLabel(combo)}
        </button>
        {error ? <span className="max-w-[180px] text-right text-[10px] text-red-400">{error}</span> : null}
      </div>
    </div>
  );
}

function ShortcutsSection() {
  const actions: ShortcutAction[] = ["toggle", "click_through", "screenshot"];
  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <SectionLabel>Keyboard shortcuts</SectionLabel>
      {actions.map((action) => (
        <ShortcutRecorder key={action} action={action} />
      ))}
    </div>
  );
}

function UpdateSection() {
  const { status, version, error, checkForUpdate, installUpdate } = useUpdateStore();

  return (
    <div className="flex flex-col gap-1.5 border-t border-white/10 pt-3">
      <SectionLabel>Updates</SectionLabel>
      <div className="flex items-center gap-2">
        {status === "available" ? (
          <button
            type="button"
            onClick={() => installUpdate()}
            className="rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-medium text-black transition hover:opacity-90"
          >
            Install {version} &amp; restart
          </button>
        ) : (
          <button
            type="button"
            onClick={() => checkForUpdate(true)}
            disabled={status === "checking" || status === "downloading"}
            className="rounded-lg border border-white/12 px-2.5 py-1.5 text-xs text-white/80 transition enabled:hover:border-white/25 disabled:opacity-50"
          >
            {status === "checking" ? "Checking…" : "Check for updates"}
          </button>
        )}
        <span className="text-[10px] text-white/40">
          {status === "uptodate"
            ? "You're on the latest version."
            : status === "downloading"
              ? "Downloading…"
              : status === "error" && error
                ? "Check failed."
                : ""}
        </span>
      </div>
    </div>
  );
}

function LocalChatsManager() {
  const localConversations = useChatStore((s) => s.localConversations);
  const deleteLocalConversations = useChatStore((s) => s.deleteLocalConversations);
  const clearLocalConversations = useChatStore((s) => s.clearLocalConversations);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmAll, setConfirmAll] = useState(false);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const deleteSelected = () => {
    deleteLocalConversations([...selected]);
    setSelected(new Set());
  };

  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
      <div className="flex items-center justify-between">
        <SectionLabel>Local chats</SectionLabel>
        <span className="text-[10px] tabular-nums text-white/40">{localConversations.length} saved</span>
      </div>

      {localConversations.length === 0 ? (
        <p className="text-[11px] text-white/35">Chats you have on this device show up here.</p>
      ) : (
        <>
          <div className="max-h-40 overflow-y-auto rounded-lg border border-white/10">
            {localConversations.map((c) => (
              <label
                key={c.id}
                className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-xs text-white/75 transition hover:bg-white/[0.05]"
              >
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                  className="h-3.5 w-3.5 shrink-0 accent-[color:var(--accent)]"
                />
                <span className="w-8 shrink-0 text-[9px] uppercase tracking-wide text-white/30">
                  {c.provider === "anthropic" ? "ANTH" : "GPT"}
                </span>
                <span className="min-w-0 flex-1 truncate" title={c.title}>
                  {c.title}
                </span>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={deleteSelected}
              disabled={selected.size === 0}
              className="rounded-lg border border-white/12 px-2.5 py-1.5 text-xs text-white/80 transition enabled:hover:border-white/25 disabled:opacity-35"
            >
              Delete selected{selected.size > 0 ? ` (${selected.size})` : ""}
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmAll) {
                  clearLocalConversations();
                  setSelected(new Set());
                  setConfirmAll(false);
                } else {
                  setConfirmAll(true);
                }
              }}
              onBlur={() => setConfirmAll(false)}
              className={`ml-auto rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                confirmAll
                  ? "bg-red-500/90 text-white hover:bg-red-500"
                  : "border border-red-400/25 text-red-300/90 hover:border-red-400/50"
              }`}
            >
              {confirmAll ? "Confirm delete all" : "Delete all"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function SettingsPanel() {
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const opacity = useWindowStore((s) => s.opacity);
  const setOpacity = useWindowStore((s) => s.setOpacity);
  const captureHidden = useWindowStore((s) => s.captureHidden);
  const setCaptureHidden = useWindowStore((s) => s.setCaptureHidden);
  const clickThrough = useWindowStore((s) => s.clickThrough);
  const setClickThrough = useWindowStore((s) => s.setClickThrough);
  const remoteSyncEnabled = useChatStore((s) => s.remoteSyncEnabled);
  const toggleRemoteSync = useChatStore((s) => s.toggleRemoteSync);
  const providers = useAuthStore((s) => s.providers);
  const signOut = useAuthStore((s) => s.signOut);

  const connected = (Object.keys(providers) as ProviderId[]).filter(
    (id) => providers[id].available
  );

  // Esc closes the panel from anywhere — no need to scroll up to the X.
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSettings();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, closeSettings]);

  return (
    <AnimatePresence>
      {settingsOpen ? (
        <>
          <motion.div
            className="absolute inset-0 z-10 bg-black/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeSettings}
          />
          <motion.div
            className="absolute bottom-3 left-3 right-3 z-20 max-h-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-white/10 bg-neutral-950/95 p-4 shadow-2xl backdrop-blur-xl"
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Settings</h2>
              <div className="flex items-center gap-1.5">
                <kbd className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] font-medium text-white/40">
                  Esc
                </kbd>
                <button
                  type="button"
                  onClick={closeSettings}
                  aria-label="Close settings"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-white/40 transition hover:bg-white/10 hover:text-white"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <SectionLabel>Window opacity</SectionLabel>
                  <span className="text-[10px] tabular-nums text-white/40">
                    {Math.round(opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.01}
                  value={opacity}
                  onChange={(e) => setOpacity(Number(e.target.value))}
                  className="h-1 w-full accent-[color:var(--accent)]"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-white/90">Hide from screen capture</span>
                  <span className="text-[10px] text-white/40">
                    Invisible in screenshots and shares, off the taskbar — open from the tray
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={captureHidden}
                  onChange={(e) => setCaptureHidden(e.target.checked)}
                  className="h-4 w-4 accent-[color:var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-xs font-medium text-white/90">Click-through mode</span>
                  <span className="text-[10px] text-white/40">
                    Mouse passes through to what's behind — restore with the tray or Ctrl+Shift+X
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={clickThrough}
                  onChange={(e) => setClickThrough(e.target.checked)}
                  className="h-4 w-4 accent-[color:var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between">
                <div className="flex flex-col pr-2">
                  <span className="text-xs font-medium text-white/90">
                    Save chats to my account
                  </span>
                  <span className="text-[10px] text-white/40">
                    Replies write back into your real claude.ai / chatgpt.com history via
                    your account. Uses the provider's own model (not Ace's model pick);
                    text only, no attachments. ChatGPT may occasionally block this with a
                    CAPTCHA.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={remoteSyncEnabled}
                  onChange={toggleRemoteSync}
                  className="h-4 w-4 accent-[color:var(--accent)]"
                />
              </label>

              <ShortcutsSection />

              <LocalChatsManager />

              <UpdateSection />

              {connected.length > 0 ? (
                <div className="flex flex-col gap-2 border-t border-white/10 pt-3">
                  <SectionLabel>Account</SectionLabel>
                  {connected.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => signOut(id)}
                      className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.06]"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="text-[10px] font-medium uppercase tracking-wide text-white/45">
                          {PROVIDER_LABEL[id]}
                        </span>
                        <span className="truncate text-xs text-white/80" title={providers[id].detail}>
                          {providers[id].detail ?? "Connected"}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-white/40 transition group-hover:text-white/70">
                        Sign out →
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              <button
                type="button"
                onClick={closeSettings}
                className="mt-1 w-full rounded-lg border border-white/12 py-2 text-xs font-medium text-white/75 transition hover:border-white/25 hover:text-white"
              >
                Done
              </button>
            </div>
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  );
}
