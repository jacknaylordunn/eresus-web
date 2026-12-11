// Everything testers see that the public release doesn't: the beta strip, the welcome card, feedback (strip,
// shake, Settings) and the one-tap case rating. Only rendered when IS_BETA, so the public deploy shows none of it.
// To remove after the beta, delete this file and the <BetaLayer> and <BetaSettingsSection> lines in EresusApp.tsx.
// Matches iOS BetaKit.swift.
import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Sentry from "@sentry/react";
import { addDoc, collection, serverTimestamp, type Firestore } from "firebase/firestore";
import { Camera, MessageSquareText, Smartphone, X } from "lucide-react";
import Modal from "./Modal";
import { APP_VERSION, BUILD, IS_BETA, channelFields } from "@/lib/releaseChannel";

const WELCOME_KEY = "eresus_beta_welcome_seen";
const SHAKE_KEY = "eresus_beta_shake";
const RATING_EVENT = "eresus-beta-rate-case";

// What testers are asked to try. Edit freely between builds.
export const WHAT_TO_TEST = [
  "Run a full practice case from Start to the summary, using voice if you can.",
  "Check the CPR timer and prompts stay on time with the screen locked or the app in the background.",
  "Hand a case over to another phone with Transfer.",
  "Tell us anything that slowed you down, looked wrong or didn't match your guidelines.",
];

// ---- Feedback ----
type FeedbackKind = "problem" | "idea" | "good" | "rating";

interface FeedbackInput {
  db: Firestore;
  uid: string | null;
  kind: FeedbackKind;
  message: string;
  rating?: number;
  screenshot?: string | null;
  screen?: string;
}

const sendFeedback = async ({ db, uid, kind, message, rating, screenshot, screen }: FeedbackInput) => {
  await addDoc(collection(db, "betaFeedback"), {
    ...channelFields(),
    kind,
    message: message.slice(0, 4000),
    ...(rating !== undefined ? { rating } : {}),
    ...(screenshot ? { screenshot } : {}),
    screen: screen ?? null,
    userAgent: navigator.userAgent,
    uid,
    createdAt: serverTimestamp(),
  });
  if (Sentry.getClient()) {
    Sentry.captureFeedback({ message: message || `Rating ${rating}`, source: kind, tags: { kind, rating: rating ?? null } });
  }
};

// A small JPEG of the screen, or null when it can't be made small enough to store.
const captureScreen = async (): Promise<string | null> => {
  try {
    const { default: html2canvas } = await import("html2canvas");
    const canvas = await html2canvas(document.body, { scale: 0.5, logging: false, useCORS: true });
    const data = canvas.toDataURL("image/jpeg", 0.6);
    return data.length < 700_000 ? data : null;
  } catch {
    return null;
  }
};

// ---- Shake ----
// iOS Safari asks before sharing motion; other browsers don't have requestPermission.
type MotionWithPermission = { requestPermission?: () => Promise<"granted" | "denied"> };
const motionEvent = () => (window as unknown as { DeviceMotionEvent?: MotionWithPermission }).DeviceMotionEvent;
const motionPermissionNeeded = () => typeof motionEvent()?.requestPermission === "function";

// Must be called from a tap on iOS.
export const enableShake = async (): Promise<boolean> => {
  try {
    if (motionPermissionNeeded()) {
      const answer = await motionEvent()!.requestPermission!();
      if (answer !== "granted") return false;
    }
    localStorage.setItem(SHAKE_KEY, "on");
    window.dispatchEvent(new Event("eresus-beta-shake-changed"));
    return true;
  } catch {
    return false;
  }
};

export const disableShake = () => {
  localStorage.setItem(SHAKE_KEY, "off");
  window.dispatchEvent(new Event("eresus-beta-shake-changed"));
};

const useShakeSetting = () => {
  const read = () => localStorage.getItem(SHAKE_KEY) === "on";
  const [on, setOn] = useState(read);
  useEffect(() => {
    const update = () => setOn(read());
    window.addEventListener("eresus-beta-shake-changed", update);
    return () => window.removeEventListener("eresus-beta-shake-changed", update);
  }, []);
  return on;
};

// Three hard jolts inside a second. Exported for tests.
export const SHAKE_THRESHOLD = 22; // m/s², well above walking or a moving vehicle
export const isShake = (peaks: number[], now: number) => peaks.filter((t) => now - t < 1000).length >= 3;

