// Clinical lists and log-derived state shared by the arrest screens. Matches Models.swift and
// ArrestViewModel.swift in the iOS app: the log text is the record, so wording must stay identical.

export interface LoggedEvent {
  timestamp: number;
  message: string;
  type: string;
  // Seconds since 1970 when it happened. Missing on entries from older builds.
  clock?: number;
}

// MARK: Traumatic cardiac arrest

// HOTT comes before drugs, so drug reminders stay quiet. The buttons still work.
// Plain wording: the log may be read back long afterwards, by people who never saw the app.
export const TRAUMA_ON_ENTRY = "Traumatic cardiac arrest mode selected";
export const TRAUMA_OFF_ENTRY = "Traumatic cardiac arrest mode switched off: drug reminders back on";
// Earlier wording, still read from older logs, restored sessions and transfers.
const LEGACY_TRAUMA_ON = ["Traumatic cardiac arrest: HOTT first"];
const LEGACY_TRAUMA_OFF = ["Not a traumatic arrest", "Traumatic cardiac arrest mode switched off"];
// Older builds could turn drug prompts back on while staying a traumatic arrest.
const LEGACY_PROMPTS_RESTORED = "HOTT addressed";

const isTraumaOn = (message: string) => message.startsWith(TRAUMA_ON_ENTRY) || LEGACY_TRAUMA_ON.some((p) => message.startsWith(p));
const isTraumaOff = (message: string) =>
  message.startsWith(TRAUMA_OFF_ENTRY) || LEGACY_TRAUMA_OFF.some((p) => message.startsWith(p));

export const TRAUMA_EARLY_ACTIONS = ["Enhanced / critical care requested"];

export const TRAUMA_GROUPS: { title: string; procedures: string[] }[] = [
  { title: "Haemorrhage", procedures: ["Tourniquet", "Haemostatic dressing / packing", "Pelvic binder", "Traction splint"] },
  {
    title: "Chest",
    procedures: [
      "Needle decompression (left)",
      "Needle decompression (right)",
      "Thoracostomy (left)",
      "Thoracostomy (right)",
      "Thoracostomy (bilateral)",
    ],
  },
  { title: "Enhanced care", procedures: ["Thoracotomy", "REBOA"] },
];

const TRAUMA_NAMES = new Set([...TRAUMA_EARLY_ACTIONS, ...TRAUMA_GROUPS.flatMap((g) => g.procedures)]);

// Interventions that only make sense in a traumatic arrest, so logging one marks it as such. Packing a scalp
// wound or splinting a leg happens in medical arrests after a fall too, so they don't.
export const TRAUMA_MARKS_ARREST = new Set([
  ...(TRAUMA_GROUPS.find((g) => g.title === "Chest")?.procedures ?? []),
  "Thoracotomy",
  "REBOA",
  "Pelvic binder",
  "Tourniquet",
]);

export const isTraumaProcedureName = (name: string): boolean => TRAUMA_NAMES.has(name);

// Read from the log (newest first), so it survives a reload, an undo and a transfer without extra state.
export const isTraumaArrest = (events: { message: string }[]): boolean => {
  for (const event of events) {
    if (isTraumaOn(event.message)) return true;
    if (isTraumaOff(event.message)) return false;
  }
  return false;
};

// Whether trauma was part of this arrest at any point: the mode was on, or a definitive TCA intervention was
// logged. Switching the mode off to bring drug reminders back doesn't take away the trauma centre after ROSC or
// the somatic criteria for ToR (matches iOS hasTraumaContext).
export const hasTraumaContext = (events: { message: string }[]): boolean =>
  events.some((e) => isTraumaOn(e.message) || TRAUMA_MARKS_ARREST.has(e.message));

// Once the crew has switched the mode off, another intervention doesn't switch it back on.
export const traumaModeWasSwitchedOff = (events: { message: string }[]): boolean =>
  events.some((e) => isTraumaOff(e.message));

// Drug reminders are quiet while traumatic arrest mode is on. Events are newest first.
export const areDrugPromptsQuietened = (events: { message: string }[]): boolean => {
  if (!isTraumaArrest(events)) return false;
  for (const event of events) {
    if (event.message.startsWith(LEGACY_PROMPTS_RESTORED)) return false;
    if (isTraumaOn(event.message)) return true;
  }
  return true;
};

