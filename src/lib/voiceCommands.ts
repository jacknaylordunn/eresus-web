// Turns what was said into actions to log. The rules must match the iOS app (VoiceCommands.swift);
// docs/fixtures/voice-commands.json holds the phrases and expected results both apps are tested against.
//
// The parser is deliberately conservative: questions, instructions ("give adrenaline"), plans
// ("adrenaline due") and contradictions log nothing, because a wrong entry is worse than asking again.

export type VoiceAction =
  | { type: "drug"; drug: "adrenaline" | "amiodarone" | "lidocaine"; dose: string | null }
  | { type: "analyse" }
  | { type: "rhythm"; rhythm: "VF" | "VT" | "PEA" | "Asystole" | "Shockable" | "Non-shockable" }
  | { type: "shock"; energy: string | null }
  | { type: "rosc" }
  | { type: "undo" }
  | { type: "airway"; device: "sga" | "ett" | "unspecified" }
  | { type: "access"; route: "IV" | "IO"; successful: boolean; gauge: string | null; location: string | null }
  | { type: "etco2"; value: number; unit: "kPa" | "mmHg" | null }
  // Handover ("resus started 10 minutes ago, 2 shocks, in VF"): what happened before eResus was started.
  | { type: "started"; time: VoiceTime } // when the first ambulance resource confirmed the arrest
  | { type: "given"; item: GivenItem; count: number } // times unknown
  | { type: "earlierRhythm"; rhythm: Rhythm } // recorded only; doesn't start a rhythm check
  | { type: "otherDrug"; drug: string; dose: string | null } // from the Other Meds list, by its listed name
  | { type: "procedure"; procedure: string } // a trauma intervention; thoracostomy without a side is refused
  | { type: "trauma" } // treat as a traumatic arrest
  | { type: "observation"; kind: ObservationKind; value: string } // mostly post-ROSC
  | { type: "rearrest" } // after ROSC, back into arrest
  | { type: "preAlert" } // pre-alert given to the receiving hospital
  | { type: "note"; text: string } // logged as said, e.g. "Mechanical CPR started"
  | { type: "patient"; age: string | null; sex: string | null } // "65 year old male"
  // "Add 10 minutes", as the +10 button does. Not sinceConfirmed ("before arrival"): could be time before any
  // ambulance resource was there, which must never count towards ToR, so it's refused.
  | { type: "addTime"; minutes: number; sinceConfirmed: boolean };

// shock, adrenaline, amiodarone, lidocaine, or an Other Meds drug or trauma intervention by name.
export type GivenItem = string;
export type ObservationKind = "spo2" | "bp" | "glucose" | "temperature" | "ecg";
type SaidReading = ObservationKind | "map";
type Rhythm = "VF" | "VT" | "PEA" | "Asystole" | "Shockable" | "Non-shockable";

// twelveHour: said without am/pm and could be either (e.g. "at 2:52"); the app picks the most recent.
export type VoiceTime = { clock: string; twelveHour?: true } | { secondsAgo: number };

// downtime: pre-arrival downtime isn't recorded, so it can never be counted towards ToR by mistake.
// roscUnclear: "patient is risk", how recognition often writes "ROSC". Asked about, never logged by itself.
// countUnclear: "2 shocks" mid-arrest could be a running total; earlier doses need "before eResus" or similar.
export type VoiceReason = "question" | "instruction" | "notGiven" | "conflict" | "nothing" | "downtime" | "countUnclear" | "roscUnclear";

export interface VoiceParse {
  actions: VoiceAction[];
  time: VoiceTime | null;
  reason: VoiceReason | null;
}

// Only "Scribe". "eResus" was tried: recognition rarely wrote it, and once helped to, it woke for ordinary talk of
// "the resus team" and "the resus bag".
export const WAKE_WORDS = {
  scribe: ["scribe", "scribes", "scrybe", "skribe", "subscribe"],
} as const;

export type WakeWord = keyof typeof WAKE_WORDS;

// Words to bias recognition towards.
export const VOICE_VOCABULARY = [
  "adrenaline", "amiodarone", "lidocaine", "milligrams", "micrograms", "rhythm check", "VF", "VT", "PEA",
  "asystole", "shockable", "shock delivered", "joules", "ROSC", "undo", "i-gel", "intubated", "IV", "IO",
  "ETCO2", "kPa", "scribe", "eResus", "TXA", "tranexamic acid", "naloxone", "atropine", "calcium chloride",
  "sodium bicarbonate", "magnesium", "tenecteplase", "ketamine", "rocuronium", "pelvic binder", "tourniquet",
  "thoracostomy", "needle decompression", "sats", "BM", "blood pressure", "12 lead", "STEMI", "trauma",
  "blood given", "plasma", "red cells", "whole blood", "fibrinogen", "saline", "shock given",
  "re-arrested", "pre-alert", "LUCAS", "year old", "male", "female",
];

// ---------------------------------------------------------------------------------------------
// Phrases. Longest match wins at each position.

type Kind =
  | { type: "drug"; drug: "adrenaline" | "amiodarone" | "lidocaine" }
  | { type: "analyse" }
  | { type: "rhythm"; rhythm: "VF" | "VT" | "PEA" | "Asystole" | "Shockable" | "Non-shockable" }
  | { type: "shock" }
  | { type: "rosc" }
  | { type: "undo" }
  | { type: "airway"; device: "sga" | "ett" | "unspecified" }
  | { type: "access"; route: "IV" | "IO" }
  | { type: "etco2" }
  | { type: "otherDrug"; drug: string }
  | { type: "procedure"; procedure: string }
  | { type: "trauma" }
  | { type: "observation"; kind: SaidReading }
  | { type: "rearrest" }
  | { type: "preAlert" }
  | { type: "note"; text: string };

const otherDrug = (phrases: string[], drug: string): [string, Kind][] => phrases.map((p) => [p, { type: "otherDrug", drug }]);
const procedure = (phrases: string[], name: string): [string, Kind][] => phrases.map((p) => [p, { type: "procedure", procedure: name }]);
const observation = (phrases: string[], kind: SaidReading): [string, Kind][] => phrases.map((p) => [p, { type: "observation", kind }]);

