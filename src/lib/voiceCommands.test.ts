// Runs the shared phrases in docs/fixtures/voice-commands.json, which the iOS app's tests also use.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { afterWakeWord, interpretVoice, isConfirmation, parseVoiceCommand, saysDose, saysShockDelivered, suggestionFor } from "./voiceCommands";

const cases: { heard: string; expected: unknown }[] = JSON.parse(
  readFileSync(new URL("../../docs/fixtures/voice-commands.json", import.meta.url), "utf8"),
);

describe("voice command parser", () => {
  it.each(cases)('"$heard"', ({ heard, expected }) => {
    expect(parseVoiceCommand(heard)).toEqual(expected);
  });
});

describe("wake words", () => {
  it("returns what follows the wake word", () => {
    expect(afterWakeWord("Scribe, adrenaline 1 mg", "scribe")).toBe("adrenaline 1 mg");
  });

  it("ignores speech without the wake word", () => {
    expect(afterWakeWord("adrenaline 1 mg", "scribe")).toBeNull();
  });
});

describe("mishearings of the wake word", () => {
  it("takes describe as Scribe only before a whole command", () => {
    expect(afterWakeWord("Describe adrenaline given", "scribe")).toBe("adrenaline given");
    expect(afterWakeWord("Subscribe shock given", "scribe")).toBe("shock given");
    expect(afterWakeWord("describe what happened", "scribe")).toBeNull();
    expect(afterWakeWord("can you describe adrenaline given", "scribe")).toBeNull();
  });
});

describe("a shock with no rhythm logged", () => {
  it.each(["Shock given", "shock delivered 200 joules", "delivered a shock", "shocked once", "defibrillated"])("%s is delivered", (heard) => {
    expect(saysShockDelivered(heard)).toBe(true);
  });
  it.each(["shock", "patient looks shocked", "he was shocked by CFR", "shot given", "shock 200 joules", "next shock to be given", "shock will be delivered",
    "going to shock adrenaline given", "needs to be shocked", "clinically shocked", "still looks a bit shocked", "CFR shocked him before we arrived", "defibrillated before eResus", "no shock given"])(
    "%s isn't",
    (heard) => {
      expect(saysShockDelivered(heard)).toBe(false);
    },
  );
});

describe("the recogniser's other readings", () => {
  it("uses one when the best has no command", () => {
    const result = interpretVoice(["the moderator given", "amiodarone given", "amiodarone given"]);
    expect(result.takenAs).toBe("amiodarone given");
    expect(result.parse.actions).toEqual([{ type: "drug", drug: "amiodarone", dose: null }]);
  });
  it.each([
    [["something given", "amiodarone given", "adrenaline given"]], // they disagree
    [["something given", "adrenaline 1 mg given", "adrenaline given"]], // doses differ
    [["give a drennan", "given adrenaline"]], // an instruction
    [["not a drennan", "adrenaline"]],
    [["risky", "ROSC"]], // ROSC changes the whole screen
    [["something", "undo"]],
    [["another line in", "adrenaline in"]],
    [["something", "entitled 4.2"]], // a guess on a guess
  ])("ignores %j", (candidates) => {
    expect(interpretVoice(candidates).takenAs).toBeNull();
    expect(interpretVoice(candidates).parse.actions).toEqual([]);
  });
  it("never overrides a command in the best reading", () => {
    expect(interpretVoice(["adrenaline given", "amiodarone given"]).parse.actions).toEqual([{ type: "drug", drug: "adrenaline", dose: null }]);
  });
});

describe("a dose's unit", () => {
  it("is only taken as said when it was", () => {
    expect(saysDose("50 mg", "adrenaline 50")).toBe(false);
    expect(saysDose("50 mcg", "adrenaline 50 micrograms given")).toBe(true);
  });
});

describe("did you mean", () => {
  it.each([
    ["a me the wrong given", "amiodarone given"],
    ["a meal run 300 mg given", "amiodarone 300 mg given"],
    ["rock Romanian 100 mg given", "rocuronium 100 mg given"],
    ["now Alex 400 µg given", "naloxone 400 mcg given"],
    ["patient is risk", "ROSC"],
  ])("%s", (heard, expected) => {
    expect(suggestionFor([heard])).toBe(expected);
  });
  it.each([
    "adrenaline given", "aspirin 300 mg given", "metaraminol given", "handover given", "the oxygen given", "morning given",
    "casual 600 µg given", "give a me the wrong", "not a me the wrong given", "a me the wrong", "something else given", "medicine given", "training given",
  ])("%s isn't offered as anything", (heard) => {
    expect(suggestionFor([heard])).toBeNull();
  });
  it("knows a yes", () => {
    expect(isConfirmation("Yes.")).toBe(true);
    expect(isConfirmation("yes but not yet")).toBe(false);
    expect(isConfirmation("no")).toBe(false);
  });
});