export const traumaInterventionCount = (events: { message: string; type: string }[]): number =>
  events.filter((e) => e.type === "airway" && (TRAUMA_NAMES.has(e.message) || e.message.startsWith("Trauma: "))).length;

export const traumaEntryText = (procedure: string): string =>
  TRAUMA_NAMES.has(procedure) ? procedure : `Trauma: ${procedure}`;

// MARK: Medications

export type DrugGroupKind = "arrest" | "fluids" | "sedation" | "reversal" | "metabolic" | "thrombolysis" | "newborn";

export interface DrugGroup {
  kind: DrugGroupKind;
  title: string;
  drugs: string[];
}

// The main buttons cover arrest-dose adrenaline, amiodarone and lidocaine; they're left out here so every
// dose counts towards their timers.
export const DRUG_GROUPS: DrugGroup[] = [
  {
    kind: "arrest",
    title: "Arrest & peri-arrest",
    drugs: [
      "Adenosine",
      "Adrenaline 1:1000 (IM)",
      "Adrenaline infusion",
      "Adrenaline push-dose",
      "Atropine",
      "Calcium chloride 10%",
      "Calcium gluconate 10%",
      "Magnesium sulphate",
      "Noradrenaline infusion",
      "Sodium bicarbonate 8.4%",
    ],
  },
  {
    kind: "fluids",
    title: "Fluids & blood",
    drugs: [
      "Fibrinogen concentrate",
      "Hartmann’s solution",
      "Packed red cells",
      "Plasma",
      "Sodium chloride 0.9%",
      "Tranexamic acid",
      "Whole blood",
    ],
  },
  {
    kind: "sedation",
    title: "Sedation & RSI",
    drugs: ["Fentanyl", "Ketamine", "Midazolam", "Morphine", "Ondansetron", "Propofol", "Rocuronium", "Suxamethonium"],
  },
  {
    kind: "reversal",
    title: "Reversal & toxicology",
    drugs: ["Flumazenil", "Glucagon", "Hydroxocobalamin", "Lipid emulsion 20%", "Naloxone"],
  },
  {
    kind: "metabolic",
    title: "Metabolic & respiratory",
    drugs: ["Glucose 10%", "Hydrocortisone", "Insulin & glucose", "Ipratropium bromide", "Potassium chloride", "Salbutamol"],
  },
  { kind: "thrombolysis", title: "Thrombolysis", drugs: ["Alteplase", "Tenecteplase"] },
];

export const NEWBORN_DRUGS: DrugGroup = {
  kind: "newborn",
  title: "Newborn",
  drugs: ["Glucose 10%", "Sodium chloride 0.9%", "O-negative blood"],
};

export const OTHER_DRUGS: string[] = DRUG_GROUPS.flatMap((g) => g.drugs);

export const drugGroupsFor = (newborn: boolean, focus: DrugGroupKind | null = null): DrugGroup[] => {
  const groups = newborn ? [NEWBORN_DRUGS, ...DRUG_GROUPS] : [...DRUG_GROUPS];
  const index = groups.findIndex((g) => g.kind === focus);
  if (index > 0) groups.unshift(...groups.splice(index, 1));
  return groups;
};

// Listed drugs already given this arrest, most recent first.
export const recentOtherDrugs = (events: { message: string; type: string }[]): string[] => {
  const seen: string[] = [];
  for (const event of events) {
    if (event.type !== "drug") continue;
    const name = OTHER_DRUGS.find((drug) => event.message.startsWith(`${drug} `));
    if (name && !seen.includes(name)) seen.push(name);
  }
  return seen.slice(0, 4);
};

// MARK: Post-ROSC

export const DESTINATION_TASK = "Destination & pre-alert";

// RCUK post-resuscitation care. Logging the matching observation ticks the row.
export const POST_ROSC_TASKS: { id: string; name: string }[] = [
  { id: "airway", name: "Airway & ventilation" },
  { id: "spo2", name: "SpO₂ 94–98%" },
  { id: "ecg", name: "12-Lead ECG" },
  { id: "bp", name: "SBP > 100 mmHg (MAP > 65)" },
  { id: "glucose", name: "Check Blood Glucose" },
  { id: "temp", name: "Temperature: avoid fever" },
  { id: "causes", name: "Identify & Treat Causes" },
  { id: "destination", name: DESTINATION_TASK },
];