const useShake = (enabled: boolean, onShake: () => void) => {
  const peaks = useRef<number[]>([]);
  const lastFired = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const handle = (e: DeviceMotionEvent) => {
      const a = e.acceleration;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const magnitude = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (magnitude < SHAKE_THRESHOLD) return;
      const now = Date.now();
      if (now - (peaks.current[peaks.current.length - 1] ?? 0) < 150) return; // same jolt
      peaks.current = [...peaks.current.filter((t) => now - t < 1000), now];
      if (isShake(peaks.current, now) && now - lastFired.current > 3000) {
        lastFired.current = now;
        peaks.current = [];
        onShake();
      }
    };
    window.addEventListener("devicemotion", handle);
    return () => window.removeEventListener("devicemotion", handle);
  }, [enabled, onShake]);
};

// ---- Feedback sheet ----
const KINDS: { kind: FeedbackKind; label: string }[] = [
  { kind: "problem", label: "Something's wrong" },
  { kind: "idea", label: "An idea" },
  { kind: "good", label: "Something good" },
];

const FeedbackSheet: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  db: Firestore;
  uid: string | null;
  screenshot: string | null;
  screen?: string;
  rating?: number;
}> = ({ isOpen, onClose, db, uid, screenshot, screen, rating }) => {
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [message, setMessage] = useState("");
  const [includeShot, setIncludeShot] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  useEffect(() => {
    if (isOpen) {
      setState("idle");
      setIncludeShot(false);
      setKind(rating !== undefined && rating >= 4 ? "good" : "problem");
    }
  }, [isOpen, rating]);

  const submit = async () => {
    setState("sending");
    try {
      await sendFeedback({ db, uid, kind, message, rating, screenshot: includeShot ? screenshot : null, screen });
      setState("sent");
      setMessage("");
      setTimeout(onClose, 900);
    } catch {
      setState("failed");
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Send feedback">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              onClick={() => setKind(k.kind)}
              className={`min-h-11 px-3 rounded-full text-sm font-medium border ${
                kind === k.kind
                  ? "bg-violet-600 text-white border-violet-600"
                  : "border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          placeholder="What happened, and what did you expect?"
          className="w-full p-3 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm"
        />
        <p className="text-xs text-gray-500 dark:text-gray-400">Please don't include anything that could identify a patient.</p>
        {screenshot && (
          <label className="flex items-start gap-3 text-sm text-gray-700 dark:text-gray-200">
            <input type="checkbox" checked={includeShot} onChange={(e) => setIncludeShot(e.target.checked)} className="mt-1 h-5 w-5" />
            <span>
              <span className="flex items-center gap-1 font-medium">
                <Camera size={16} /> Include a screenshot
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400">It can show the case log, so only include it for a practice case.</span>
            </span>
          </label>
        )}
        <button
          onClick={submit}
          disabled={state === "sending" || state === "sent" || (message.trim() === "" && rating === undefined)}
          className="w-full min-h-12 rounded-xl bg-violet-600 text-white font-semibold disabled:opacity-50"
        >
          {state === "sending" ? "Sending…" : state === "sent" ? "Thanks, sent" : "Send"}
        </button>
        {state === "failed" && <p className="text-sm text-tone-danger">That didn't send. Check you're online and try again.</p>}
      </div>
    </Modal>
  );
};

// ---- Welcome ----
export const BetaWelcome: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const shakeOn = useShakeSetting();
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="eResus Beta">
      <div className="space-y-4 text-sm text-gray-700 dark:text-gray-200">
        <p>
          Thanks for testing. This is a preview of eResus {APP_VERSION}, so some things may not work yet. Keep using your
          usual tools alongside it at a real arrest.
        </p>
        <p>
          Cases you run here stay in your logbook, marked Beta. They're never used for research, even if you're enrolled.
          Anonymous crash and timing reports are sent so we can fix problems.
        </p>
        <div>
          <p className="font-semibold mb-1">Worth trying</p>
          <ul className="list-disc pl-5 space-y-1">
            {WHAT_TO_TEST.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        {!shakeOn && (
          <button
            onClick={() => enableShake()}
            className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl border border-violet-600 text-violet-700 dark:text-violet-300 font-medium"
          >
            <Smartphone size={18} /> Shake to send feedback
          </button>
        )}
        <button onClick={onClose} className="w-full min-h-12 rounded-xl bg-violet-600 text-white font-semibold">
          Got it
        </button>
      </div>
    </Modal>
  );
};

// Ask for a rating after a case is saved.
export const requestCaseRating = () => {
  if (IS_BETA) window.dispatchEvent(new Event(RATING_EVENT));
};

// ---- The layer added to the app shell ----
export const BetaLayer: React.FC<{
  db: Firestore;
  uid: string | null;
  // No shake and no rating card while a case is running: CPR and a moving vehicle both shake the phone.
  caseRunning: boolean;
  // Another launch sheet (what's new, setup) goes first.
  holdWelcome: boolean;
  screen: string;
}> = ({ db, uid, caseRunning, holdWelcome, screen }) => {
  const [welcome, setWelcome] = useState(() => IS_BETA && !localStorage.getItem(WELCOME_KEY));
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [rating, setRating] = useState<number | undefined>(undefined);
  const [askRating, setAskRating] = useState(false);
  const shakeOn = useShakeSetting();

  const openFeedback = useCallback(async (withRating?: number) => {
    setRating(withRating);
    setScreenshot(await captureScreen());
    setFeedbackOpen(true);
  }, []);

  useShake(IS_BETA && shakeOn && !caseRunning && !feedbackOpen, () => openFeedback());

  useEffect(() => {
    const ask = () => setAskRating(true);
    window.addEventListener(RATING_EVENT, ask);
    const open = () => openFeedback();
    window.addEventListener("eresus-beta-open-feedback", open);
    const showWelcome = () => setWelcome(true);
    window.addEventListener("eresus-beta-show-welcome", showWelcome);
    return () => {
      window.removeEventListener(RATING_EVENT, ask);
      window.removeEventListener("eresus-beta-open-feedback", open);
      window.removeEventListener("eresus-beta-show-welcome", showWelcome);
    };
  }, [openFeedback]);

  if (!IS_BETA) return null;

  const rate = (stars: number) => {
    setAskRating(false);
    sendFeedback({ db, uid, kind: "rating", message: "", rating: stars, screen: "after case" }).catch(() => {});
    if (stars <= 3) openFeedback(stars);
  };

  return (
    <>
      {!caseRunning && askRating && (
        <div className="fixed left-3 right-3 bottom-20 z-30 mx-auto max-w-md rounded-2xl bg-white dark:bg-gray-800 shadow-2xl border border-violet-300 dark:border-violet-700 p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-gray-900 dark:text-white">How did eResus do on that case?</p>
            <button onClick={() => setAskRating(false)} aria-label="Not now" className="-m-2 p-2 min-h-11 min-w-11 text-gray-400">
              <X size={20} />
            </button>
          </div>
          <div className="mt-2 flex justify-between gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                onClick={() => rate(n)}
                aria-label={`${n} out of 5`}
                className="flex-1 min-h-11 rounded-lg border border-gray-300 dark:border-gray-600 text-lg font-semibold text-gray-800 dark:text-gray-100"
              >
                {n}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>Got in the way</span>
            <span>Really helped</span>
          </div>
        </div>
      )}
      <BetaWelcome
        // Never over the arrest screen: someone may open eResus at a real job and need Start straight away.
        isOpen={welcome && !caseRunning && !holdWelcome && screen !== "arrest" && screen !== "newborn"}
        onClose={() => {
          localStorage.setItem(WELCOME_KEY, BUILD);
          setWelcome(false);
        }}
      />
      <FeedbackSheet
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        db={db}
        uid={uid}
        screenshot={screenshot}
        screen={screen}
        rating={rating}
      />
    </>
  );
};

// The thin strip at the very top of the app. Tapping it opens feedback.
export const BetaStrip: React.FC = () => {
  if (!IS_BETA) return null;
  return (
    <button
      onClick={() => window.dispatchEvent(new Event("eresus-beta-open-feedback"))}
      className="w-full shrink-0 bg-violet-600 text-white text-[11px] leading-5 font-semibold tracking-wide flex items-center justify-center gap-1.5 pt-[env(safe-area-inset-top)]"
    >
      <span>eResus Beta {APP_VERSION}</span>
      <span className="opacity-70">· {BUILD}</span>
      <span className="opacity-90 flex items-center gap-1">
        · <MessageSquareText size={11} /> Feedback
      </span>
    </button>
  );
};

// The Beta card at the top of Settings.
export const BetaSettingsSection: React.FC = () => {
  const shakeOn = useShakeSetting();
  if (!IS_BETA) return null;
  return (
    <div className="p-4 bg-white dark:bg-gray-800 rounded-xl shadow-lg space-y-3 border border-violet-300 dark:border-violet-700">
      <h3 className="font-semibold text-violet-700 dark:text-violet-300">Beta</h3>
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Version {APP_VERSION}, build {BUILD}. Cases are marked Beta and never used for research.
      </p>
      <button
        onClick={() => window.dispatchEvent(new Event("eresus-beta-open-feedback"))}
        className="w-full min-h-11 rounded-xl bg-violet-600 text-white font-medium"
      >
        Send feedback
      </button>
      <button onClick={() => window.dispatchEvent(new Event("eresus-beta-show-welcome"))} className="w-full min-h-11 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 font-medium">
        What to test
      </button>
      <button
        onClick={() => (shakeOn ? disableShake() : enableShake())}
        className="w-full min-h-11 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 font-medium"
      >
        {shakeOn ? "Turn off shake to send feedback" : "Shake to send feedback"}
      </button>
    </div>
  );
};
