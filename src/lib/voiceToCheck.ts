// "Did you mean…?" answers can wait. Anything probably said but not sure enough to log goes into the log at once as
// an entry to check, at the moment it was said, so it survives a reload, a transfer, reset and the logbook. It's
// answered from the banner, by saying yes or no, in the summary, or later in the logbook. Wording must match iOS.
import { ADRENALINE_AFTER_ROSC, drugEntry, type LoggedEntry } from "./repeatCheck";
import { parseVoiceCommand } from "./voiceCommands";

const START = "To check (voice): heard “";
const MIDDLE = "”, was that “";
const END = "”?";

export const voiceToCheckMessage = (heard: string, command: string): string => START + heard + MIDDLE + command + END;

export const commandToCheck = (message: string): string | null => {
  if (!message.startsWith(START)) return null;
  const from = message.lastIndexOf(MIDDLE);
  const until = message.lastIndexOf(END);
  return from >= 0 && from + MIDDLE.length <= until ? message.slice(from + MIDDLE.length, until) : null;
};

export const heardToCheck = (message: string): string | null =>
  commandToCheck(message) === null ? null : message.slice(START.length, message.lastIndexOf(MIDDLE));

// Oldest first, so they're read in the order they were said.
export const voiceToCheck = <E extends LoggedEntry>(events: E[]): E[] =>
  events.filter((e) => commandToCheck(e.message) !== null).sort((a, b) => a.timestamp - b.timestamp);

// What a confirmed command is, as the log names it. Only drugs and ROSC are ever offered.
export const drugToCheck = (command: string): { name: string; dose: string | null } | null => {
  const action = parseVoiceCommand(command).actions[0];
  if (action?.type === "drug") return { name: action.drug.charAt(0).toUpperCase() + action.drug.slice(1), dose: action.dose };
  return action?.type === "otherDrug" ? { name: action.drug, dose: action.dose } : null;
};

export const isROSCToCheck = (command: string): boolean => parseVoiceCommand(command).actions[0]?.type === "rosc";

// The same drug logged by hand around then is probably the same dose.
export const alreadyLogged = <E extends LoggedEntry & { type?: string }>(entry: E, events: E[]): E | undefined => {
  const name = drugToCheck(commandToCheck(entry.message) ?? "")?.name;
  if (!name) return undefined;
  return events.find((e) => e !== entry && (e.type === undefined || e.type === "drug") && e.message.startsWith(name) && Math.abs(e.timestamp - entry.timestamp) <= 180);
};

const isROSCEntry = (e: LoggedEntry) => e.message.includes("(ROSC)");
const isReArrest = (e: LoggedEntry) => e.message.startsWith("Patient Re-Arrested");

// Whether the patient had ROSC at that moment. A re-arrest ends it, though the first ROSC time is kept.
export const hadROSC = (time: number, events: LoggedEntry[]): boolean => {
  const changes = events.filter((e) => e.timestamp <= time && (isROSCEntry(e) || isReArrest(e))).sort((a, b) => a.timestamp - b.timestamp);
  return changes.length > 0 && isROSCEntry(changes[changes.length - 1]);
};

// Resuscitation plainly went on after it, or it was a while ago: ROSC then mustn't change what's happening now.
export const isStaleROSC = (entry: LoggedEntry, events: (LoggedEntry & { type?: string })[], now: number): boolean =>
  now - entry.timestamp > 60 ||
  events.some(
    (e) =>
      e.timestamp > entry.timestamp && (["shock", "analysis", "rhythm", "cpr"].includes(e.type ?? "") || isReArrest(e) || isROSCEntry(e)),
  );

export const LATER_ROSC = "ROSC at this time, confirmed later (voice)";

// Answered from the logbook, after the case. Null removes the entry.
export const resolvedInLogbook = (
  entry: LoggedEntry,
  accepted: boolean,
  events: (LoggedEntry & { type?: string })[],
): { message: string; isDrug: boolean; counts: "adrenaline" | "amiodarone" | null; rosc: boolean } | null => {
  const command = commandToCheck(entry.message);
  if (!accepted || command === null) return null;
  if (isROSCToCheck(command)) {
    const wentOn = isStaleROSC(entry, events, entry.timestamp);
    return {
      message: wentOn ? LATER_ROSC : "Return of Spontaneous Circulation (ROSC) (voice)",
      isDrug: false,
      counts: null,
      rosc: !wentOn,
    };
  }
  const drug = drugToCheck(command);
  if (!drug) return null;
  const afterROSC = drug.name === "Adrenaline" && hadROSC(entry.timestamp, events);
  return {
    message: `${drugEntry(afterROSC ? ADRENALINE_AFTER_ROSC : drug.name, drug.dose)} (voice)`,
    isDrug: true,
    counts: drug.name === "Adrenaline" && !afterROSC ? "adrenaline" : drug.name === "Amiodarone" ? "amiodarone" : null,
    rosc: false,
  };
};