export type ROSCObservation = "ecg" | "bp" | "spo2" | "etco2" | "glucose" | "temperature";

// Each is logged as "<prefix> <value>", so the latest can be found again from the log alone.
export const ROSC_OBSERVATIONS: Record<ROSCObservation, { title: string; logPrefix: string; checklistItem: string }> = {
  ecg: { title: "12-Lead ECG", logPrefix: "12-lead ECG:", checklistItem: "12-Lead ECG" },
  bp: { title: "BP", logPrefix: "BP", checklistItem: "SBP > 100 mmHg (MAP > 65)" },
  spo2: { title: "SpO₂", logPrefix: "SpO₂", checklistItem: "SpO₂ 94–98%" },
  etco2: { title: "ETCO₂", logPrefix: "ETCO2:", checklistItem: "Airway & ventilation" },
  glucose: { title: "Glucose", logPrefix: "Blood glucose", checklistItem: "Check Blood Glucose" },
  temperature: { title: "Temp", logPrefix: "Temperature", checklistItem: "Temperature: avoid fever" },
};

export const ROSC_OBSERVATION_ORDER: ROSCObservation[] = ["ecg", "bp", "spo2", "etco2", "glucose", "temperature"];

export const observationEntry = (observation: ROSCObservation, value: string): string =>
  `${ROSC_OBSERVATIONS[observation].logPrefix} ${value}`;

// The latest logged value and when, for the post-ROSC buttons. Events are newest first.
export const latestObservation = (
  events: { message: string; timestamp: number }[],
  observation: ROSCObservation,
): { value: string; time: number } | null => {
  const prefix = `${ROSC_OBSERVATIONS[observation].logPrefix} `;
  const event = events.find((e) => e.message.startsWith(prefix));
  return event ? { value: event.message.slice(prefix.length), time: event.timestamp } : null;
};

export const completeTask = <T extends { name: string; isCompleted: boolean }>(tasks: T[], name: string): T[] =>
  tasks.map((task) => (task.name === name ? { ...task, isCompleted: true } : task));

// Whether a reading meets the post-ROSC target its checklist row names. Readings without a target count as done.
export const meetsTarget = (observation: ROSCObservation, value: string): boolean => {
  const numbers = value
    .split(/[^0-9.]+/)
    .filter((part) => part !== "")
    .map(Number)
    .filter((n) => Number.isFinite(n));
  switch (observation) {
    case "bp":
      return numbers.length > 0 && numbers[0] > 100;
    case "spo2":
      return numbers.length > 0 && numbers[0] >= 94 && numbers[0] <= 98;
    default:
      return true;
  }
};

export const ECG_RESULTS = ["STEMI", "No STEMI", "Recorded, not yet interpreted"];

const OBSERVATION_RANGES: Partial<Record<ROSCObservation, [number, number]>> = {
  spo2: [1, 100],
  glucose: [0.5, 50],
  temperature: [13, 45],
};

const parseNumber = (text: string): number | null => {
  const trimmed = text.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
};

const trim = (value: number): string => (value === Math.round(value) ? String(value) : value.toFixed(1));

export const bpEntry = (systolic: string, diastolic: string): { value: string; map: number } | null => {
  const sys = parseNumber(systolic);
  const dia = parseNumber(diastolic);
  if (sys === null || dia === null || sys < 40 || sys > 300 || dia < 20 || dia > 200 || dia >= sys) return null;
  const map = Math.round((sys + 2 * dia) / 3);
  return { value: `${Math.trunc(sys)}/${Math.trunc(dia)} (MAP ${map})`, map };
};

// The value to log for SpO₂, glucose or temperature, or why it can't be logged yet.
export const observationValue = (
  observation: ROSCObservation,
  text: string,
): { value: string } | { error: string } | null => {
  const range = OBSERVATION_RANGES[observation];
  const number = parseNumber(text);
  if (!range || text.trim() === "") return null;
  if (number === null || number < range[0] || number > range[1]) {
    return { error: `Enter a value between ${trim(range[0])} and ${trim(range[1])}.` };
  }
  const value = trim(number);
  const unit = observation === "spo2" ? "%" : observation === "glucose" ? " mmol/L" : " °C";
  return { value: `${value}${unit}` };
};

