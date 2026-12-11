import { describe, expect, it } from "vitest";
import { channelForHost, isBetaRecord } from "./releaseChannel";
import { caseSummary } from "./telemetry";
import { isShake } from "@/components/BetaKit";
import { voiceToCheckMessage } from "./voiceToCheck";

describe("release channel", () => {
  it("treats Netlify previews, branch deploys and local builds as beta", () => {
    expect(channelForHost("deploy-preview-1--eresus.netlify.app")).toBe("beta");
    expect(channelForHost("v1-3-timing-fixes--eresus.netlify.app")).toBe("beta");
    expect(channelForHost("localhost")).toBe("beta");
  });

  it("treats the public site as the release", () => {
    expect(channelForHost("eresus.netlify.app")).toBe("release");
    expect(channelForHost("eresus.co.uk")).toBe("release");
    expect(channelForHost("app.aegismedicalsolutions.co.uk")).toBe("release");
  });
});

describe("beta records", () => {
  it("flags logs a tester build marked", () => {
    expect(isBetaRecord({ channel: "beta", timingVersion: 3 })).toBe(true);
  });

  it("flags 1.3 tester logs from before the channel field existed", () => {
    expect(isBetaRecord({ timingVersion: 3 })).toBe(true);
    expect(isBetaRecord({ timingVersion: 2 })).toBe(true);
  });

  it("keeps release logs, old and new", () => {
    expect(isBetaRecord({ channel: "release", timingVersion: 3 })).toBe(false);
    expect(isBetaRecord({ finalOutcome: "ROSC" })).toBe(false);
    expect(isBetaRecord(null)).toBe(false);
  });
});

describe("case summary", () => {
  const stats = {
    active: true,
    startedAt: 0,
    recovered: false,
    maxTickLateMs: 120.4,
    lateTicks: 0,
    hiddenMs: 4000,
    longTasks: 2,
    errors: 0,
  };

  it("sends counts only, never what was logged or heard", () => {
    const heard = voiceToCheckMessage("give john smith adrenaline", "adrenaline 1mg");
    const summary = caseSummary(
      {
        outcome: "ROSC",
        durationSeconds: 612.6,
        saved: true,
        events: [
          { message: "Adrenaline 1mg (voice)", type: "drug" },
          { message: "Shock 1 delivered", type: "shock" },
          { message: heard, type: "status" },
        ],
      },
      stats,
    );
    expect(summary.voiceEntries).toBe(1);
    expect(summary.voiceToCheck).toBe(1);
    expect(summary.eventsByType).toEqual({ drug: 1, shock: 1, status: 1 });
    expect(summary.durationSeconds).toBe(613);
    expect(summary.hiddenSeconds).toBe(4);
    expect(JSON.stringify(summary)).not.toMatch(/john|smith|Adrenaline 1mg|Shock 1/i);
  });
});

describe("shake", () => {
  it("needs three jolts inside a second", () => {
    expect(isShake([0, 300, 600], 700)).toBe(true);
    expect(isShake([0, 300], 400)).toBe(false);
    expect(isShake([0, 600, 1300], 1400)).toBe(false);
  });
});
