import { describe, expect, it } from "vitest";
import { alreadyLogged, commandToCheck, heardToCheck, LATER_ROSC, resolvedInLogbook, voiceToCheck, voiceToCheckMessage } from "./voiceToCheck";

const entry = (timestamp: number, heard: string, command: string) => ({ timestamp, message: voiceToCheckMessage(heard, command) });

const roscAt600 = [{ timestamp: 600, message: "Return of Spontaneous Circulation (ROSC)" }];

describe("voice entries to check", () => {
  it("keep what was heard", () => {
    const { message } = entry(0, "a “meal” the wrong given", "amiodarone 300 mg given");
    // The same words as iOS, so a transferred case can be answered on either.
    expect(message).toBe("To check (voice): heard “a “meal” the wrong given”, was that “amiodarone 300 mg given”?");
    expect(heardToCheck(message)).toBe("a “meal” the wrong given");
    expect(commandToCheck(message)).toBe("amiodarone 300 mg given");
    expect(commandToCheck("Amiodarone 300 mg given, dose 1 (voice)")).toBeNull();
  });

  it("are read in the order they were said", () => {
    const events = [entry(200, "b", "naloxone given"), { timestamp: 150, message: "Adrenaline given" }, entry(100, "a", "ROSC")];
    expect(voiceToCheck(events).map((e) => e.timestamp)).toEqual([100, 200]);
  });

  it("say when the same drug was logged by hand", () => {
    const e = entry(100, "a", "amiodarone given");
    const logged = { timestamp: 160, message: "Amiodarone given, dose 1" };
    expect(alreadyLogged(e, [logged, e])).toBe(logged);
    expect(alreadyLogged(e, [{ timestamp: 400, message: "Amiodarone given, dose 1" }, e])).toBeUndefined();
  });

  it("are answered in the logbook", () => {
    expect(resolvedInLogbook(entry(100, "a", "amiodarone 300 mg given"), true, roscAt600)).toMatchObject({
      message: "Amiodarone 300 mg given (voice)",
      counts: "amiodarone",
    });
    expect(resolvedInLogbook(entry(700, "c", "adrenaline given"), true, roscAt600)).toMatchObject({
      message: "Adrenaline (after ROSC) given (voice)",
      counts: null,
    });
    expect(resolvedInLogbook(entry(100, "b", "naloxone given"), false, [])).toBeNull();
    expect(resolvedInLogbook(entry(100, "r", "ROSC"), true, [])?.rosc).toBe(true);
  });

  it("count adrenaline after a re-arrest as an arrest dose", () => {
    const events = [...roscAt600, { timestamp: 800, message: "Patient Re-Arrested" }];
    expect(resolvedInLogbook(entry(900, "c", "adrenaline given"), true, events)?.counts).toBe("adrenaline");
  });

  it("don't make a ROSC the outcome when resuscitation went on", () => {
    const events = [{ timestamp: 130, message: "Shock 2 Delivered", type: "shock" }];
    expect(resolvedInLogbook(entry(100, "r", "ROSC"), true, events)).toMatchObject({ rosc: false, message: LATER_ROSC });
  });
});