export const observationPlaceholder: Partial<Record<ROSCObservation, string>> = {
  spo2: "SpO₂ %",
  glucose: "mmol/L",
  temperature: "°C",
};

// JRCALC: after a traumatic arrest, convey to a major trauma centre unless the airway, ventilation or
// haemorrhage can't be safely managed on the way.
export const destinations = (traumatic: boolean): string[] => {
  const medical = ["PPCI centre", "Cardiac arrest centre", "Nearest ED"];
  return traumatic ? ["Major trauma centre", "Nearest ED (trauma unit)", ...medical.slice(0, -1)] : [...medical, "Major trauma centre"];
};

// MARK: Clock times

// Back-dated entries keep the same distance before now as on the arrest clock.
export const clockFor = (timestamp: number, liveTotal: number, nowMs: number = Date.now()): number =>
  nowMs / 1000 + (timestamp - liveTotal);

// Always 24-hour: ePRs and handovers use it, whatever the device is set to.
export const hhmm = (date: Date | null): string =>
  date ? `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}` : "--:--";

// MARK: Voice dose check

// A gentle check, not a block. Checked before the dose is logged, so the counts are of doses already given.
export const doseNote = (drug: string, dose: string | null, expected: string | null, isAdult: boolean): string | null => {
  if (!dose || !expected) return null;
  const normalise = (text: string) =>
    text.toLowerCase().replace(/ /g, "").replace(/micrograms/g, "mcg").replace(/milligrams/g, "mg");
  if (normalise(dose) === normalise(expected)) return null;
  return `Check the ${drug} dose: ${isAdult ? "usual adult dose" : "calculated dose for this age"} is ${expected}.`;
};

// JRCALC care after death. Wording must match iOS (AppConstants.adultPostMortemSteps / childPostMortemSteps).
export const ADULT_POST_MORTEM_STEPS = [
  "Expected or unexpected death decided",
  "Expected: GP to certify; a DNACPR alone isn't enough; ask GP if unsure",
  "Unexpected: local process, usually coroner",
  "Airway, lines and repositioning per local protocol",
  "Equipment and packaging disposed of sensitively",
  "ToR and VoD times documented, with decision factors",
  "Bystanders supported, signposted to GP; child witnesses: consider safeguarding referral",
  "Team debrief offered",
];
// Under 18 (infant, child or adolescent): JRCALC's child death process.
export const CHILD_POST_MORTEM_STEPS = [
  "Police informed: all child deaths",
  "Child not left alone with parents",
  "Expected: follow care plan; earlier than anticipated counts as unexpected",
  "Unexpected, no clear cause: to paediatric ED with parents, not mortuary, unless police say otherwise",
  "ED told beforehand, including whether parents are coming",
  "Multiple birth under 2: surviving siblings to ED",
  "Airway, lines and repositioning per police and local protocol",
  "Avoid a body bag where possible",
  "Equipment and packaging disposed of sensitively",
  "ToR and VoD times documented, with decision factors",
  "Siblings and bystanders supported; consider safeguarding referral",
  "Team debrief offered",
];

// MARK: Patient and ToR

/**
 * Whether the patient is a child (under 13; in CPR terms 13 and over is adult, separate from drug dosing), from the age recorded. Null when no age has been recorded, so the
 * ToR sheet can ask then rather than guess adult (matches iOS isPaediatric).
 * @param isAdultCategory whether the drug-calculator age category is adult; null when none is set
 */
export const isPaediatric = (
  isAdultCategory: boolean | null,
  ageStr: string,
  isNewborn = false,
  childUnder = 13,
): boolean | null => {
  if (isNewborn) return true;
  // A typed age first: the dosing category "≥12 years / Adult" also covers 12-year-olds, who are
  // children for ToR.
  const age = ageStr.trim().toLowerCase();
  if (["month", "week", "day", "newborn"].some((unit) => age.includes(unit))) return true;
  // "12", "12y", "12 years": the leading number is the age in years.
  const years = age.match(/^\d+/);
  if (years) return Number(years[0]) < childUnder;
  if (isAdultCategory !== null) return isAdultCategory ? null : true;
  return null;
};

