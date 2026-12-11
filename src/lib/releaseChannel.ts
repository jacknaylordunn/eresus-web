// Which build this is: the public release or a tester preview.
//
// Everything beta-only (badge, welcome card, feedback, telemetry, research pause) checks IS_BETA, so a
// public deploy needs no code change: it isn't on a preview host, so it's the release.
// To force a channel on any host, set VITE_RELEASE_CHANNEL to "beta" or "release" in the deploy's environment.
// Matches iOS ReleaseChannel.swift.

export type ReleaseChannel = "beta" | "release";

export const APP_VERSION = "1.3";

// Netlify sets COMMIT_REF at build time; vite.config.ts passes it in. "dev" when built locally.
export const BUILD: string = (import.meta.env.VITE_BUILD_ID as string | undefined) || "dev";

export const channelForHost = (hostname: string): ReleaseChannel => {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return "beta";
  // Netlify deploy previews (deploy-preview-1--eresus.netlify.app) and branch deploys (branch--eresus.netlify.app).
  if (host.endsWith(".netlify.app") && host.includes("--")) return "beta";
  // Lovable previews.
  if (host.includes("id-preview--") || host.endsWith("lovableproject.com")) return "beta";
  return "release";
};

const forced = (import.meta.env.VITE_RELEASE_CHANNEL as string | undefined)?.toLowerCase();

export const RELEASE_CHANNEL: ReleaseChannel =
  forced === "beta" || forced === "release"
    ? forced
    : typeof window === "undefined"
      ? "release"
      : channelForHost(window.location.hostname);

export const IS_BETA = RELEASE_CHANNEL === "beta";

// Added to every saved log, in both channels, so research can always tell them apart.
export const channelFields = () => ({
  channel: RELEASE_CHANNEL,
  appVersion: APP_VERSION,
  build: BUILD,
  platform: "web" as const,
});

// True for a log that must never be used for research.
// 1.3 tester builds sent timingVersion before channel existed; every later build sends channel.
// Shared rule: iOS, the PWA and the research portal all use it.
export const isBetaRecord = (data: Record<string, unknown> | null | undefined): boolean => {
  if (!data) return false;
  if (data.channel === "beta") return true;
  if (data.channel === undefined || data.channel === null) return data.timingVersion !== undefined && data.timingVersion !== null;
  return false;
};