const PHRASES: [string, Kind][] = [
  // "Adrenaline shot" is the drug, so its "shot" is never read as a shock.
  ...["adrenaline", "adrenalin", "epinephrine", "epi", "adrenalines", "adrenaline shot"].map((p): [string, Kind] => [p, { type: "drug", drug: "adrenaline" }]),
  ...["amiodarone", "amio", "amiodarone's", "cordarone",
    // How recognition has written "amiodarone".
    "i m adore and", "i m adore on", "i am adore and"].map((p): [string, Kind] => [p, { type: "drug", drug: "amiodarone" }]),
  ...["lidocaine", "lignocaine", "lido", "xylocaine"].map((p): [string, Kind] => [p, { type: "drug", drug: "lidocaine" }]),
  ...[
    "rhythm check", "check rhythm", "check the rhythm", "analyse", "analyze", "analyse rhythm", "analyze rhythm",
    "analyse the rhythm", "analyze the rhythm", "analysing", "analyzing", "pulse check", "rhythm and pulse check",
    "pulse and rhythm check",
  ].map((p): [string, Kind] => [p, { type: "analyse" }]),
  ...["vf", "v f", "vfib", "v fib", "ventricular fibrillation"].map((p): [string, Kind] => [p, { type: "rhythm", rhythm: "VF" }]),
  ...["vt", "v t", "vtach", "v tach", "ventricular tachycardia", "pvt", "p vt"].map((p): [string, Kind] => [p, { type: "rhythm", rhythm: "VT" }]),
  ...["pea", "p e a", "pulseless electrical activity", "electrical activity"].map((p): [string, Kind] => [p, { type: "rhythm", rhythm: "PEA" }]),
  ...["asystole", "a systole", "asystolic", "flat line", "flatline", "flatlined", "a sicily"].map((p): [string, Kind] => [p, { type: "rhythm", rhythm: "Asystole" }]),
  ...["shockable", "shockable rhythm", "shock advised"].map((p): [string, Kind] => [p, { type: "rhythm", rhythm: "Shockable" }]),
  ...["non shockable", "nonshockable", "not shockable", "unshockable", "no shock advised", "shock not advised"].map(
    (p): [string, Kind] => [p, { type: "rhythm", rhythm: "Non-shockable" }],
  ),
  // Not "shocking" (said before the shock, while standing clear) or bare "defib" ("defib pads on").
  // "Shot given" is how recognition often hears "shock given" in a noisy room.
  ...["shock", "shocks", "shocked", "shock delivered", "shock given", "delivered shock", "defibbed", "defibrillated",
    "shot given", "shot delivered", "shots given"].map(
    (p): [string, Kind] => [p, { type: "shock" }],
  ),
  // Only unmistakable ROSC wording: pulse phrases are as often a question or a check in progress
  // ("have we got a pulse", "pulse present?"), and ROSC changes the whole screen.
  ...["rosc", "r o s c", "rosk", "return of spontaneous circulation", "return of circulation"].map(
    (p): [string, Kind] => [p, { type: "rosc" }],
  ),
  ...["undo", "scratch that", "cancel that", "delete that", "remove that", "ignore that", "that is wrong"].map(
    (p): [string, Kind] => [p, { type: "undo" }],
  ),
  ...["i gel", "igel", "sga", "supraglottic", "supra glottic", "lma", "laryngeal mask",
    // Not "gel in" or bare "gel", which are as often glucose or pad gel.
    "log gel", "eye gel", "igell"].map((p): [string, Kind] => [p, { type: "airway", device: "sga" }]),
  ...["intubated", "intubation", "tube is in", "tube in", "et tube", "ett", "endotracheal", "endotracheal tube"].map(
    (p): [string, Kind] => [p, { type: "airway", device: "ett" }],
  ),
  ...["airway in", "airway is in", "airway placed", "advanced airway"].map((p): [string, Kind] => [p, { type: "airway", device: "unspecified" }]),
  ...["iv", "i v", "cannula", "cannulated", "venflon"].map((p): [string, Kind] => [p, { type: "access", route: "IV" }]),
  ...["io", "i o", "intraosseous", "ez io", "ezio"].map((p): [string, Kind] => [p, { type: "access", route: "IO" }]),
  ...["etco2", "et co2", "etco 2", "et co 2", "e t c o 2", "e t co2", "end tidal", "end tidal co2", "co2", "capnography",
    "entitled", "end title", "and tidal", "in tidal", "and title", "in title",
    "and title co2", "entitled co2", "end title co2", "and tidal co2", "in tidal co2"].map((p): [string, Kind] => [p, { type: "etco2" }]),

  // Other Meds, by the name on the list. Short forms that are easily misheard in noise ("mag", "sux", "roc",
  // "calc") are left out on purpose. Bare "glucose" is a reading (below), not the drug.
  ...otherDrug(["atropine"], "Atropine"),
  ...otherDrug(["adenosine"], "Adenosine"),
  ...otherDrug(["calcium", "calcium chloride"], "Calcium chloride 10%"),
  ...otherDrug(["calcium gluconate"], "Calcium gluconate 10%"),
  ...otherDrug(["magnesium", "magnesium sulphate", "magnesium sulfate", "mag sulphate", "mag sulph"], "Magnesium sulphate"),
  ...otherDrug(["bicarb", "bicarbonate", "sodium bicarbonate", "sodium bicarb"], "Sodium bicarbonate 8.4%"),
  ...otherDrug(["adrenaline infusion", "adrenaline infusion started", "epinephrine infusion", "adrenaline drip", "adrenaline running"], "Adrenaline infusion"),
  ...otherDrug(["push dose adrenaline", "push dose epi", "push dose of adrenaline", "push dose epinephrine"], "Adrenaline push-dose"),
  ...otherDrug(["noradrenaline", "norad", "norepinephrine", "nor adrenaline", "nora adrenaline", "noradrenaline infusion"], "Noradrenaline infusion"),
  ...otherDrug(["amiodarone infusion", "amiodarone infusion started", "amiodarone drip", "amiodarone running"], "Amiodarone infusion"),
  ...otherDrug(["lidocaine infusion", "lidocaine infusion started", "lignocaine infusion"], "Lidocaine infusion"),
  ...otherDrug(["naloxone", "narcan"], "Naloxone"),
  ...otherDrug(["glucagon"], "Glucagon"),
  ...otherDrug(["intralipid", "lipid emulsion", "lipid"], "Lipid emulsion 20%"),
  ...otherDrug(["flumazenil"], "Flumazenil"),
  ...otherDrug(["hydroxocobalamin", "cyanokit"], "Hydroxocobalamin"),
  ...otherDrug(["dextrose", "10 percent glucose", "glucose 10 percent"], "Glucose 10%"),
  ...otherDrug(["insulin", "insulin and dextrose", "insulin and glucose"], "Insulin & glucose"),
  ...otherDrug(["potassium chloride"], "Potassium chloride"),
  ...otherDrug(["hydrocortisone"], "Hydrocortisone"),
  ...otherDrug(["salbutamol", "ventolin"], "Salbutamol"),
  ...otherDrug(["ipratropium", "atrovent"], "Ipratropium bromide"),
  ...otherDrug(["alteplase"], "Alteplase"),
  ...otherDrug(["tenecteplase", "tnk"], "Tenecteplase"),
  ...otherDrug(["normal saline", "sodium chloride", "saline bolus", "bag of saline", "bolus of saline", "saline"], "Sodium chloride 0.9%"),
  ...otherDrug(["hartmann", "hartmanns", "hartmann is", "hartmann solution"], "Hartmann’s solution"),
  // Never bare "blood": "blood loss" and "blood everywhere" are not a transfusion.
  ...otherDrug(["packed red cells", "red cells", "unit of blood", "units of blood", "prbc", "prbcs", "blood given",
    "blood transfused", "blood transfusion", "blood running", "blood going in", "blood up"], "Packed red cells"),
  ...otherDrug(["whole blood"], "Whole blood"),
  ...otherDrug(["plasma", "ffp", "lyoplas", "plasmas", "freeze dried plasma", "fresh frozen plasma"], "Plasma"),
  ...otherDrug(["fibrinogen"], "Fibrinogen concentrate"),
  ...otherDrug(["txa", "t x a", "tranexamic", "tranexamic acid"], "Tranexamic acid"),
  ...otherDrug(["ketamine"], "Ketamine"),
  ...otherDrug(["midazolam", "midaz"], "Midazolam"),
  ...otherDrug(["fentanyl"], "Fentanyl"),
  ...otherDrug(["morphine"], "Morphine"),
  ...otherDrug(["propofol"], "Propofol"),
  ...otherDrug(["rocuronium"], "Rocuronium"),
  ...otherDrug(["suxamethonium", "succinylcholine"], "Suxamethonium"),
  ...otherDrug(["ondansetron"], "Ondansetron"),

  // Trauma interventions. Chest procedures take their side from nearby words.
  ...procedure(["pelvic binder", "binder", "pelvic splint", "sam pelvic sling", "pelvic sling", "sam sling", "t pod", "prometheus"], "Pelvic binder"),
  ...procedure(["tourniquet", "tourniquets", "cat tourniquet", "tq"], "Tourniquet"),
  ...procedure(["traction splint", "kendrick", "kts"], "Traction splint"),
  ...procedure(
    ["wound packing", "packed the wound", "haemostatic", "hemostatic", "haemostatic dressing", "hemostatic dressing", "celox",
     "quikclot", "quick clot", "chitogauze", "packed it"],
    "Haemostatic dressing / packing",
  ),
  ...procedure(
    ["needle decompression", "needle decompressed", "needle thoracocentesis", "needled", "needle decompress",
     "needle thoracostomy", "needle thoracostomies", "decompressed the chest", "chest decompression", "needled the chest"],
    "Needle decompression",
  ),
  ...procedure(["thoracostomy", "thoracostomies", "finger thoracostomy", "simple thoracostomy", "finger thoracostomies"], "Thoracostomy"),
  // Never bare "thoracotomy": it's too close to "thoracostomy" for speech recognition.
  ...procedure(["clamshell", "clam shell", "resuscitative thoracotomy", "clamshell thoracotomy"], "Thoracotomy"),
  ...procedure(["reboa"], "REBOA"),
  ...procedure(
    ["critical care requested", "hems requested", "hems activated", "enhanced care requested", "critical care activated", "air ambulance requested",
     "doctor requested", "ccp requested", "critical care paramedic requested", "aircrew requested", "merit requested", "basics doctor requested"],
    "Enhanced / critical care requested",
  ),
  ...["trauma arrest", "traumatic arrest", "traumatic cardiac arrest", "trauma cardiac arrest", "arrest due to trauma"].map((p): [string, Kind] => [p, { type: "trauma" }]),
  ...["re arrest", "re arrested", "rearrest", "rearrested", "re arrests", "arrested again", "back in arrest", "lost output",
    "lost the output", "lost output again"].map((p): [string, Kind] => [p, { type: "rearrest" }]),
  ...["pre alert", "pre alert given", "prealert", "prealert given", "pre alerted", "pre alert done", "hospital pre alerted"].map(
    (p): [string, Kind] => [p, { type: "preAlert" }],
  ),
  ...["lucas", "lucas on", "lucas device", "lucas device on", "mechanical cpr", "mechanical compressions", "autopulse", "auto pulse"].map(
    (p): [string, Kind] => [p, { type: "note", text: "Mechanical CPR started" }],
  ),
  // A bolus of crystalloid, which JRCALC gives as sodium chloride 0.9%.
  ...otherDrug(["fluid bolus", "fluids given", "fluids running", "fluid challenge", "fluids up", "log fluids",
    "log iv fluids", "fluids started", "iv fluids given", "iv fluids started", "iv fluids running"], "Sodium chloride 0.9%"),

  // Readings, mostly after ROSC.
  ...observation(["sats", "sat", "spo2", "sp o2", "saturations", "saturating", "o2 sats", "oxygen sats", "oxygen saturation"], "spo2"),
  ...observation(["bp", "b p", "blood pressure", "pressure", "systolic", "systolic of"], "bp"),
  ...observation(["map", "mean arterial pressure"], "map"),
  ...observation(["bm", "b m", "cbg", "blood sugar", "blood glucose", "sugar", "sugars", "glucose", "blood sugars"], "glucose"),
  ...observation(["temp", "temperature", "temp is", "tympanic temp", "tympanic temperature"], "temperature"),
  ...observation(["12 lead", "12 leads", "12 lead ecg", "stemi", "nstemi", "st elevation", "st elevations"], "ecg"),
].map(([p, k]) => [p.replace(/'s$/, " is"), k]);

// Words that make a phrase a suggestion rather than a record (matches iOS suggestionWords).
const SUGGESTION_WORDS = new Set(["consider", "considering", "suggest", "suggested", "recommend", "recommended"]);
const QUESTION_STARTS = new Set([
  "is", "are", "should", "do", "does", "did", "can", "could", "what", "why", "when", "how", "who", "shall", "has", "have",
  "any", "anyone", "anybody",
]);
// A question that starts later ("okay, is that VF?").
const QUESTION_PAIRS: [string, string][] = [
  ["is", "that"], ["is", "it"], ["is", "this"], ["is", "there"], ["have", "we"], ["do", "we"], ["did", "we"], ["are", "we"],
];

// Words near a mention that mean it hasn't happened (yet).
const NOT_GIVEN_BEFORE = new Set([
  "no", "not", "without", "hold", "withhold", "withholding", "holding", "draw", "drawing", "prepare", "preparing",
  "get", "getting", "need", "needs", "want", "skip", "failed", "failure", "unable", "lost", "charging", "charge", "nil", "allergic", "allergy", "allergies", "takes", "taking", "prescribed",
]);
const NOT_GIVEN_AFTER = new Set(["due", "next", "ready", "needed", "drawn", "prepared", "soon", "failed", "not", "yet", "advice", "advise"]);
const INSTRUCTION_BEFORE = new Set(["give", "giving", "administer"]);
const INSTRUCTION_AFTER = new Set(["please"]);

// Small words that can sit between an action and its number ("ETCO2 is 3.8", "adrenaline given 1 mg").
const FILLERS = new Set(["is", "of", "was", "now", "about", "around", "reading", "given", "at"]);

// When the arrest was confirmed by the first ambulance resource. Kept narrow: "on scene" can mean arrival
// before the arrest, and "CPR started" or "been going" often means bystander CPR, either of which would wrongly
// lengthen the ToR clock. The banner reads back what it was taken to mean.
const STARTED_ANCHORS = [
  "arrest confirmed", "confirmed arrest", "confirmed the arrest", "confirmed cardiac arrest", "cardiac arrest confirmed",
  "resus started", "started resus", "started the resus", "resuscitation started", "started resuscitation",
  // CPR started by a crew or CFR is the first ambulance resource confirming the arrest; bare "CPR started" isn't.
  "crew started cpr", "cfr started cpr", "we started cpr", "crew started compressions", "cfr started compressions",
  "we started compressions",
];
// Words that make a count history rather than something just done ("2 shocks before we arrived").
const HISTORY_MARKERS = ["before", "already", "earlier", "previously", "prior", "so far", "last"];
const DOWNTIME_PHRASES = ["downtime", "down time", "down for", "no flow", "noflow", "collapsed", "collapse", "bystander", "bystanders", "last seen"];
// Only a problem alongside a "started" anchor ("family started CPR", "found 10 minutes ago").
const DOWNTIME_WITH_STARTED = ["family", "public", "found", "999", "call", "called"];
const COUNT_WORDS: Record<string, number> = { once: 1, twice: 2, thrice: 3 };

const ACCESS_WORDS = new Set(["access", "cannula", "cannulated", "sited", "placed", "inserted", "established", "line"]);
const ACCESS_FAILURE = new Set(["failed", "fail", "unsuccessful", "missed", "tissued", "blown", "lost"]);

const UNITS: [string, string][] = [
  ["millimetres of mercury", "mmHg"], ["millimeters of mercury", "mmHg"], ["mm of mercury", "mmHg"], ["mm hg", "mmHg"],
  ["mmhg", "mmHg"], ["kilopascals", "kPa"], ["kilopascal", "kPa"], ["kpa", "kPa"],
  ["milligrams", "mg"], ["milligram", "mg"], ["mgs", "mg"], ["mg", "mg"], ["milli", "mg"],
  ["micrograms", "mcg"], ["microgram", "mcg"], ["mcg", "mcg"], ["ug", "mcg"], ["mics", "mcg"],
  ["joules", "J"], ["joule", "J"], ["j", "J"],
  ["grams", "g"], ["gram", "g"], ["millilitres", "ml"], ["milliliters", "ml"], ["mls", "ml"], ["ml", "ml"],
  ["millimoles", "mmol"], ["millimole", "mmol"], ["mmol", "mmol"], ["units", "units"], ["unit", "units"],
  ["litres", "L"], ["litre", "L"], ["liters", "L"], ["liter", "L"],
  ["g", "g"], ["gauge", "G"],
];

const UNIT_FOR: Record<string, Kind["type"]> = {
  mg: "drug", mcg: "drug", g: "drug", ml: "drug", L: "drug", mmol: "drug", units: "drug", J: "shock", kPa: "etco2", mmHg: "etco2", G: "access",
};
// A weight-based dose keeps its "/kg": "10 micrograms per kilo" is 10 mcg/kg, never 10 mcg.
const PER_KG = ["per kilogram", "per kilograms", "per kilo", "per kg", "a kilo", "kg"];
const unitType = (unit: string) => UNIT_FOR[unit.replace("/kg", "")];

// Said with no unit, these listed drugs are only ever given in one unit, so the number is the dose in it.
// Drugs given in more than one unit (atropine, TXA, calcium) need the unit said.
const DEFAULT_UNIT: Record<string, string> = {
  "Adrenaline push-dose": "mcg",
  "Sodium chloride 0.9%": "ml",
  "Hartmann’s solution": "ml",
  "Glucose 10%": "ml",
  Fentanyl: "mcg",
  Naloxone: "mcg",
  Ketamine: "mg",
  Midazolam: "mg",
  Morphine: "mg",
  Propofol: "mg",
  Rocuronium: "mg",
  Suxamethonium: "mg",
};

// "1 units" reads badly on a record.
const formatDose = (value: number, unit: string) => `${formatNumber(value)} ${unit === "units" && value === 1 ? "unit" : unit}`;

const TARGET_WORDS = new Set(["target", "targets", "aim", "aiming", "keep", "titrate", "titrating", "goal", "above", "below", "between", "range", "over"]);
const UNSURE_WORDS = new Set(["query", "possible", "possibly", "suspected", "likely", "maybe", "probable", "questionable"]);
const GLUCOSE_DRUG_WORDS = new Set(["ml", "mls", "millilitres", "g", "grams", "percent", "give", "giving", "bolus"]);

const SITES: [string, string][] = [
  ["antecubital", "AC"], ["ac", "AC"], ["hand", "hand"], ["wrist", "wrist"], ["forearm", "forearm"], ["foot", "foot"],
  ["ankle", "ankle"], ["external jugular", "EJ"], ["jugular", "EJ"], ["ej", "EJ"], ["humerus", "humerus"],
  ["humeral", "humerus"], ["tibia", "tibia"], ["tibial", "tibia"], ["sternum", "sternum"], ["sternal", "sternum"],
];
const SITE_WORDS = new Set(SITES.flatMap(([phrase]) => phrase.split(" ")));

// ---------------------------------------------------------------------------------------------
// Normalising

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

export const formatNumber = (n: number): string => String(Math.round(n * 100) / 100);

export const normalise = (text: string): string[] => {
  let s = text.toLowerCase().replace(/[’‘]/g, "'");
  s = s.replace(/n't\b/g, " not").replace(/'ve\b/g, " have").replace(/'re\b/g, " are").replace(/'ll\b/g, " will").replace(/'s\b/g, " is");
  // "400 µg" is micrograms, whichever of the two "µ" characters it's written with.
  s = s.replace(/[\u00b5\u03bc]g\b/g, " micrograms ");
  // "10%" stays a percentage, so "10% glucose" is the drug rather than a BM of 10.
  s = s.replace(/%/g, " percent ");
  // ".4" has lost its first figure ("2.4"), so it isn't a number at all.
  s = s.replace(/(^|\s)\.(\d)/g, "$1 dot $2");
  // Dots go unless they're a decimal point: "v.f." -> "vf", "4.2" stays.
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, "");
  // Keep "14:52"; anything else that isn't a letter, digit or decimal point is a space.
  s = s.replace(/(\d):(\d)/g, "$1\u0000$2").replace(/[^\p{L}\p{N}.\u0000]+/gu, " ").replace(/\u0000/g, ":");
  // Split numbers glued to units or am/pm: "1mg" -> "1 mg", "2:52pm" -> "2:52 pm".
  s = s.replace(/(\d)([a-z])/g, "$1 $2");
  return numberWordsToDigits(s.trim().split(/\s+/).filter(Boolean));
};

// "three hundred" -> 300, "one hundred and fifty" -> 150, "four point five" -> 4.5,
// "fourteen fifty two" -> 14 52 (kept apart, as in a time).
const numberWordsToDigits = (words: string[]): string[] => {
  const out: string[] = [];
  let current: number | null = null;
  let decimal: string | null = null;
  const flush = () => {
    if (current !== null) out.push(decimal ? `${current}.${decimal}` : String(current));
    current = null;
    decimal = null;
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const value = NUMBER_WORDS[word];
    const startsNumber = value !== undefined && !(word === "oh" && current === null);
    if (decimal !== null) {
      if (value !== undefined && value < 10) {
        decimal += String(value);
        continue;
      }
      flush();
    }
    if (word === "hundred" && (current !== null || words[i - 1] === "a")) {
      if (current === null) out.pop(); // the "a" in "a hundred"
      current = (current ?? 1) * 100;
      continue;
    }
    if (word === "and" && current !== null && current % 100 === 0 && NUMBER_WORDS[words[i + 1]] !== undefined) continue;
    if (word === "point" && (current !== null || NUMBER_WORDS[words[i + 1]] !== undefined)) {
      current ??= 0;
      decimal = "";
      continue;
    }
    // "half a milligram" stays a number; "half past two" is a time.
    if (word === "half" && current === null && !["a", "past", "to"].includes(words[i + 1])) {
      out.push("0.5");
      continue;
    }
    if (startsNumber) {
      if (current === null) {
        current = value;
      } else if (value < 10 && current % 10 === 0 && current % 100 !== 0) {
        current += value; // twenty five
      } else if (value < 10 && current % 100 === 0) {
        current += value; // a hundred and five
      } else if (value >= 10 && current % 100 === 0 && current > 0) {
        current += value; // one hundred and fifty
      } else {
        flush();
        current = value; // fourteen fifty -> 14 50
      }
      continue;
    }
    flush();
    out.push(word);
  }
  flush();
  return out;
};

// ---------------------------------------------------------------------------------------------
// Times: "at 14:52", "at 1452", "at 2 52 pm", "2 minutes ago", "a minute ago"

const isNumber = (t: string | undefined) => t !== undefined && /^\d+(\.\d+)?$/.test(t);
const UNIT_WORDS = new Set(UNITS.flatMap(([u]) => u.split(" ")));

// A time starting at token i, with how many tokens it uses.
const timeAt = (tokens: string[], i: number): { time: VoiceTime; length: number } | null => {
  // Relative: N minutes/seconds ago
  const n = tokens[i] === "a" ? 1 : isNumber(tokens[i]) ? Number(tokens[i]) : null;
  if (n !== null && tokens[i + 2] === "ago") {
    const unit = tokens[i + 1];
    if (/^(minute|minutes|min|mins)$/.test(unit)) return { time: { secondsAgo: n * 60 }, length: 3 };
    if (/^(second|seconds|sec|secs)$/.test(unit)) return { time: { secondsAgo: n }, length: 3 };
  }

  if (tokens[i] !== "at") return null;
  let hours: number | null = null;
  let minutes: number | null = null;
  let used = 0;
  const a = tokens[i + 1];
  const b = tokens[i + 2];
  // "at quarter past 2", "at half past two", "at quarter to three"
  const spoken = tokens[i + 1] === "a" ? 1 : 0;
  const part = tokens[i + 1 + spoken];
  const relation = tokens[i + 2 + spoken];
  const hour = tokens[i + 3 + spoken];
  if ((part === "quarter" || part === "half") && (relation === "past" || relation === "to") && /^\d{1,2}$/.test(hour ?? "")) {
    const offset = part === "quarter" ? 15 : 30;
    if (!(part === "half" && relation === "to")) {
      hours = relation === "past" ? Number(hour) : (Number(hour) + 23) % 24;
      minutes = relation === "past" ? offset : 60 - offset;
      used = 3 + spoken;
    }
  } else if (a && /^\d{1,2}:\d{2}$/.test(a)) {
    [hours, minutes] = a.split(":").map(Number);
    used = 1;
  } else if (a && /^\d{3,4}$/.test(a) && !UNIT_WORDS.has(b ?? "")) {
    hours = Math.floor(Number(a) / 100);
    minutes = Number(a) % 100;
    used = 1;
  } else if (a && /^\d{1,2}$/.test(a) && b && /^\d{1,2}$/.test(b) && !UNIT_WORDS.has(tokens[i + 3] ?? "")) {
    hours = Number(a);
    minutes = Number(b);
    used = 2;
  }
  if (hours === null || minutes === null) return null;
  const meridiem = tokens[i + 1 + used];
  let twelveHour = hours >= 1 && hours <= 12;
  if (meridiem === "pm" || meridiem === "am") {
    if (meridiem === "pm" && hours < 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    used += 1;
    twelveHour = false;
  }
  if (hours > 23 || minutes > 59) return null;
  const clock = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  return { time: twelveHour ? { clock, twelveHour: true } : { clock }, length: 1 + used };
};

interface TimeSpan {
  time: VoiceTime;
  start: number;
  end: number;
}

const findTimes = (tokens: string[]): TimeSpan[] => {
  const times: TimeSpan[] = [];
  for (let i = 0; i < tokens.length; ) {
    const found = timeAt(tokens, i);
    if (found) {
      times.push({ time: found.time, start: i, end: Math.min(tokens.length, i + found.length) });
      i += found.length;
    } else {
      i += 1;
    }
  }
  return times;
};

// How long the resus has been going: "for 10 minutes", "10 minutes", "10 minutes in", "half an hour in".
const durationAt = (tokens: string[], i: number): { seconds: number; length: number } | null => {
  const start = tokens[i] === "for" ? i + 1 : i;
  if (!isNumber(tokens[start])) return null;
  const n = Number(tokens[start]);
  let unitIndex = start + 1;
  if (tokens[unitIndex] === "an" || tokens[unitIndex] === "a") unitIndex += 1;
  let seconds: number;
  if (/^(minute|minutes|min|mins)$/.test(tokens[unitIndex] ?? "")) seconds = n * 60;
  else if (/^(hour|hours)$/.test(tokens[unitIndex] ?? "")) seconds = n * 3600;
  else return null;
  let end = unitIndex + 1;
  if (tokens[end] === "in" || tokens[end] === "into") end += 1;
  return { seconds, length: end - i };
};

const findPhrase = (tokens: string[], phrases: string[]): { start: number; end: number } | null => {
  for (let i = 0; i < tokens.length; i++) {
    for (const phrase of phrases) {
      const length = matchAt(tokens, i, phrase);
      if (length) return { start: i, end: i + length };
    }
  }
  return null;
};

// ---------------------------------------------------------------------------------------------
// Mishearings that depend on the words around them

const DRUG_WORDS = new Set(PHRASES.filter(([, k]) => k.type === "drug" || k.type === "otherDrug").map(([p]) => p.split(" ")[0]));
const OXYGEN_WORDS = new Set(["oxygen", "o2", "fio2", "flow"]);
// How "ROSC" comes out, by itself or as "patient is…", "we have…", with nothing else in the phrase.
const ROSC_SOUNDS = new Set(["risk", "ross", "roque", "rusk", "rock", "rosque", "roscoe"]);
const mayBeROSC = (tokens: string[]): boolean =>
  ROSC_SOUNDS.has(tokens[tokens.length - 1]) &&
  ["", "log", "patient is", "patient has", "the patient has", "we have", "we have got", "got"].includes(tokens.slice(0, -1).join(" "));
// Never taken from one of the recogniser's other readings: a guess on top of a guess.
const MISHEARING_PHRASES = [
  "i m adore and", "i m adore on", "i am adore and", "sicily", "log gel", "eye gel", "entitled", "end title",
  "and tidal", "in tidal", "and title", "in title", "steamy", "stemmy", "set", "sets", "stats", "shot", "shots",
];

// What recognition has been seen to write, and what was said. "|" separates alternatives, "#" is any number,
// and "=" keeps the word as it was. Only ever wording that couldn't sensibly mean anything else there.
const REWRITES = ([
  ["canula|canulla|cannulla|cannular", "cannula"],
  ["# nls", "= ml"],
  ["# sharks|shops", "= shocks"],
  ["rhythm shack|shag|shake|chick|chack", "= check"],
  ["shop|shack|shark|chalk delivered|given", "shock delivered"],
  ["no shock advice", "no shock advised"],
  ["recess started", "resus started"],
  ["free alert", "pre alert"],
  ["# jules|jewels|goals", "= joules"],
  ["to|too 50 ml|mls", "to"],
  ["into baited|bated", "intubated"],
  ["pray alert", "pre alert"],
  ["pray a lot given", "pre alert given"],
  ["love fluids", "log fluids"],
  ["thoraco stomy", "thoracostomy"],
  ["thoraco stomies", "thoracostomies"],
  ["an exam|amick acid", "tranexamic acid"],
  ["exam|amick acid", "tranexamic acid"],
  ["lift|lyft hand|arm|forearm|wrist|tibia|humerus|leg|ac", "left ="],
  ["ion|island left|right tibia|tibial|humerus|humeral", "io = ="],
  ["i own left|right tibia|tibial|humerus|humeral", "io = ="],
  ["check|is|was|still a sisterly", "= asystole"],
  ["check|is|was|still sisterly|sicily", "= asystole"],
  ["rhythm check|is|was pda|pa", "= = pea"],
  ["rhythm check was|is pda|pa", "= = = pea"],
  ["patient is in pda|pa", "= = = pea"],
  ["is|still|in a pda", "= = pea"],
  ["still|in pda", "= pea"]
] as [string, string][]).map(([pattern, replacement]) => ({
  pattern: pattern.split(" ").map((w) => w.split("|")),
  replacement: replacement.split(" "),
}));

const rewrite = (tokens: string[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; ) {
    const rule = REWRITES.find(
      ({ pattern }) =>
        i + pattern.length <= tokens.length &&
        pattern.every((words, k) => (words[0] === "#" ? isNumber(tokens[i + k]) : words.includes(tokens[i + k]))),
    );
    if (!rule) {
      out.push(tokens[i]);
      i += 1;
      continue;
    }
    // An "=" before any new word is the word in that place; one after is counted from the end.
    const shift = rule.pattern.length - rule.replacement.length;
    const before = (k: number) => rule.replacement.slice(0, k).every((w) => w === "=");
    rule.replacement.forEach((word, k) => out.push(word === "=" ? tokens[i + (before(k) ? k : k + shift)] : word));
    i += rule.pattern.length;
  }
  return out;
};

const correctMishearings = (heard: string[]): string[] => {
  // Only as the whole phrase: "a boy aged 3 arrested" is an age.
  if (["3 arrested", "patient 3 arrested", "patient has 3 arrested"].includes(heard.join(" "))) return ["re", "arrested"];
  const tokens = rewrite(heard);
  const hasECG = tokens.some((t) => ["lead", "leads", "ecg"].includes(t));
  const hasHistory = findPhrase(tokens, HISTORY_MARKERS) !== null;
  return tokens.map((t, i) => {
    if (t === "sicily") return tokens.length === 1 ? "asystole" : t;
    if (t === "steamy" || t === "stemmy") return hasECG || tokens.length === 1 ? "stemi" : t;
    if (["semi", "demi", "timmy", "tammy"].includes(t)) {
      return hasECG && ["shows", "showing", "is", "no", "a"].includes(tokens[i - 1] ?? "") ? "stemi" : t;
    }
    // A short "s" word then a believable percentage, at the start: nothing else is said that way.
    if (["sad", "such", "send", "sass", "sets", "sabse", "sack", "sacks", "says", "sat"].includes(t)) {
      const value = Number(tokens[1]);
      if (i !== 0 || !isNumber(tokens[1]) || value < 70 || value > 100 || tokens[2] !== "percent") return t;
      // "88 percent on oxygen" is a reading; "100 percent oxygen" is the oxygen.
      return tokens[3] === "on" || !tokens.slice(3).some((w) => OXYGEN_WORDS.has(w)) ? "sats" : t;
    }
    if (t === "set" || t === "stats") {
      const at = ["is", "are", "of", "at"].includes(tokens[i + 1] ?? "") ? i + 2 : i + 1;
      if (!isNumber(tokens[at])) return t;
      const value = Number(tokens[at]);
      if (t === "stats") return value >= 1 && value <= 100 ? "sats" : t;
      // "Set 96%" is a reading; "oxygen set 96%" is the oxygen.
      const near = tokens.slice(Math.max(0, i - 3), at + 4);
      return value >= 70 && value <= 100 && tokens[at + 1] === "percent" && !near.some((w) => OXYGEN_WORDS.has(w)) ? "sats" : t;
    }
    if (["shot", "shots", "shop", "shark", "sharks"].includes(t)) {
      // "One shot" among what was done before eResus is a shock, unless it's a drug or a gunshot.
      const before = tokens[i - 1];
      const count = before !== undefined && /^\d+$/.test(before) ? Number(before) : 0;
      const after = tokens[i + 1] ?? "";
      if (!hasHistory || count < 1 || count > 10 || ["of", "to", "in", "wound", "wounds"].includes(after)) return t;
      if (DRUG_WORDS.has(after) || DRUG_WORDS.has(tokens[i - 2] ?? "")) return t;
      return t === "shots" || t === "sharks" ? "shocks" : "shock";
    }
    return t;
  });
};

// "Add 10 minutes": the minutes and the tokens used.
const addedTime = (tokens: string[]): { minutes: number; start: number; end: number } | null => {
  for (let i = 0; i < tokens.length; i++) {
    // Only as the start of what's said: "adrenaline add 10 minutes ago" is a misheard "at" or "had".
    if (tokens[i] !== "add" || !tokens.slice(0, i).every((t) => ["log", "please", "not"].includes(t))) continue;
    const at = ["another", "extra", "on"].includes(tokens[i + 1] ?? "") ? i + 2 : i + 1;
    if (!/^\d+$/.test(tokens[at] ?? "") || Number(tokens[at]) === 0) continue;
    if (!["minute", "minutes", "min", "mins"].includes(tokens[at + 1] ?? "")) continue;
    if (["ago", "in", "into", "later"].includes(tokens[at + 2] ?? "")) continue;
    return { minutes: Number(tokens[at]), start: i, end: at + 2 };
  }
  return null;
};

// Anyone who isn't an ambulance resource, or time before one arrived.
const ARRIVAL_WORDS = new Set([
  "arrival", "arrived", "arriving", "arrive", "got", "husband", "wife", "son", "daughter", "mum", "dad", "mother", "father",
  "neighbour", "staff", "carer", "carers", "partner", "friend", "friends", "relative", "relatives", "witnessed",
]);

// Whether a shock was plainly said to have been delivered just now, so it can be logged even with no rhythm
// recorded. "Patient looks shocked" is a blood pressure, and "shot" is too often misheard to stand alone.
export const saysShockDelivered = (transcript: string): boolean => {
  const tokens = normalise(transcript);
  const plansAndHistory = [
    "set", "select", "ready", "next", "will", "charging", "charge", "going", "about", "need", "needs", "should", "cfr", "cfrs", "aed",
  ];
  if (tokens.some((t) => plansAndHistory.includes(t) || ARRIVAL_WORDS.has(t))) return false;
  if (findPhrase(tokens, HISTORY_MARKERS) || findPhrase(tokens, DOWNTIME_WITH_STARTED)) return false;
  const described = new Set([
    "is", "looks", "looking", "look", "been", "was", "seems", "appears", "very", "by", "be", "to", "clinically", "bit", "quite",
    "still", "not", "no", "never",
  ]);
  const between = new Set(["is", "was", "has", "been", "now", "number", "j", "joules", "at"]);
  return tokens.some((t, i) => {
    const before = tokens.slice(Math.max(0, i - 3), i);
    if (t === "shock") {
      if (before.some((w) => ["no", "not", "to", "never"].includes(w))) return false;
      // "Given" has to belong to the shock: "shock, adrenaline given" doesn't say it was.
      const said = tokens.slice(i + 1).find((w) => !between.has(w) && !isNumber(w));
      if (said === "delivered" || said === "given") return true;
      return [...before].reverse().find((w) => !["a", "one", "the", "1", "another"].includes(w)) === "delivered";
    }
    if (t === "shocked" || t === "defibrillated" || t === "defibbed") {
      return !before.some((w) => described.has(w)) && !tokens.slice(i + 1, i + 4).includes("by");
    }
    return false;
  });
};

// Whether this dose was said with its unit, rather than one being assumed.
export const saysDose = (dose: string, transcript: string): boolean =>
  findQuantities(correctMishearings(normalise(transcript))).some((q) => q.unit !== null && formatDose(q.value, q.unit) === dose);

// ---------------------------------------------------------------------------------------------
// The recogniser's other readings

export interface VoiceInterpretation {
  heard: string;
  parse: VoiceParse;
  // Set when the best reading had no command in it and another one did.
  takenAs: string | null;
}

// "Did you mean…?"
// A drug name that came out as other words ("a meal the wrong given"), offered to be confirmed by a tap or by
// saying yes. Never logged by itself: the sound is close, but it's still a guess.
export const suggestionFor = (candidates: string[]): string | null => {
  if (candidates.length === 0) return null;
  const { reason } = parseVoiceCommand(candidates[0]);
  if (reason !== "nothing" && reason !== "roscUnclear") return null;
  if (candidates.slice(0, 4).some((heard) => parseVoiceCommand(heard).reason === "roscUnclear")) return "ROSC";
  const guards = [QUESTION_STARTS, SUGGESTION_WORDS, NOT_GIVEN_BEFORE, NOT_GIVEN_AFTER, INSTRUCTION_BEFORE, INSTRUCTION_AFTER,
    new Set(["hand", "handover", "report", "update", "family", "oxygen", "airway"])];
  for (const heard of candidates.slice(0, 4)) {
    const words = correctMishearings(normalise(heard));
    if (words.length > 9 || words[words.length - 1] !== "given" || words.some((w) => guards.some((g) => g.has(w)))) continue;
    words.pop();
    while (words.length && ["second", "first", "another", "more", "of"].includes(words[0])) words.shift();
    let dose = "";
    let milligrams: number | null = null;
    const quantities = findQuantities(words);
    const quantity = quantities[quantities.length - 1];
    if (quantity?.unit && UNIT_FOR[quantity.unit] === "drug") {
      dose = ` ${formatDose(quantity.value, quantity.unit)}`;
      // A volume, or a dose per kilogram, can't be checked.
      const scale = ({ mg: 1, mcg: 0.001, g: 1000 } as Record<string, number>)[quantity.unit];
      if (scale === undefined) continue;
      milligrams = quantity.value * scale;
      words.splice(quantity.start, quantity.end - quantity.start);
    } else if (words.some((w) => isNumber(w))) continue;
    if (words.length < 1 || words.length > 5) continue;
    const heardSound = soundOf(words.join(""));
    const scored = [...Object.keys(SUGGESTABLE), ...LOOKALIKES]
      .map((name) => ({ name, by: difference(heardSound, soundOf(name)) }))
      .sort((a, b) => a.by - b.by);
    const closest = scored[0];
    const believable = SUGGESTABLE[closest.name];
    if (closest.by > 0.25 || scored[1].by <= closest.by || !believable) continue;
    if (milligrams !== null && (milligrams < believable[0] || milligrams > believable[1])) continue;
    return `${closest.name}${dose} given`;
  }
  return null;
};

export const isConfirmation = (transcript: string): boolean =>
  ["yes", "yeah", "yep", "yes please", "confirm", "confirmed", "correct", "that is right", "yes log it", "log it", "yes confirm"].includes(
    normalise(transcript).join(" "),
  );

export const isRejection = (transcript: string): boolean =>
  ["no", "nope", "no thanks", "wrong", "that is wrong", "incorrect", "no remove it", "remove it"].includes(normalise(transcript).join(" "));

// Adult doses in mg that would be believable, so "ketamine 600 micrograms" is never offered.
const SUGGESTABLE: Record<string, [number, number]> = {
  adrenaline: [0.01, 5],
  amiodarone: [150, 900],
  lidocaine: [20, 200],
  atropine: [0.1, 3],
  naloxone: [0.1, 4],
  ketamine: [5, 400],
  midazolam: [0.5, 20],
  fentanyl: [0.01, 0.5],
  rocuronium: [20, 200],
  suxamethonium: [20, 250],
  tenecteplase: [20, 60],
  alteplase: [10, 100],
  hydrocortisone: [50, 300],
  ondansetron: [4, 8],
  flumazenil: [0.1, 1],
  "tranexamic acid": [500, 2000],
  noradrenaline: [0.005, 20],
};
// Drugs eResus doesn't list by voice: when one of these is closest, nothing is offered.
const LOOKALIKES = ["aspirin", "metaraminol", "ephedrine", "paracetamol", "heparin", "clopidogrel", "ticagrelor", "furosemide",
  "diazepam", "lorazepam", "chlorphenamine", "benzylpenicillin", "ceftriaxone", "cefotaxime", "amoxicillin", "aminophylline",
  "mannitol", "metoprolol", "labetalol", "esmolol", "vasopressin", "dobutamine", "etomidate", "thiopental", "glyceryl trinitrate",
  "metoclopramide", "cyclizine", "dexamethasone", "levetiracetam", "phenytoin", "digoxin", "adenosine", "morphine", "propofol",
  "glucagon", "insulin", "fibrinogen", "magnesium", "calcium", "oxytocin", "ergometrine",
  // Ordinary words that sound close to one.
  "medicine", "medication", "medicines", "training", "morning", "mandarin", "madeira"];

// The consonants as they sound, so words that sound alike look alike: "amiodarone" and "a me order on" are MDRN, MRDRN.
const soundOf = (text: string): string[] => {
  let s = text.toLowerCase().replace(/[^a-z]/g, "");
  for (const [from, to] of [["ph", "f"], ["th", "d"], ["sch", "x"], ["sh", "x"], ["ch", "x"], ["ck", "k"], ["qu", "k"], ["ng", "n"],
    ["ce", "s"], ["ci", "s"], ["cy", "s"]]) s = s.split(from).join(to);
  const same: Record<string, string> = { c: "k", q: "k", g: "k", z: "s", t: "d", p: "b", v: "f", j: "x" };
  const out: string[] = [];
  for (const letter of s) {
    if ("aeiouwhy".includes(letter)) continue;
    const heard = same[letter] ?? letter;
    if (out[out.length - 1] !== heard) out.push(heard);
  }
  return out;
};

// 0 the same, 1 nothing alike. Must start alike, and short words are never close enough.
const difference = (a: string[], b: string[]): number => {
  if (a.join("") === b.join("")) return 0;
  if (a.length < 3 || b.length < 4 || a[0] !== b[0]) return 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length] / Math.max(a.length, b.length);
};

const canComeFromOtherReading = (action: VoiceAction): boolean =>
  ["drug", "otherDrug", "analyse", "rhythm", "shock", "airway", "access", "etco2"].includes(action.type) ||
  (action.type === "observation" && action.value !== "No STEMI");

// Candidates are best first. Another reading is only used when the best has no command at all, nothing in it
// suggests a question, an instruction or a "not", and every reading with a command says exactly the same.
export const interpretVoice = (candidates: string[]): VoiceInterpretation => {
  const best = candidates[0] ?? "";
  const parse = parseVoiceCommand(best);
  const plain = { heard: best, parse, takenAs: null };
  const guards = [QUESTION_STARTS, SUGGESTION_WORDS, NOT_GIVEN_BEFORE, NOT_GIVEN_AFTER, INSTRUCTION_BEFORE, INSTRUCTION_AFTER];
  if (parse.reason !== "nothing" || normalise(best).some((w) => guards.some((g) => g.has(w)))) return plain;

  let agreed: { text: string; parse: VoiceParse } | null = null;
  for (const text of candidates.slice(1, 9)) {
    const other = parseVoiceCommand(text);
    if (other.reason === "nothing") continue;
    if (other.reason !== null || !other.actions.every(canComeFromOtherReading)) return plain;
    if (findPhrase(normalise(text), MISHEARING_PHRASES)) return plain;
    if (agreed && JSON.stringify(agreed.parse) !== JSON.stringify(other)) return plain;
    // A drug needs "given" to have been heard in both: "another line in" isn't "adrenaline in".
    const isDrug = other.actions.some((a) => a.type === "drug" || a.type === "otherDrug");
    if (isDrug && !(normalise(text).includes("given") && normalise(best).includes("given"))) return plain;
    agreed ??= { text, parse: other };
  }
  return agreed ? { heard: best, parse: agreed.parse, takenAs: agreed.text } : plain;
};

// ---------------------------------------------------------------------------------------------
// Parsing

interface Mention {
  kind: Kind;
  start: number;
  end: number; // exclusive
  quantities: Quantity[];
  count?: number;
}

interface Quantity {
  value: number;
  unit: string | null;
  start: number;
  end: number;
}

const matchAt = (tokens: string[], i: number, phrase: string): number => {
  const words = phrase.split(" ");
  for (let k = 0; k < words.length; k++) if (tokens[i + k] !== words[k]) return 0;
  return words.length;
};

const findQuantities = (tokens: string[]): Quantity[] => {
  const quantities: Quantity[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isNumber(tokens[i])) continue;
    let unit: string | null = null;
    let length = 1;
    for (const [phrase, canonical] of UNITS) {
      const matched = matchAt(tokens, i + 1, phrase);
      if (matched) {
        unit = canonical;
        length += matched;
        break;
      }
    }
    // "20 g" beside a cannula is its gauge; anywhere else it's grams.
    const number = Number(tokens[i]);
    if (unit === "g" && tokens[i + 1] === "g" && number >= 14 && number <= 26 &&
        tokens.some((t) => ["iv", "cannula", "cannulated", "venflon", "io"].includes(t)) &&
        !tokens.some((t) => DRUG_WORDS.has(t) || t === "glucose" || t === "dextrose")) {
      unit = "G";
    }
    if (unit && UNIT_FOR[unit] === "drug") {
      for (const phrase of PER_KG) {
        const matched = matchAt(tokens, i + length, phrase);
        if (matched) {
          unit += "/kg";
          length += matched;
          break;
        }
      }
    }
    quantities.push({ value: Number(tokens[i]), unit, start: i, end: i + length });
  }
  return quantities;
};

// Tokens between two spans, not counting filler words.
const gapBetween = (tokens: string[], a: { start: number; end: number }, b: { start: number; end: number }) => {
  const [from, to] = a.end <= b.start ? [a.end, b.start] : a.start >= b.end ? [b.end, a.start] : [0, 0];
  return tokens.slice(from, to).filter((t) => !FILLERS.has(t)).length;
};

const MAX_GAP: Record<Kind["type"], number> = {
  drug: 2, otherDrug: 2, shock: 2, etco2: 2, access: 4, analyse: 0, rhythm: 0, rosc: 0, undo: 0, airway: 0,
  procedure: 0, trauma: 0, observation: 0, rearrest: 0, preAlert: 0, note: 0,
};

const kindKey = (kind: Kind) => JSON.stringify(kind);

export const parseVoiceCommand = (transcript: string): VoiceParse => {
  const nothing = (reason: VoiceReason): VoiceParse => ({ actions: [], time: null, reason });
  const all = correctMishearings(normalise(transcript));
  if (all.length === 0) return nothing("nothing");
  if (QUESTION_STARTS.has(all[0])) return nothing("question");
  const opening = all.slice(0, 4);
  if (opening.some((w, i) => i + 1 < opening.length && QUESTION_PAIRS.some(([a, b]) => a === w && b === opening[i + 1]))) {
    return nothing("question");
  }
  // The app's own spoken prompts ("Consider adrenaline", "Consider second dose of amiodarone") can be picked
  // up by hands-free listening; a suggestion is never a record that something was given.
  if (all.some((w) => SUGGESTION_WORDS.has(w))) return nothing("notGiven");

  if (findPhrase(all, DOWNTIME_PHRASES)) return nothing("downtime");
  if (mayBeROSC(all)) return nothing("roscUnclear");

  // A handover names when the arrest was confirmed. Its time belongs to that, not to the actions.
  const removed = new Set<number>();
  const removeRange = (from: number, to: number) => {
    for (let k = from; k < to; k++) removed.add(k);
  };
  let startedTime: VoiceTime | null = null;
  let isHandover = false;
  // "Add 10 minutes" moves the clock; what's said with it is taken as usual.
  let addedMinutes: VoiceAction | null = null;
  const added = addedTime(all);
  if (added) {
    if (added.start > 0 && NOT_GIVEN_BEFORE.has(all[added.start - 1])) return nothing("notGiven");
    const unclear = all.some((t) => ARRIVAL_WORDS.has(t)) || findPhrase(all, [...DOWNTIME_WITH_STARTED, "before we", "before crew"]) !== null;
    addedMinutes = { type: "addTime", minutes: added.minutes, sinceConfirmed: !unclear };
    removeRange(added.start, added.end);
  }
  const times = findTimes(all);
  const anchor = findPhrase(all, STARTED_ANCHORS);
  if (anchor) {
    if (findPhrase(all, DOWNTIME_WITH_STARTED)) return nothing("downtime");
    removeRange(anchor.start, anchor.end);
    const t =
      times.find((t) => t.start >= anchor.end && t.start <= anchor.end + 5) ??
      times.find((t) => t.end <= anchor.start && t.end >= anchor.start - 3);
    if (t) {
      startedTime = t.time;
      isHandover = true;
      removeRange(t.start, t.end);
    } else {
      for (let i = anchor.end; i < Math.min(all.length, anchor.end + 5); i++) {
        const d = durationAt(all, i);
        if (!d) continue;
        startedTime = { secondsAgo: d.seconds };
        isHandover = true;
        removeRange(i, i + d.length);
        break;
      }
    }
  }
  // "we're 10 minutes in", "10 minutes into the resus"
  if (!startedTime) {
    for (let i = 0; i < all.length; i++) {
      const d = removed.has(i) ? null : durationAt(all, i);
      if (!d || !["in", "into"].includes(all[i + d.length - 1])) continue;
      startedTime = { secondsAgo: d.seconds };
      isHandover = true;
      removeRange(i, i + d.length);
      break;
    }
  }
  // Two ways of saying when it started would count the time twice.
  if (startedTime && addedMinutes) return nothing("conflict");
  const otherTimes = times.filter((t) => !removed.has(t.start));
  if (otherTimes.length > 1) return nothing("conflict");
  const time = otherTimes[0]?.time ?? null;
  if (otherTimes[0]) removeRange(otherTimes[0].start, otherTimes[0].end);
  const tokens = all.filter((_, i) => !removed.has(i));
  // Where the time was said, among the remaining words: in a handover it belongs to the drug just before it.
  const timePosition = otherTimes[0] ? all.slice(0, otherTimes[0].start).filter((_, i) => !removed.has(i)).length : null;
  const hasHistoryMarker = findPhrase(tokens, HISTORY_MARKERS) !== null;

  // Find mentions, longest phrase first at each position.
  const mentions: Mention[] = [];
  for (let i = 0; i < tokens.length; ) {
    let best: { length: number; kind: Kind } | null = null;
    for (const [phrase, kind] of PHRASES) {
      const length = matchAt(tokens, i, phrase);
      if (length && (!best || length > best.length)) best = { length, kind };
    }
    // A flush isn't a fluid bolus: "saline flush" logs nothing.
    if (best && tokens[i + best.length]?.startsWith("flush")) best = null;
    if (best) {
      mentions.push({ kind: best.kind, start: i, end: i + best.length, quantities: [] });
      i += best.length;
    } else {
      i += 1;
    }
  }

  // Counts ("2 shocks", "adrenaline x2", "shocked 3 times", "two doses of amio") mean given before, times unknown.
  // A count of 1 outside a handover is just the thing being done now, so its number stays a dose.
  const countTokens = new Set<number>();
  mentions.forEach((m, index) => {
    if (m.kind.type !== "drug" && m.kind.type !== "shock") return;
    const found = countAround(tokens, m, index > 0 ? mentions[index - 1].end : null);
    if (!found || !(isHandover || hasHistoryMarker || found.count > 1)) return;
    m.count = found.count;
    found.used.forEach((k) => countTokens.add(k));
  });

  // Attach each number to the nearest mention it can belong to; ties go to the earlier mention.
  for (const quantity of findQuantities(tokens)) {
    if (countTokens.has(quantity.start)) continue;
    if (mentions.some((m) => quantity.start >= m.start && quantity.start < m.end)) continue;
    let best: { mention: Mention; gap: number } | null = null;
    for (const mention of mentions) {
      const type = mention.kind.type;
      const takesBareNumber =
        ["drug", "shock", "etco2"].includes(type) || (type === "otherDrug" && DEFAULT_UNIT[(mention.kind as { drug: string }).drug] !== undefined);
      if (quantity.unit ? unitType(quantity.unit) !== (type === "otherDrug" ? "drug" : type) : !takesBareNumber) continue;
      const gap = gapBetween(tokens, quantity, mention);
      if (gap > MAX_GAP[type] || (!quantity.unit && gap > 0)) continue;
      if (!best || gap < best.gap) best = { mention, gap };
    }
    best?.mention.quantities.push(quantity);
  }

  // Drop mentions that are plans, negatives or instructions.
  let droppedAsInstruction = false;
  let droppedAsNotGiven = false;
  // A negative or plan word applies to the mention next to it. If it might also reach past another
  // mention ("preparing adrenaline, amiodarone", "adrenaline, amiodarone due"), the phrase is refused.
  let unclearNegation = false;
  const kept = mentions.filter((m, index) => {
    if (m.kind.type === "undo" || m.kind.type === "access") return true;
    // A reading is a reading ("12 lead, no STEMI"); a missing number is handled when it's built.
    if (m.kind.type === "observation") return true;
    // "He was shocked by the neighbour", "by the news": not a shock being delivered now.
    if (
      m.kind.type === "shock" &&
      tokens[m.end] === "by" &&
      tokens[m.end - 1] === "shocked" &&
      m.count === undefined &&
      !["cfr", "crew", "aed", "us", "me"].includes(tokens[m.end + 1] ?? "")
    ) {
      droppedAsNotGiven = true;
      return false;
    }
    // "Two more minutes then rhythm check" is a plan.
    if (
      m.kind.type === "analyse" &&
      ["then", "than", "until", "till", "to"].includes(tokens[m.start - 1] ?? "") &&
      ["minute", "minutes", "seconds"].includes(tokens[m.start - 2] ?? "")
    ) {
      droppedAsNotGiven = true;
      return false;
    }
    const previousEnd = index > 0 ? mentions[index - 1].end : 0;
    const nextStart = index + 1 < mentions.length ? mentions[index + 1].start : tokens.length;
    const before = tokens.slice(Math.max(previousEnd, m.start - 2), m.start);
    const after = tokens.slice(m.end, Math.min(nextStart, m.end + 2));
    if (before.some((w) => INSTRUCTION_BEFORE.has(w)) || after.some((w) => INSTRUCTION_AFTER.has(w))) {
      droppedAsInstruction = true;
      return false;
    }
    if (before.some((w) => NOT_GIVEN_BEFORE.has(w)) || after.some((w) => NOT_GIVEN_AFTER.has(w))) {
      droppedAsNotGiven = true;
      return false;
    }
    const wideBefore = tokens.slice(Math.max(0, m.start - 2), m.start);
    const wideAfter = tokens.slice(m.end, m.end + 2);
    if (
      wideBefore.some((w) => NOT_GIVEN_BEFORE.has(w) || INSTRUCTION_BEFORE.has(w)) ||
      wideAfter.some((w) => NOT_GIVEN_AFTER.has(w) || INSTRUCTION_AFTER.has(w))
    ) {
      unclearNegation = true;
    }
    return true;
  });
  if (unclearNegation) return nothing("notGiven");

  // Build actions, merging repeats and refusing contradictions.
  const actions: VoiceAction[] = [];
  const history: VoiceAction[] = [];
  let rhythmIndex = -1;
  let earlierRhythmIndex = -1;
  const drugIndex = new Map<string, number>();
  let shockIndex = -1;
  // In a handover, only the drug said just before the time is timed; the others are times unknown.
  const timedDrugMention =
    timePosition === null ? null : [...kept].reverse().find((m) => m.kind.type === "drug" && m.end <= timePosition) ?? null;

  const addGiven = (item: GivenItem, count: number): boolean => {
    const existing = history.find((a) => a.type === "given" && a.item === item) as Extract<VoiceAction, { type: "given" }> | undefined;
    if (existing) return existing.count === count;
    history.push({ type: "given", item, count });
    return true;
  };

  for (const m of kept) {
    const kind = m.kind;
    switch (kind.type) {
      case "drug": {
        const q = m.quantities[0];
        const dose = q ? formatDose(q.value, q.unit ?? "mg") : null;
        if (m.count !== undefined && (isHandover || hasHistoryMarker || m.count > 1)) {
          if (!isHandover && !hasHistoryMarker) return nothing("countUnclear");
          // "adrenaline x2, last 4 minutes ago": the last dose has a time, the others don't.
          if (time && tokens.includes("last")) {
            if (m.count > 1 && !addGiven(kind.drug, m.count - 1)) return nothing("conflict");
          } else {
            if (!addGiven(kind.drug, m.count)) return nothing("conflict");
            break;
          }
        } else if (isHandover && m !== timedDrugMention) {
          if (!addGiven(kind.drug, 1)) return nothing("conflict");
          break;
        }
        const existing = drugIndex.get(kind.drug);
        if (existing !== undefined) {
          const prior = actions[existing] as Extract<VoiceAction, { type: "drug" }>;
          if (prior.dose && dose && prior.dose !== dose) return nothing("conflict");
          prior.dose ??= dose;
          break;
        }
        drugIndex.set(kind.drug, actions.length);
        actions.push({ type: "drug", drug: kind.drug, dose });
        break;
      }
      case "rhythm": {
        if (isHandover) {
          if (earlierRhythmIndex >= 0) {
            const prior = history[earlierRhythmIndex] as Extract<VoiceAction, { type: "earlierRhythm" }>;
            const merged = mergeRhythms(prior.rhythm, kind.rhythm);
            if (!merged) return nothing("conflict");
            prior.rhythm = merged;
          } else {
            earlierRhythmIndex = history.length;
            history.push({ type: "earlierRhythm", rhythm: kind.rhythm });
          }
          break;
        }
        if (rhythmIndex >= 0) {
          const prior = actions[rhythmIndex] as Extract<VoiceAction, { type: "rhythm" }>;
          const merged = mergeRhythms(prior.rhythm, kind.rhythm);
          if (!merged) return nothing("conflict");
          prior.rhythm = merged;
          break;
        }
        rhythmIndex = actions.length;
        actions.push({ type: "rhythm", rhythm: kind.rhythm });
        break;
      }
      case "shock": {
        // A single shock outside a handover is one just delivered, as before.
        if (isHandover || (m.count !== undefined && (m.count > 1 || hasHistoryMarker))) {
          if (!isHandover && !hasHistoryMarker) return nothing("countUnclear");
          if (!addGiven("shock", m.count ?? 1)) return nothing("conflict");
          break;
        }
        // "Shocks" with no number isn't one shock just delivered.
        if (tokens.slice(m.start, m.end).join(" ") === "shocks" && !m.quantities.some((q) => q.unit === "J")) return nothing("countUnclear");
        const q = m.quantities[0];
        const energy = q && (q.unit === "J" || q.value >= 50) ? `${formatNumber(q.value)} J` : null;
        if (shockIndex >= 0) {
          const prior = actions[shockIndex] as Extract<VoiceAction, { type: "shock" }>;
          if (prior.energy && energy && prior.energy !== energy) return nothing("conflict");
          prior.energy ??= energy;
          break;
        }
        shockIndex = actions.length;
        actions.push({ type: "shock", energy });
        break;
      }
      case "access": {
        const window = tokens.slice(Math.max(0, m.start - 3), m.end + 3);
        const successful = !window.some((w) => ACCESS_FAILURE.has(w)) && tokens[m.start - 1] !== "no";
        const gaugeQuantity = m.quantities.find((q) => q.unit === "G");
        // "Adrenaline 1 mg IV", "IV fluids": the route a drug went by, not new access. Access is only
        // logged beside a drug when it's said outright ("IO in", "IV access", a gauge).
        const besideDrug =
          kept.some((o) => (o.kind.type === "drug" || o.kind.type === "otherDrug") && gapBetween(tokens, o, m) <= 3) ||
          window.some((w) => w.startsWith("fluid")) ||
          // "1 mg given IV" whose drug wasn't caught.
          (!kept.some((o) => o.kind.type === "drug" || o.kind.type === "otherDrug") &&
            findLocation(tokens, m) === null &&
            findQuantities(tokens).some((q) => ["mg", "mcg", "g"].includes(q.unit ?? "")));
        const after = tokens.slice(m.end, Math.min(tokens.length, m.end + 2));
        const saysAccess = window.some((w) => ACCESS_WORDS.has(w)) || after.includes("in") || gaugeQuantity !== undefined;
        if (besideDrug && !saysAccess) break;
        // An IO isn't put in a hand: that site was misheard.
        const site = findLocation(tokens, m);
        const impossible = kind.route === "IO" && /(hand|wrist|forearm|ac|ej|foot)$/i.test(site ?? "");
        actions.push({
          type: "access",
          route: kind.route,
          successful,
          gauge: gaugeQuantity ? `${formatNumber(gaugeQuantity.value)}G` : null,
          location: impossible ? null : site,
        });
        break;
      }
      case "etco2": {
        // The number after it is its reading: "7 ETCO2 5.6" is 5.6.
        // One before it might be the end of another reading ("BP 124 over 80, end tidal…").
        const afterReading = kept.some((o) => o.kind.type === "observation" && o.end <= m.start && m.start - o.end <= 5);
        const q = m.quantities.find((q) => q.start >= m.end) ?? m.quantities.find((q) => q.unit !== null || !afterReading);
        if (!q) break;
        actions.push({ type: "etco2", value: q.value, unit: (q.unit as "kPa" | "mmHg" | null) ?? null });
        break;
      }
      case "airway":
        actions.push({ type: "airway", device: kind.device });
        break;
      case "otherDrug": {
        // Before eResus: recorded as given then, time unknown.
        if (isHandover || hasHistoryMarker) {
          if (!addGiven(kind.drug, 1)) return nothing("conflict");
          break;
        }
        const defaultUnit = DEFAULT_UNIT[kind.drug];
        const q = m.quantities.find((q) => q.unit !== null) ?? (defaultUnit ? m.quantities[0] : undefined);
        const dose = q ? formatDose(q.value, q.unit ?? defaultUnit) : null;
        const prior = actions.find((a) => a.type === "otherDrug" && a.drug === kind.drug) as
          | Extract<VoiceAction, { type: "otherDrug" }>
          | undefined;
        if (prior) {
          if (prior.dose && dose && prior.dose !== dose) return nothing("conflict");
          prior.dose ??= dose;
          break;
        }
        actions.push({ type: "otherDrug", drug: kind.drug, dose });
        break;
      }
      case "procedure": {
        const base = kind.procedure;
        let names = [base];
        if (base === "Thoracostomy" || base === "Needle decompression") {
          // Only words belonging to this mention: "IO left humerus, needle right" is one needle, on the right.
          const index = Math.max(0, kept.indexOf(m));
          const from = Math.max(index > 0 ? kept[index - 1].end : 0, m.start - 3);
          const to = Math.min(index + 1 < kept.length ? kept[index + 1].start : tokens.length, m.end + 3);
          const after = tokens.slice(m.end, Math.max(m.end, to));
          // Before it, only "left needle", "right sided thoracostomy": never a side that belongs to a site.
          const near = tokens.slice(Math.max(from, m.start - 2), Math.max(from, m.start));
          const before = near.some((t) => SITE_WORDS.has(t)) ? [] : near;
          const isSide = (t: string) => t === "left" || t === "right";
          const hasBothSides = (words: string[]) => words.includes("left") && words.includes("right");
          const both =
            [...before, ...after].some((t) => ["bilateral", "both", "thoracostomies"].includes(t)) || hasBothSides(after) || hasBothSides(before);
          // The side said after it wins: in "IO left humerus, needle right" the "left" is the IO's.
          const side = after.find(isSide) ?? [...before].reverse().find(isSide);
          if (both) {
            names = base === "Thoracostomy" ? ["Thoracostomy (bilateral)"] : ["Needle decompression (left)", "Needle decompression (right)"];
          } else if (side) {
            names = [`${base} (${side})`];
          }
        }
        // A chest procedure without a side goes through as said, and is refused with a request for the side.
        const needsSide = names.length === 1 && (names[0] === "Thoracostomy" || names[0] === "Needle decompression");
        for (const name of names) {
          if ((isHandover || hasHistoryMarker) && !needsSide) {
            if (!addGiven(name, 1)) return nothing("conflict");
          } else if (!actions.some((a) => a.type === "procedure" && a.procedure === name)) {
            actions.push({ type: "procedure", procedure: name });
          }
        }
        break;
      }
      case "trauma":
        if (!actions.some((a) => a.type === "trauma")) actions.push({ type: "trauma" });
        break;
      case "rearrest":
      case "preAlert":
      case "note": {
        // Something happening now, never history in a handover.
        if (isHandover) break;
        const action: VoiceAction = kind.type === "note" ? { type: "note", text: kind.text } : { type: kind.type };
        if (!actions.some((a) => JSON.stringify(a) === JSON.stringify(action))) actions.push(action);
        break;
      }
      case "observation": {
        // Readings in a handover aren't current; leave them out.
        if (isHandover) break;
        const value = reading(kind.kind, tokens, m);
        if (value === null) break;
        // A MAP is logged with the blood pressures; one said alongside a full BP adds nothing.
        const said = kind.kind;
        const observed: ObservationKind = said === "map" ? "bp" : said;
        const prior = actions.find((a) => a.type === "observation" && a.kind === observed) as
          | Extract<VoiceAction, { type: "observation" }>
          | undefined;
        if (prior) {
          if (said === "map") break;
          if (prior.value.startsWith("MAP")) {
            prior.value = value;
            break;
          }
          if (prior.value !== value) return nothing("conflict");
          break;
        }
        actions.push({ type: "observation", kind: observed, value });
        break;
      }
      default: {
        // A rhythm check or ROSC mentioned in a handover is history, not something happening now.
        if (isHandover && kind.type !== "undo") break;
        // analyse, rosc and undo: merge immediate repeats.
        const last = actions[actions.length - 1];
        if (last && last.type === kind.type && kind.type !== "undo") break;
        actions.push({ type: kind.type } as VoiceAction);
      }
    }
  }

  // "65 year old male", "aged 70", "female": the patient's details, in a handover or on their own.
  const patient = patientDetails(tokens);
  if (patient) actions.push(patient);

  // A shock after a non-shockable rhythm makes no sense.
  const rhythm = rhythmIndex >= 0 ? (actions[rhythmIndex] as Extract<VoiceAction, { type: "rhythm" }>).rhythm : null;
  if (shockIndex >= 0 && rhythm && !["VF", "VT", "Shockable"].includes(rhythm)) return nothing("conflict");
  // Only one antiarrhythmic is used in an arrest.
  const givenItems = history.flatMap((a) => (a.type === "given" ? [a.item] : []));
  if (givenItems.includes("amiodarone") && givenItems.includes("lidocaine")) return nothing("conflict");
  // A time with nothing to apply it to was meant for something we didn't catch.
  if (time && actions.length === 0 && history.length > 0) return nothing("conflict");

  // Shocks first, so an antiarrhythmic given before eResus is timed against the full shock count.
  const isShockHistory = (a: VoiceAction) => a.type === "given" && a.item === "shock";
  const orderedHistory = [...history.filter(isShockHistory), ...history.filter((a) => !isShockHistory(a))];
  const result: VoiceAction[] = [
    ...(startedTime ? [{ type: "started" as const, time: startedTime }] : []),
    ...(addedMinutes ? [addedMinutes] : []),
    ...orderedHistory,
    ...actions,
  ];
  if (result.length === 0) {
    return nothing(droppedAsInstruction ? "instruction" : droppedAsNotGiven ? "notGiven" : "nothing");
  }
  return { actions: result, time: actions.length ? time : null, reason: null };
};

// The value said after a reading ("sats 96", "BP 110 over 70", "BM 6.2", "temp 36.4", "12 lead, no STEMI"),
// formatted as it's logged. Null when there's no believable number, so nothing is logged.
const reading = (kind: SaidReading, tokens: string[], span: { start: number; end: number }): string | null => {
  const number = (start: number, skipping: Set<string>): { value: number; at: number } | null => {
    for (let i = start, skipped = 0; i < tokens.length && skipped <= 2; i++, skipped++) {
      if (isNumber(tokens[i])) return { value: Number(tokens[i]), at: i };
      if (!FILLERS.has(tokens[i]) && !skipping.has(tokens[i])) return null;
    }
    return null;
  };
  const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
  // A target isn't a reading: "aim for sats 94 to 98", "keep the MAP above 65".
  const lead = tokens.slice(Math.max(0, span.start - 3), span.start);
  if (lead.some((t) => TARGET_WORDS.has(t) && (kind !== "bp" || t !== "over"))) return null;
  switch (kind) {
    case "ecg": {
      // One 12-lead per phrase, read from the whole of it ("no ST elevation on the 12 lead").
      const window = tokens;
      const index = window.findIndex(
        (t, i) => t === "stemi" || t === "nstemi" || ((t === "elevation" || t === "elevations") && i > 0 && window[i - 1] === "st"),
      );
      if (index < 0) return "Recorded, not yet interpreted";
      if (window[index] === "nstemi") return "No STEMI";
      // "N STEMI" could be either, and a wrong answer matters: ask again.
      if (index > 0 && ["n", "en", "an", "and", "end", "in"].includes(window[index - 1])) return null;
      // "No evidence of ST elevation", "no signs of a STEMI".
      const linking = ["evidence", "of", "signs", "sign", "any", "a", "st", "acute", "obvious", "clear", "definite", "significant"];
      const no = window.slice(0, index).lastIndexOf("no");
      if (no >= 0 && window.slice(no + 1, index).every((t) => linking.includes(t))) return "No STEMI";
      const before = window.slice(Math.max(0, index - 3), index);
      if (before.includes("no") || before.includes("not") || before.includes("non")) return "No STEMI";
      return before.some((t) => UNSURE_WORDS.has(t)) ? "Possible STEMI" : "STEMI";
    }
    case "bp": {
      const systolic = number(span.end, new Set(["of"]));
      if (!systolic || !within(systolic.value, 40, 300)) return null;
      const diastolic = number(systolic.at + 1, new Set(["over", "on", "by"]));
      if (diastolic && within(diastolic.value, 20, 200) && diastolic.value < systolic.value) {
        const map = Math.round((systolic.value + 2 * diastolic.value) / 3);
        return `${Math.trunc(systolic.value)}/${Math.trunc(diastolic.value)} (MAP ${map})`;
      }
      // Post-ROSC crews often have a systolic only; it must be called that, never a lone number.
      const near = tokens.slice(Math.max(0, span.start - 1), systolic.at + 2);
      return near.includes("systolic") ? `${Math.trunc(systolic.value)} systolic` : null;
    }
    case "map": {
      const found = number(span.end, new Set(["of"]));
      return found && within(found.value, 20, 200) ? `MAP ${Math.trunc(found.value)}` : null;
    }
    default: {
      const found = number(span.end, new Set(["of", "are", "percent", "degrees", "mmol"]));
      if (!found) return null;
      // "Sats 94 to 98" is a range, so a target.
      if (tokens[found.at + 1] === "to" && found.at + 2 < tokens.length && isNumber(tokens[found.at + 2])) return null;
      // Glucose near a drug unit or an instruction is the drug, not a BM ("glucose 10 percent 100 ml").
      if (kind === "glucose" && tokens.slice(Math.max(0, span.start - 3), found.at + 4).some((t) => GLUCOSE_DRUG_WORDS.has(t))) return null;
      const v = found.value;
      if (kind === "spo2") return within(v, 1, 100) ? `${Math.trunc(v)}%` : null;
      if (kind === "glucose") return within(v, 0.5, 50) ? `${formatNumber(v)} mmol/L` : null;
      return within(v, 13, 45) ? `${formatNumber(v)} °C` : null;
    }
  }
};

// A count next to a shock or drug mention, and the tokens it used.
const countAround = (
  tokens: string[],
  span: { start: number; end: number },
  previousEnd: number | null,
): { count: number; used: number[] } | null => {
  const integer = (i: number): number | null => {
    const t = tokens[i];
    if (t === undefined || !/^\d+$/.test(t)) return null;
    const n = Number(t);
    return n >= 1 && n <= 10 ? n : null;
  };
  // Before: "2 shocks", "two doses of adrenaline". Not a number straight after another mention,
  // which is that mention's dose or energy ("adrenaline 1 amiodarone 300", "shock 2 adrenaline").
  // A plural ("3 shocks") settles it either way.
  const isPlural = tokens.slice(span.start, span.end).some((t) => t === "shocks" || t === "adrenalines");
  const before = integer(span.start - 1);
  if (before !== null && (previousEnd !== span.start - 1 || isPlural)) return { count: before, used: [span.start - 1] };
  if (tokens[span.start - 1] === "of" && ["doses", "dose", "rounds", "lots"].includes(tokens[span.start - 2] ?? "")) {
    const n = integer(span.start - 3);
    if (n !== null) return { count: n, used: [span.start - 3, span.start - 2, span.start - 1] };
  }
  // After, allowing one filler: "shocked 3 times", "adrenaline x2", "adrenaline given twice"
  let i = span.end;
  if (["given", "was", "delivered"].includes(tokens[i] ?? "")) i += 1;
  const word = tokens[i];
  if (word !== undefined && COUNT_WORDS[word] !== undefined) return { count: COUNT_WORDS[word], used: [i] };
  const x = word?.match(/^x(\d+)$/);
  if (x && Number(x[1]) >= 1 && Number(x[1]) <= 10) return { count: Number(x[1]), used: [i] };
  if (word === "x" || word === "times") {
    const n = integer(i + 1);
    if (n !== null) return { count: n, used: [i, i + 1] };
  }
  const n = integer(i);
  if (n !== null && tokens[i + 1] === "times") return { count: n, used: [i, i + 1] };
  return null;
};

// A specific rhythm refines a general one ("shock advised, VF" -> VF); two different ones conflict.
const mergeRhythms = (
  a: Extract<VoiceAction, { type: "rhythm" }>["rhythm"],
  b: Extract<VoiceAction, { type: "rhythm" }>["rhythm"],
): Extract<VoiceAction, { type: "rhythm" }>["rhythm"] | null => {
  if (a === b) return a;
  const shockable = ["VF", "VT"];
  const nonShockable = ["PEA", "Asystole"];
  if (a === "Shockable" && shockable.includes(b)) return b;
  if (b === "Shockable" && shockable.includes(a)) return a;
  if (a === "Non-shockable" && nonShockable.includes(b)) return b;
  if (b === "Non-shockable" && nonShockable.includes(a)) return a;
  return null;
};

const findLocation = (tokens: string[], m: Mention): string | null => {
  const from = Math.max(0, m.start - 4);
  const to = Math.min(tokens.length, m.end + 4);
  for (let i = from; i < to; i++) {
    for (const [phrase, site] of SITES) {
      const length = matchAt(tokens, i, phrase);
      if (!length) continue;
      const side = tokens[i - 1] === "left" || tokens[i - 1] === "right" ? tokens[i - 1] : null;
      const label = side ? `${side} ${site}` : site;
      return label.charAt(0).toUpperCase() + label.slice(1);
    }
  }
  return null;
};

// Hands-free mode: finds the wake word and returns what follows it, or null if it wasn't said.
// Age only with a word that makes it an age, so "6 minutes" or "300 joules" never become one.
const patientDetails = (tokens: string[]): VoiceAction | null => {
  let age: string | null = null;
  for (let i = 0; i < tokens.length; i++) {
    if (!/^\d+$/.test(tokens[i])) continue;
    const n = Number(tokens[i]);
    if (n > 120) continue;
    const saysYears = ["year", "years", "yr", "yrs"].includes(tokens[i + 1] ?? "") && tokens[i + 2] === "old";
    if (saysYears || ["aged", "age"].includes(tokens[i - 1] ?? "")) {
      age = String(n);
      break;
    }
  }
  const sex = tokens.includes("female") ? "Female" : tokens.includes("male") ? "Male" : null;
  return age === null && sex === null ? null : { type: "patient", age, sex };
};

export const afterWakeWord = (transcript: string, wakeWord: WakeWord): string | null => {
  const tokens = normalise(transcript);
  for (let i = 0; i < tokens.length; i++) {
    for (const phrase of WAKE_WORDS[wakeWord]) {
      const length = matchAt(tokens, i, phrase);
      if (length) return tokens.slice(i + length).join(" ");
    }
  }
  // "Scribe" is often written "describe". Taken as the wake word only first, with a whole command after it.
  if (wakeWord === "scribe" && tokens[0] === "describe") {
    const rest = tokens.slice(1).join(" ");
    if (parseVoiceCommand(rest).reason === null) return rest;
  }
  return null;
};