const TOR_RHYTHMS = ["Asystole", "PEA", "VF", "VT"];

// The last rhythm named, as one of the ToR card names. Null if none has been named yet. Events are newest first.
export const currentRhythm = (events: { message: string; type: string }[]): string | null => {
  for (const event of events) {
    if (event.type !== "rhythm") continue;
    const name = TOR_RHYTHMS.find((r) => event.message.includes(r));
    if (name) return name;
  }
  return null;
};

export const EARLIER_RHYTHM_PREFIX = "Rhythm before eResus: ";

// Whether the first rhythm in the log is truly the presenting one: not if time before eResus was added
// without saying what the rhythm was then (matches iOS isTorRhythmPresenting).
export const isTorRhythmPresenting = (timeOffset: number, events: { message: string }[]): boolean =>
  timeOffset === 0 || events.some((e) => e.message.startsWith(EARLIER_RHYTHM_PREFIX));

export const currentRhythmLine = (current: string | null, initial: string | null, presenting = true): string =>
  `${presenting ? "Presenting" : "First logged"}: ${initial ?? "not recorded"}${current ? ` · Now: ${current}` : ""}`;

// JRCALC: the first monitored rhythm sets the ToR pathway, whatever the rhythm is now (matches iOS torPathway).
// Null when the first rhythm was only "non-shockable", which could be PEA or asystole.
export const torPathway = (initial: string | null): "VF" | "PEA" | "Asystole" | null => {
  if (!initial) return null;
  const rhythm = initial.toLowerCase();
  if (rhythm.startsWith("non-shockable")) return null;
  if (rhythm.includes("vf") || rhythm.includes("vt") || rhythm.startsWith("shockable")) return "VF";
  if (rhythm.includes("pea")) return "PEA";
  if (rhythm.includes("asystole") || rhythm.includes("agonal")) return "Asystole";
  return null;
};

// Same wording as the iOS ToR sheet.
export const TOR_ASYSTOLE_TEXT =
  "At 45 min, stopping is appropriate unless there's a compelling reason to continue. Can stop sooner if not in best interests.";
export const TOR_PEA_TEXT =
  "Convey by 2nd cycle if the cause can't be fixed on scene. At 45 min, consider stopping if reversible causes addressed, rate <40 and QRS >120 ms. Otherwise, senior advice.";
export const TOR_VF_TEXT =
  "Refractory: follow local pathway. At 45 min, still shockable: stop only with senior advice. Now asystole, agonal, or PEA <40 with QRS >120 ms: consider stopping once reversible causes addressed.";

export const HYPOTHERMIA_TOR_CAUTION = "Hypothermia recorded: if it is the primary cause, continue resuscitation.";

// Shown at the top of the ToR sheet when something recorded argues for continuing.
export const torCaution = (causes: { name: string; hypothermiaStatus?: string }[]): string | null => {
  const status = causes.find((c) => c.name === "Hypothermia")?.hypothermiaStatus;
  return status === "moderate" || status === "severe" ? HYPOTHERMIA_TOR_CAUTION : null;
};

export const TOR_ADULT_EXCLUSIONS = "Always continue: hypothermia as primary cause, suspected overdose or poisoning, pregnancy.";

// What the dose dialog's age category records as the patient's age: years as a bare number ("6"), months kept
// as months ("6 months"), so an infant isn't recorded as 6 years old. Null records nothing (adult, at birth).
export const ageTextForCategory = (category: string, isAdult: boolean): string | null => {
  if (isAdult) return null;
  if (category.endsWith(" years")) return category.replace(/\D/g, "");
  if (category.endsWith(" months") || category.endsWith(" month")) return category;
  return null;
};

// MARK: Checklist wording

// Plain words for the record: "checked" could be read as "excluded" or "target achieved".
export const checklistToggleEntry = (name: string, isCompleted: boolean, isCause: boolean): string => {
  const plain = name.split("**").join("");
  const status = isCompleted ? (isCause ? "considered" : "ticked") : "unticked";
  return `${isCause ? "Reversible cause " : ""}${plain}: ${status}`;
};
