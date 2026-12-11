// Error and performance reporting for tester builds. Off in the public release (see releaseChannel.ts).
//
// What is sent: crashes and errors (Sentry, when VITE_SENTRY_DSN is set), and one anonymous summary per case:
// counts, timings and timer health. Never event wording, anything heard by voice, patient details or
// clock times. Matches iOS Telemetry.swift.
import * as Sentry from "@sentry/react";
import { addDoc, collection, serverTimestamp, type Firestore } from "firebase/firestore";
import { APP_VERSION, BUILD, IS_BETA, RELEASE_CHANNEL, channelFields } from "./releaseChannel";
import { commandToCheck } from "./voiceToCheck";

// Sentry project eresus-web (EU data region). A DSN is public by design: it only lets the app send events.
// VITE_SENTRY_DSN in the deploy's environment overrides it.
const DSN =
  (import.meta.env.VITE_SENTRY_DSN as string | undefined) ||
  "https://0e4acb814c2471e971176f2835ed796b@o4512584947400704.ingest.de.sentry.io/4512584955068496";

export const telemetryEnabled = IS_BETA;
let sentryStarted = false;

// Words from the arrest log can reach error messages; anything that looks like log wording is cut.
const scrub = (text: string | undefined): string | undefined =>
  text === undefined ? undefined : text.length > 300 ? `${text.slice(0, 300)}…` : text;

export const initTelemetry = () => {
  if (!telemetryEnabled) return;
  watchTimerHealth();
  watchLongTasks();
  window.addEventListener("error", () => case_.errors++);
  window.addEventListener("unhandledrejection", () => case_.errors++);

  if (!DSN || sentryStarted) return;
  sentryStarted = true;
  Sentry.init({
    dsn: DSN,
    environment: RELEASE_CHANNEL,
    release: `eresus-web@${APP_VERSION}+${BUILD}`,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.2,
    beforeBreadcrumb(crumb) {
      // Console lines and typed input can hold log wording or transcripts.
      if (crumb.category === "console" || crumb.category === "ui.input") return null;
      return crumb;
    },
    beforeSend(event) {
      delete event.user;
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
      }
      event.message = scrub(event.message);
      event.exception?.values?.forEach((v) => (v.value = scrub(v.value)));
      return event;
    },
  });
  Sentry.setTag("platform", "web");
  Sentry.setTag("standalone", String(window.matchMedia("(display-mode: standalone)").matches));
};

// ---- Timer health ----
// A tick due every second that fires late means the screen timer and prompts were late too.
interface CaseStats {
  active: boolean;
  startedAt: number;
  recovered: boolean;
  maxTickLateMs: number;
  lateTicks: number; // more than 1 s late while the page was visible
  hiddenMs: number;
  longTasks: number;
  errors: number;
}

const freshCase = (): CaseStats => ({
  active: false,
  startedAt: 0,
  recovered: false,
  maxTickLateMs: 0,
  lateTicks: 0,
  hiddenMs: 0,
  longTasks: 0,
  errors: 0,
});

let case_ = freshCase();

const watchTimerHealth = () => {
  let last = performance.now();
  let hiddenSince: number | null = null;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenSince = performance.now();
    else if (hiddenSince !== null) {
      if (case_.active) case_.hiddenMs += performance.now() - hiddenSince;
      hiddenSince = null;
    }
  });
  setInterval(() => {
    const now = performance.now();
    const late = now - last - 1000;
    last = now;
    if (!case_.active || document.hidden) return;
    if (late > case_.maxTickLateMs) case_.maxTickLateMs = late;
    if (late > 1000) case_.lateTicks++;
  }, 1000);
};

const watchLongTasks = () => {
  try {
    new PerformanceObserver((list) => {
      if (case_.active) case_.longTasks += list.getEntries().length;
    }).observe({ type: "longtask", buffered: false });
  } catch {
    // Safari has no long task timing.
  }
};

// ---- Per case ----
export const caseStarted = (recovered = false) => {
  if (!telemetryEnabled) return;
  case_ = { ...freshCase(), active: true, startedAt: Date.now(), recovered };
  if (sentryStarted) Sentry.metrics.count("case.started", 1, { attributes: { recovered } });
};

interface CaseEnd {
  db: Firestore;
  uid: string | null;
  outcome: string;
  durationSeconds: number;
  events: { message: string; type: string }[];
  saved: boolean;
}

// Only counts leave the device. Exported for tests.
export const caseSummary = (end: Omit<CaseEnd, "db" | "uid">, stats: CaseStats = case_) => {
  const byType: Record<string, number> = {};
  let voiceEntries = 0;
  let voiceToCheck = 0;
  for (const e of end.events) {
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    if (commandToCheck(e.message) !== null) voiceToCheck++;
    else if (e.message.includes("(voice)")) voiceEntries++;
  }
  return {
    ...channelFields(),
    outcome: end.outcome,
    durationSeconds: Math.round(end.durationSeconds),
    saved: end.saved,
    recovered: stats.recovered,
    eventCount: end.events.length,
    eventsByType: byType,
    voiceEntries,
    voiceToCheck,
    maxTickLateMs: Math.round(stats.maxTickLateMs),
    lateTicks: stats.lateTicks,
    hiddenSeconds: Math.round(stats.hiddenMs / 1000),
    longTasks: stats.longTasks,
    errors: stats.errors,
    standalone: typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches === true,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
  };
};

export const caseEnded = async (end: CaseEnd) => {
  if (!telemetryEnabled || !case_.active) return;
  const summary = caseSummary(end);
  case_ = freshCase();
  if (sentryStarted) {
    const attributes = { outcome: end.outcome, saved: end.saved };
    Sentry.metrics.count("case.ended", 1, { attributes });
    Sentry.metrics.distribution("case.max_tick_late_ms", summary.maxTickLateMs);
    Sentry.metrics.count("case.voice_entries", summary.voiceEntries);
    Sentry.metrics.count("case.voice_to_check", summary.voiceToCheck);
  }
  try {
    await addDoc(collection(end.db, "betaTelemetry"), { ...summary, uid: end.uid, createdAt: serverTimestamp() });
  } catch (e) {
    console.warn("Beta telemetry not sent", e);
  }
};

export const reportError = (error: unknown, where: string) => {
  if (!telemetryEnabled) return;
  case_.errors++;
  if (sentryStarted) Sentry.captureException(error, { tags: { where } });
};
