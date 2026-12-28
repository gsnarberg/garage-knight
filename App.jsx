import { useState, useEffect, useRef, useId, lazy, Suspense } from "react";

// ─────────────────────────────────────────────────────────────
//  THE ANTI-DEALERSHIP — Deal Decoder
//  Paste a dealer's numbers, see what you're really paying.
// ─────────────────────────────────────────────────────────────

export const money = (n) => "$" + Math.round(n).toLocaleString();

// Pure logic (unit-testable): turn raw deal inputs into a verdict.
export function num(v) { const n = parseFloat(String(v).replace(/[^0-9.]/g, "")); return isNaN(n) ? 0 : n; }
// Money/number inputs keep only digits and one decimal point, so pasting "$1,234" just works.
export const cleanNum = (v) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");

export const C = {
  bg: "#1b1915", panel: "rgba(255,255,255,0.03)", line: "rgba(255,255,255,0.08)",
  text: "#ede8dc", dim: "rgba(237,232,220,0.74)", faint: "rgba(237,232,220,0.62)",
  gold: "#cfaa5a", red: "#ec7f66", green: "#82ad6a",
};

// The Deal Decoder and Repair Check live in tools.jsx and load when first opened.
const tools = () => import("./tools.jsx");
const DealDecoder = lazy(() => tools().then((m) => ({ default: m.DealDecoder })));
const RepairCheck = lazy(() => tools().then((m) => ({ default: m.RepairCheck })));
const Loading = () => <div style={{ minHeight: "100vh", background: C.bg }} />;

// ─── STEP DEFINITIONS ───
const STEPS = [
  { id: "welcome", phase: "intro" },
  { id: "carHistory", phase: "history" },
  { id: "powertrain", phase: "power" },
  { id: "vibe", phase: "taste" },
  { id: "drive", phase: "visceral" },
  { id: "cabin", phase: "visceral" },
  { id: "hidden", phase: "hidden" },
  { id: "lifeFit", phase: "practical" },
  { id: "dealbreakers", phase: "practical" },
  { id: "financial", phase: "financial" },
  { id: "ownership", phase: "financial" },
  { id: "loading", phase: "results" },
  { id: "results", phase: "results" },
];

const PHASE_LABELS = {
  history: "Your Car Story",
  power: "Power Type",
  taste: "Visual Taste",
  visceral: "The Feel",
  hidden: "The Stuff People Miss",
  practical: "Life Fit",
  financial: "Smart Money",
  results: "Your Matches",
};

// The 93 hand-written featured cars live in featured-cars.js and load on demand.


// ─── WIDER CATALOG ───
// public/cars.json (built by scripts/build-catalog.mjs from fueleconomy.gov data) adds nearly
// every car version sold in the U.S. since 2010. It loads in the background during the quiz;
// if it can't load, the hand-written cars above still work on their own.
const CODES = { se: "sedan", su: "suv", h: "hatchback", co: "coupe", cv: "convertible", w: "wagon", t: "truck", m: "minivan",
  x: "connected", b: "balanced", s: "smooth", c: "commanding", sc: "sculpted", mi: "minimal", ag: "aggressive", re: "retro",
  ru: "rugged", el: "elegant", pr: "premium", qu: "quiet", te: "tech", vi: "visibility" };
const LEVEL = { h: "high", m: "mid", l: "low" };
export function expandCar([mi, model, fam, base, y0, y1, body, seats, pw, flags, mpg, range, lo, hi, drive, aes, cabin, r, avail, gaps], makes) {
  const make = makes[mi], years = gaps ? gaps.replace(/-/g, "–").replace(/,/g, ", ") : y0 === y1 ? String(y0) : y0 + "–" + y1;
  const split = (str) => (str ? str.split(",").map((k) => CODES[k]) : []);
  const kind = CODES[body] === "suv" ? "SUV" : CODES[body];
  return {
    name: make + " " + model, gen: true, fam: make + " " + fam, mm: [make, fam, base ? fam : null], years,
    avail: { b: "both", u: "used", n: "new" }[avail], priceLow: lo * 100, priceHigh: hi * 100, body: CODES[body], seats,
    drive: CODES[drive], aesthetic: split(aes), cabin: split(cabin), luxury: !!(flags & 4), awd: !!(flags & 1), manual: !!(flags & 2),
    reliability: LEVEL[r[0]], techComplexity: LEVEL[r[1]], depreciation: LEVEL[r[2]], efficiency: LEVEL[r[3]], uniqueness: LEVEL[r[4]],
    power: [{ g: "gas", h: "hybrid", e: "ev" }[pw]],
    mpg: mpg || null, range: range || null,
    visceral: (pw === "e" ? "Government efficiency rating: up to " + mpg + " MPGe (miles per gallon equivalent — how far it goes on electricity, compared with gas)" + (range ? ", with up to about " + range + " miles of range" : "") : "Government fuel rating: up to " + mpg + " MPG (miles per gallon), combined city and highway")
      + (flags & 1 ? ". Offered with all-wheel or four-wheel drive, so power can go to all four wheels" : "") + (flags & 2 ? ". Offered with a manual, so you shift the gears yourself" : "") + ".",
    watchOut: "We haven't written a hands-on review of this " + kind + " yet. The fuel numbers are official government ratings; the price and ratings are our estimates. Look up the exact year's recalls and reliability record before you commit.",
    proTip: "Ask for the vehicle history report, and have an independent mechanic do a pre-purchase inspection before you pay.",
  };
}
let CAR_DB = [], ALL_CARS = [], catalogMeta = null, catalogLoad = null, featuredLoad = null;
function applyCatalog(d) { ALL_CARS = CAR_DB.concat(d.cars.map((row) => expandCar(row, d.makes))); catalogMeta = d; }
function loadFeatured() {
  return (featuredLoad ||= import("./featured-cars.js").then((m) => { CAR_DB = m.CAR_DB; if (!catalogMeta) ALL_CARS = CAR_DB; })
    .catch(() => { featuredLoad = null; }));
}
function loadCatalog() {
  return (catalogLoad ||= loadFeatured().then(() => fetch("/cars.json")).then((r) => (r.ok ? r.json() : Promise.reject())).then(applyCatalog)
    .catch(() => { catalogLoad = null; })); // try again next time; the featured cars still work
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Keep only the best-scoring version of each model, so results aren't three flavors of one car.
export function bestPerFamily(list) {
  const seen = new Set();
  return list.filter((c) => { const f = c.fam || c.name; return !seen.has(f) && seen.add(f); });
}

// Longest aliases first so "Mercedes-Benz" wins over "Mercedes" and "Land Rover" over "Land".
const MAKE_ALIASES = [
  ["mercedes-benz", "mercedes-benz"], ["land rover", "land rover"], ["alfa romeo", "alfa romeo"],
  ["aston martin", "aston martin"], ["rolls-royce", "rolls-royce"], ["rolls royce", "rolls-royce"],
  ["chevrolet", "chevrolet"], ["volkswagen", "volkswagen"], ["mercedes", "mercedes-benz"],
  ["chevy", "chevrolet"], ["vw", "volkswagen"],
  ["toyota", "toyota"], ["honda", "honda"], ["mazda", "mazda"], ["subaru", "subaru"], ["nissan", "nissan"],
  ["hyundai", "hyundai"], ["kia", "kia"], ["ford", "ford"], ["jeep", "jeep"], ["bmw", "bmw"], ["audi", "audi"],
  ["lexus", "lexus"], ["porsche", "porsche"], ["genesis", "genesis"], ["volvo", "volvo"], ["acura", "acura"],
  ["tesla", "tesla"], ["rivian", "rivian"], ["lucid", "lucid"], ["polestar", "polestar"], ["cadillac", "cadillac"],
  ["lincoln", "lincoln"], ["buick", "buick"], ["gmc", "gmc"], ["ram", "ram"], ["dodge", "dodge"],
  ["chrysler", "chrysler"], ["infiniti", "infiniti"], ["jaguar", "jaguar"], ["mini", "mini"],
  ["mitsubishi", "mitsubishi"], ["maserati", "maserati"], ["bentley", "bentley"], ["ferrari", "ferrari"],
];
function makeKey(raw) {
  const n = String(raw || "").toLowerCase().trim();
  const hit = MAKE_ALIASES.find(([label]) => label === n);
  return hit ? hit[1] : n;
}
export function carMake(car) {
  if (car.mm && car.mm[0]) return makeKey(car.mm[0]);
  const name = String(car.name || "");
  const lower = name.toLowerCase();
  const hit = MAKE_ALIASES.find(([label]) => lower === label || lower.startsWith(label + " "));
  return hit ? hit[1] : makeKey(name.split(/[\s/]+/)[0]);
}
function displayMake(car) {
  if (car.mm && car.mm[0]) return car.mm[0];
  const name = String(car.name || "");
  const hit = MAKE_ALIASES.find(([label]) => name.toLowerCase().startsWith(label + " ") || name.toLowerCase() === label);
  if (!hit) return name.split(/[\s/]+/)[0];
  return name.slice(0, hit[0].length).replace(/\b\w/g, (c) => c.toUpperCase()).replace("Vw", "VW").replace("Bmw", "BMW").replace("Gmc", "GMC");
}
// A loved car that names exactly one make is an explicit brand request. Anything else
// (no brand, or several) should not fill the top 3 with one badge.
export function explicitMake(answers) {
  const text = (answers?.lovedCars || []).map((c) => c.name || "").join(" | ");
  if (!text.trim()) return null;
  const found = new Set();
  for (const [label, key] of MAKE_ALIASES) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|[^a-z])${escaped}(?:[^a-z]|$)`, "i").test(text)) found.add(key);
  }
  return found.size === 1 ? [...found][0] : null;
}
function brandNote(answers, car) {
  const make = displayMake(car);
  const cares = (answers.hiddenFactors || []).some((f) => f.startsWith("Reliability") || f.startsWith("Maintenance"));
  if (cares) return `${make} leads because you wanted something that holds up, and it was the closest match. The other two are different brands, so you can compare.`;
  return `${make} was the closest fit for what you described. The other two are different brands worth comparing, rather than three of the same badge.`;
}
// Top 3 from three makes whenever the eligible list has three makes, unless they
// named one brand. The leading car stays #1; skipped siblings can still show in "a few more".
export function selectTopThree(pool, answers) {
  const raw = pool.slice(0, 3);
  const locked = explicitMake(answers);
  let top = raw;
  // Distinct makes first. Repeat a make only to fill a slot when fewer than three
  // makes survive the hard constraints, or when they named one brand.
  if (!locked && pool.length) {
    top = [];
    const used = new Set();
    for (const car of pool) {
      const make = carMake(car);
      if (used.has(make)) continue;
      top.push(car);
      used.add(make);
      if (top.length === 3) break;
    }
    for (const car of pool) {
      if (top.length >= 3) break;
      if (!top.includes(car)) top.push(car);
    }
  }
  const shown = top.slice(0, 3);
  const lead = raw[0] ? carMake(raw[0]) : null;
  const threeMakes = new Set(shown.map(carMake)).size >= 3;
  const swept = threeMakes && lead && raw.filter((c) => carMake(c) === lead).length >= 2;
  return { top: shown, note: swept ? brandNote(answers, raw[0]) : null };
}

// Cars that also offer a hybrid variant (detected by name prefix; EVs set power explicitly)
const HYBRID_CAPABLE = ["Lexus ES", "Toyota Camry", "Honda Accord", "Jeep Wrangler",
  "Volvo XC90", "Lexus RX", "Toyota Land Cruiser", "Hyundai Santa Fe", "Honda CR-V", "BMW 3 Series", "Ford Maverick",
  "Toyota Sienna", "Chrysler Pacifica", "Toyota Corolla", "Hyundai Elantra", "Toyota Highlander"];
// Running-cost defaults. Fuel and electricity prices are U.S. averages from the
// Energy Information Administration, labeled with their dates. Miles match the
// 15,000-mile year the EPA uses for its own annual fuel-cost figure.
const RUN = {
  milesPerYear: 15000,
  gasPrice: 3.324,
  gasAsOf: "the week of December 21, 2026",
  kwhPrice: 0.1864,
  kwhAsOf: "October 2026",
  kwhPerGallon: 33.7,
};
function spacedName(name) {
  return String(name || "").replace(/([A-Za-z])(\d)/g, "$1 $2");
}
function epaRating(car) {
  if (car?.mpg) return { mpg: car.mpg, range: car.range || null, electric: (car.power || []).includes("ev"), sourceName: car.name };
  const want = [car?.name, spacedName(car?.name)].filter(Boolean);
  const hit = ALL_CARS.find((c) => c.gen && c.mpg && want.includes(c.name));
  if (!hit) return null;
  return { mpg: hit.mpg, range: hit.range || null, electric: (hit.power || []).includes("ev"), sourceName: hit.name };
}
function runningCost(car) {
  const epa = epaRating(car);
  if (!epa?.mpg) return null;
  const milesPerMonth = RUN.milesPerYear / 12;
  const monthly = epa.electric
    ? (milesPerMonth / epa.mpg) * RUN.kwhPerGallon * RUN.kwhPrice
    : (milesPerMonth / epa.mpg) * RUN.gasPrice;
  return { ...epa, monthly: Math.round(monthly), milesPerMonth };
}
function upkeepNote(reliability) {
  if (reliability === "high") return "Our upkeep rating: usually lower maintenance. This is a rating, not a repair bill.";
  if (reliability === "low") return "Our upkeep rating: often higher maintenance. This is a rating, not a repair bill.";
  if (reliability === "mid") return "Our upkeep rating: typical maintenance. This is a rating, not a repair bill.";
  return "We don't have an upkeep rating for this car.";
}
function readShare() {
  const p = new URLSearchParams(location.search);
  const cars = (p.get("shortlist") || "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 3);
  if (cars.length < 2) return null;
  const pay = ["finance", "lease", "cash"].includes(p.get("pay")) ? p.get("pay") : "finance";
  const cond = p.get("cond") === "new" ? "new" : "used";
  return { cars, pay, cond };
}
function shareLink(names, pay, cond) {
  const u = new URL(location.href);
  u.searchParams.set("shortlist", names.join("|"));
  u.searchParams.set("pay", pay);
  u.searchParams.set("cond", cond);
  return u.toString();
}
function findNamedCar(name) {
  const want = [name, spacedName(name)];
  return ALL_CARS.find((c) => want.includes(c.name)) || null;
}

function carPowertrains(car) {
  if (car.power) return car.power;
  if (HYBRID_CAPABLE.some(n => car.name.startsWith(n))) return ["gas", "hybrid"];
  return ["gas"];
}

// Cars that offer (or offered) a manual transmission. Few are left, so a "manual"
// dealbreaker is a strong *boost*, not a hard filter — we don't want to strand people.
const MANUAL_MODELS = ["MX-5", "GR86", "BRZ", "718", "Cayman", "M2", "Civic",
  "Corvette", "GTI", "Golf R", "Mustang GT", "Tacoma", "Nissan Z", "Camaro", "Challenger",
  "Elantra", "Mazda3", "Crosstrek", "WRX", "Supra", "Mini"];
function carHasManual(car) {
  if (car.gen) return car.manual;
  return MANUAL_MODELS.some(m => car.name.includes(m));
}
// Cars available with AWD/4WD. Virtually all SUVs and trucks offer it, plus these models.
const AWD_MODELS = ["Audi", "Outback", "Genesis", "Volvo", "Tesla", "Rivian", "Lucid",
  "Polestar", "Ioniq", "EV6", "Mach-E", "BMW 3 Series", "E-Class", "Acura TLX", "iX", "i4",
  "Sienna", "Pacifica", "WRX", "Altima", "Charger", "CT5"];
function carHasAWD(car) {
  if (car.gen) return car.awd;
  if (car.body === "suv" || car.body === "truck" || car.body === "minivan") return car.body === "suv" || car.body === "truck" ? true : car.name.includes("Sienna") || car.name.includes("Pacifica");
  return AWD_MODELS.some(m => car.name.includes(m));
}

// Infer the *character* of the cars a person says they loved, so we can steer
// the whole recommendation set toward that DNA (luxury, drive feel, body, look).
const LUX_BRANDS = ["mercedes", "benz", "bmw", "audi", "lexus", "porsche", "genesis",
  "jaguar", "cadillac", "lincoln", "infiniti", "acura", "volvo", "land rover", "range rover",
  "maserati", "bentley", "rolls", "aston", "ferrari", "lamborghini", "tesla", "rivian",
  "lucid", "polestar", "alfa romeo", "alfa"];
const SPORTY_HINTS = ["porsche", "corvette", "mustang", " m2", " m3", " m4", " m5", "miata",
  "mx-5", "mx5", "gti", "golf r", "brz", "gr86", " 86", "cayman", "911", "type r", "type-r",
  " si ", "amg", "supra", "370z", "350z", "z4", "boxster", "gt3", "shelby", "hellcat", "raptor"];
const RUGGED_HINTS = ["jeep", "wrangler", "bronco", "4runner", "raptor", "tacoma", "tundra",
  "truck", "land cruiser", "defender", "gladiator", "off-road", "offroad", "overland"];

function inferLovedProfile(lovedCars) {
  if (!lovedCars || !lovedCars.length) return null;
  const text = lovedCars.map(c => (c.name + " " + (c.loved || []).join(" ")).toLowerCase()).join(" | ");
  const profile = { luxury: 0, sporty: 0, rugged: 0, commanding: 0, comfort: 0, drives: {}, aesthetics: {}, bodies: {} };

  LUX_BRANDS.forEach(b => { if (text.includes(b)) profile.luxury += 1; });
  if (/luxur|premium|plush|opulent|first.class|high.end|upscale|refined|cosset/.test(text)) profile.luxury += 1;
  SPORTY_HINTS.forEach(h => { if (text.includes(h)) profile.sporty += 1; });
  RUGGED_HINTS.forEach(h => { if (text.includes(h)) profile.rugged += 1; });

  // Descriptor words people actually type (beyond brand/model names)
  if (/\bfast\b|quick|sporty|nimble|agile|handl|corner|grip|track|responsive|punchy|peppy|zippy|tight steering|pure fun|made me grin|thrill|exciting|exhilarat/.test(text)) profile.sporty += 1;
  if (/capable|rugged|off.?road|tough|go.?anywhere|trail|overland|4x4|four.?wheel|tow|haul|adventure/.test(text)) profile.rugged += 1;
  if (/visibility|see everything|sit.{0,5}high|commanding|sit.{0,5}tall|high.up|elevated/.test(text)) profile.commanding += 1;
  if (/quiet|smooth|comfort|serene|hush|isolat|cabin/.test(text)) profile.comfort += 1;

  // If a loved car matches one in our database, inherit its DNA.
  // Match on MODEL-distinctive tokens (not brand) so loving a "Toyota GR86"
  // doesn't accidentally inherit DNA from a Toyota 4Runner.
  const BRAND_WORDS = ["toyota", "honda", "mazda", "subaru", "kia", "hyundai", "ford",
    "chevrolet", "chevy", "volkswagen", "vw", "nissan", "jeep", "bmw", "audi", "lexus",
    "mercedes", "benz", "mercedes-benz", "porsche", "genesis", "volvo", "acura", "tesla",
    "rivian", "lucid", "polestar", "cadillac", "lincoln", "hyundai", "alfa"];
  CAR_DB.forEach(car => {
    const distinctive = car.name.toLowerCase().split(/[\s/]+/)
      .filter(t => t.length > 2 && !BRAND_WORDS.includes(t)
        && !["the", "and", "series", "class", "incl", "type"].includes(t));
    if (distinctive.some(t => text.includes(t))) {
      profile.drives[car.drive] = (profile.drives[car.drive] || 0) + 1;
      car.aesthetic.forEach(x => profile.aesthetics[x] = (profile.aesthetics[x] || 0) + 1);
      profile.bodies[car.body] = (profile.bodies[car.body] || 0) + 1;
      if (car.luxury) profile.luxury += 1;
    }
  });

  return profile;
}

function tierFromBudget(b) {
  if (!b) return [0, 999999];
  if (b.startsWith("Under $400")) return [0, 20000];
  if (b.startsWith("$400")) return [12000, 42000];
  if (b.startsWith("$700")) return [30000, 75000];
  if (b.startsWith("$1,200")) return [60000, 120000];
  if (b.startsWith("$2,000")) return [90000, 999999];
  return [0, 999999];
}

// Cash buyers think in total price, not monthly.
function cashTier(b) {
  if (!b) return [0, 999999];
  if (b.startsWith("Under $15")) return [0, 15000];
  if (b.startsWith("$15")) return [12000, 30000];
  if (b.startsWith("$30")) return [25000, 60000];
  if (b.startsWith("$60")) return [50000, 100000];
  if (b.startsWith("$100")) return [90000, 999999];
  return [0, 999999];
}

// Convert the budget answer into an actual car-price range, based on HOW they pay.
// Leasing stretches a monthly budget to pricier cars; cash uses total price directly.
function priceTier(a) {
  if (a.paymentMethod === "cash") return cashTier(a.cashBudget);
  const [lo, hi] = tierFromBudget(a.monthlyBudget);
  if (a.paymentMethod === "lease") return [Math.round(lo * 1.4), Math.round(hi * 1.6)];
  return [lo, hi];
}

export function scoreCars(a, bias, prevBudgetHigh, pool = ALL_CARS) {
  const [budgetLow, budgetHigh] = priceTier(a);
  const lovedText = a.lovedCars.map(c => (c.name + " " + c.loved.join(" ")).toLowerCase()).join(" ");
  const lovedProfile = inferLovedProfile(a.lovedCars);

  // map vibe answers (multi-select) to aesthetic tags
  const vibeMap = {
    "Sculpted": "sculpted", "Clean": "minimal", "Bold": "aggressive",
    "Retro": "retro", "Rugged": "rugged", "Elegant": "elegant",
  };
  const vibeTags = [];
  (Array.isArray(a.vibe) ? a.vibe : a.vibe ? [a.vibe] : []).forEach(v => {
    for (const k in vibeMap) if (v.startsWith(k) && !vibeTags.includes(vibeMap[k])) vibeTags.push(vibeMap[k]);
  });

  // map drive answer(s) — now multi-select
  const driveArr = Array.isArray(a.driveStyle) ? a.driveStyle : a.driveStyle ? [a.driveStyle] : [];
  const driveTags = [];
  driveArr.forEach(d => {
    if (d.startsWith("Connected") && !driveTags.includes("connected")) driveTags.push("connected");
    else if (d.startsWith("Spirited") && !driveTags.includes("balanced")) driveTags.push("balanced");
    else if (d.startsWith("Smooth") && !driveTags.includes("smooth")) driveTags.push("smooth");
    else if (d.startsWith("Commanding") && !driveTags.includes("commanding")) driveTags.push("commanding");
    else if (d.startsWith("Easy") && !driveTags.includes("easy")) driveTags.push("easy");
  });

  // cabin priority → tags
  const cabinWants = [];
  a.cabinPriorities.forEach(c => {
    if (c.startsWith("Quiet")) cabinWants.push("quiet");
    if (c.startsWith("Premium")) cabinWants.push("premium");
    if (c.startsWith("Great sound")) cabinWants.push("sound");
    if (c.startsWith("Perfect seats")) cabinWants.push("seats");
    if (c.startsWith("Big windows")) cabinWants.push("visibility");
    if (c.startsWith("Simple")) cabinWants.push("simple");
    if (c.startsWith("Tech-forward")) cabinWants.push("tech");
  });

  // hidden factors
  const wantReliable = a.hiddenFactors.some(f => f.startsWith("Reliability"));
  const hateTech = a.hiddenFactors.some(f => f.startsWith("I hate complicated"));
  const wantCheapMaint = a.hiddenFactors.some(f => f.startsWith("Maintenance costs"));
  const wantResale = a.hiddenFactors.some(f => f.startsWith("I want a car that holds"));
  const wantUnique = a.hiddenFactors.some(f => f.startsWith("I want something unique"));
  const wantEfficient = a.hiddenFactors.some(f => f.startsWith("I care about fuel"));

  let techPref = null;
  if (a.techComfort?.startsWith("Keep it simple")) techPref = "low";
  else if (a.techComfort?.startsWith("Modern but")) techPref = "mid";
  else if (a.techComfort?.startsWith("Give me everything")) techPref = "high";

  // seats need — max across selected passenger counts (multi-select)
  const passArr = Array.isArray(a.passengers) ? a.passengers : a.passengers ? [a.passengers] : [];
  let seatsNeed = 2;
  passArr.forEach(p => {
    let n = 2;
    if (p.startsWith("Just me")) n = 2;
    else if (p.startsWith("Me and one")) n = 2;
    else if (p.startsWith("Family of 3-4")) n = 5;
    else if (p.startsWith("5+")) n = 7;
    if (n > seatsNeed) seatsNeed = n;
  });

  // primary use (multi-select) helpers
  const useArr = Array.isArray(a.primaryUse) ? a.primaryUse : a.primaryUse ? [a.primaryUse] : [];
  const useHas = (kw) => useArr.some(u => u.startsWith(kw));

  // body bias from use + cargo
  const wantsSpace = a.cargoNeeds?.startsWith("Serious") || useHas("I work out of") || seatsNeed >= 7;

  // ownership length → reliability weight
  const longKeep = a.ownershipLength?.startsWith("5-7") || a.ownershipLength?.startsWith("As long");

  // used openness
  const lovesUsed = a.openToUsed?.startsWith("Absolutely");
  const prefersNew = a.openToUsed?.startsWith("I prefer new");

  const rank = { high: 3, mid: 2, low: 1 };
  const dbs = a.dealbreakers || [];
  const wantsFun = useHas("Weekend") || driveTags.includes("connected") || !!lovedProfile?.sporty
    || dbs.includes("Must be a convertible") || dbs.includes("Manual transmission");
  const wantsLux = bias === "luxury" || lovedProfile?.luxury >= 1 || vibeTags.includes("elegant");

  // Physical shape of the car. These outweigh look, cabin feel, and the featured-car
  // tie-break, but they are not hard gates — if nothing that fits is left inside
  // budget / power / seats, the other cars can still lead.
  const HIGH_SEAT = ["suv", "truck", "minivan"];
  const LOW_SEAT = ["sedan", "coupe", "convertible", "hatchback"];
  const HAUL = ["suv", "wagon", "minivan", "truck"];
  const mustBodies = [];
  if (dbs.includes("Must be a truck / pickup")) mustBodies.push("truck");
  if (dbs.includes("Must be an SUV / crossover")) mustBodies.push("suv");
  if (dbs.includes("Must be a convertible")) mustBodies.push("convertible");
  const noTall = dbs.includes("No SUVs or trucks — just a car");
  const explicitLowBody = noTall || (mustBodies.length > 0 && mustBodies.every((b) => !HIGH_SEAT.includes(b)));
  const wantsHighSeat = driveTags.includes("commanding") && !explicitLowBody;
  const wantsPlanted = driveTags.includes("connected") && !mustBodies.some((b) => HIGH_SEAT.includes(b));
  const wantsAwd = dbs.includes("All-wheel / 4-wheel drive");
  const statedSeats = passArr.some((p) => p.startsWith("Family") || p.startsWith("5+"));

  return pool.map(car => {
    let s = 0;
    const gates = []; // hard must-haves this car misses

    // powertrain (hard gate — a wrong powertrain is a dealbreaker, never show it)
    const ptArr = Array.isArray(a.powertrain) ? a.powertrain : a.powertrain ? [a.powertrain] : [];
    const ptActive = ptArr.filter(p => p && p !== "any");
    if (ptActive.length > 0 && !ptArr.includes("any")) {
      if (ptActive.some(p => carPowertrains(car).includes(p))) { s += 28; }
      else { s -= 200; gates.push("power type"); }
    }

    // budget fit — HARD ceiling. Over-budget cars are gated out (like a wrong powertrain)
    // so leans (luxury/sport/etc.) re-rank strictly WITHIN budget.
    const carMid = (car.priceLow + car.priceHigh) / 2;
    const isBudgetUp = bias === "budgetUp" && prevBudgetHigh && prevBudgetHigh < 900000;
    if (isBudgetUp) {
      // "Higher budget" lean: raise BOTH the floor and the ceiling. A car's midpoint must
      // sit inside the new, higher band — so nothing cheaper than this band can slip in,
      // and pricier cars get a nudge toward the top.
      if (carMid >= budgetLow && carMid <= budgetHigh) {
        s += 30;
        s += Math.min(20, (carMid - budgetLow) / 3000);
        if (car.luxury) s += 6;
      } else {
        s -= 200; gates.push("budget"); // too cheap OR too expensive for the raised band = gated out
      }
    } else {
      if (car.priceLow <= budgetHigh && car.priceHigh >= budgetLow) { s += 30; }
      else if (carMid < budgetLow && budgetLow > 0) {
        // Cheaper than budget — allowed, but increasingly disfavored the further below it sits,
        // so a much-cheaper car can't headline for someone with a big budget.
        const ratio = carMid / budgetLow;
        if (ratio >= 0.75) s += 2;        // just under budget — still appropriate
        else if (ratio >= 0.5) s -= 25;   // noticeably cheaper — disfavored
        else s -= 120;                    // far below budget — don't let it headline
      }
      else { s -= 200; gates.push("budget"); } // over budget = gated out
    }

    // aesthetic (any selected look that matches; small bonus for matching more than one)
    const aMatches = vibeTags.filter(t => car.aesthetic.includes(t)).length;
    if (aMatches >= 1) { s += 22; }
    if (aMatches >= 2) s += 6;

    // drive — match any selected feel
    if (driveTags.length && driveTags.includes(car.drive)) { s += 26; }
    else if (driveTags.includes("balanced") && (car.drive === "connected" || car.drive === "smooth")) s += 10;
    else if (driveTags.includes("connected") && car.drive === "balanced") s += 10;
    else if (driveTags.includes("easy") && (car.drive === "smooth" || car.drive === "balanced")) s += 8;

    // cabin. Visibility is a physical ask (you either can see out or you can't), so it
    // outweighs a purely cosmetic cabin want.
    cabinWants.forEach(w => { if (car.cabin.includes(w)) s += w === "visibility" ? 18 : 8; });
    if (cabinWants.includes("simple") && car.techComplexity === "low") s += 6;
    if (cabinWants.includes("tech") && car.techComplexity === "high") s += 6;

    // hidden factors
    if (wantReliable) s += (rank[car.reliability] - 2) * 12;
    if (hateTech) s += (2 - rank[car.techComplexity]) * 12;
    if (wantCheapMaint) s += car.luxury ? -6 : 6;
    if (wantResale) s += (2 - rank[car.depreciation]) * 10;
    if (wantUnique) s += (rank[car.uniqueness] - 2) * 10;
    if (wantEfficient) s += (rank[car.efficiency] - 2) * 10;

    // tech preference alignment
    if (techPref === "low") s += (2 - rank[car.techComplexity]) * 8;
    if (techPref === "high") s += (rank[car.techComplexity] - 2) * 6;

    // seats. A stated headcount (a family, or 5+) is structural — a two-seat toy that
    // matches the vibe can't jump the line ahead of a car that actually fits the people.
    if (statedSeats) {
      if (car.seats >= seatsNeed) s += 36;
      else s -= (seatsNeed - car.seats >= 2) ? 70 : 46;
    } else if (car.seats >= seatsNeed) s += 10;
    else s -= 25;

    // Cargo and seating height. Trucks haul; crossovers, SUVs and minivans sit up high.
    if (wantsSpace) {
      if (HAUL.includes(car.body)) s += 52;
      else s -= 30;
    } else if (!wantsHighSeat && useHas("Weekend") && (car.body === "coupe" || car.body === "convertible")) s += 8;
    if (wantsHighSeat) {
      if (HIGH_SEAT.includes(car.body)) s += 58;
      else s -= 36;
    }
    if (wantsPlanted) {
      if (LOW_SEAT.includes(car.body)) s += 42;
      else if (HIGH_SEAT.includes(car.body)) s -= 30;
    }

    // dealbreakers (optional). Body requirements are hard gates. A manual is a strong
    // boost because almost nothing still offers one. AWD is physical: it outweighs
    // look, ride feel, and the featured-car bonus, without hiding every other car.
    if (dbs.length) {
      if ((mustBodies.length && !mustBodies.includes(car.body)) ||
        (noTall && (car.body === "suv" || car.body === "truck"))) { s -= 200; gates.push("body style"); }
      if (dbs.includes("Manual transmission") && carHasManual(car)) s += 40;
      if (wantsAwd) s += carHasAWD(car) ? 50 : -36;
    }

    // ownership length favors reliability
    if (longKeep) s += (rank[car.reliability] - 2) * 8;

    // used preference
    if (lovesUsed && (car.avail === "used" || car.avail === "both")) s += 8;
    if (prefersNew && car.avail === "used") s -= 18;
    if (prefersNew && car.avail === "new") s += 6;

    // ─── LOVED-CAR DNA ───
    // A strong taste signal (brand, luxury, how a car drives). It steers the list, but it
    // does not override a stated physical need: seating height, cargo, seats, or drivetrain.
    if (lovedProfile) {
      // Same brand as something they loved — a meaningful nudge
      const brand = car.name.split(/[\s/]+/)[0].toLowerCase();
      if (lovedText.includes(brand)) { s += 16; }

      // Luxury: if they loved luxury cars, strongly favor luxury and de-emphasize the rest
      if (lovedProfile.luxury >= 1) {
        if (car.luxury) s += 24 + Math.min(lovedProfile.luxury, 4) * 5;
        else s -= 16;
      }
      // Sporty: loved enthusiast cars → favor engaging drives
      if (lovedProfile.sporty >= 1 && (car.drive === "connected" || car.drive === "balanced")) s += 18;
      // Rugged: loved trucks/off-roaders → favor rugged SUVs
      if (lovedProfile.rugged >= 1 && car.body === "suv" && car.aesthetic.includes("rugged")) s += 18;
      // Commanding: loved high-up, high-visibility cars → favor those
      if (lovedProfile.commanding >= 1 && (car.drive === "commanding" || car.cabin.includes("visibility"))) s += 12;
      // Comfort: loved quiet, smooth, cosseting cars → favor those
      if (lovedProfile.comfort >= 1 && (car.drive === "smooth" || car.cabin.includes("quiet"))) s += 10;

      // Inherited DNA from specifically-recognized loved cars
      if (lovedProfile.drives[car.drive]) s += 14;
      if (car.aesthetic.some(x => lovedProfile.aesthetics[x])) s += 10;
      if (lovedProfile.bodies[car.body]) s += 8;

      // Free-text feel keywords (kept as a light extra signal)
      if (/(analog|raw|connected|engaging|fun|nimble|grin|joy|smile|playful)/.test(lovedText) && car.drive === "connected") s += 8;
      if (/(quiet|smooth|comfort|serene)/.test(lovedText) && car.drive === "smooth") s += 8;
      if (/(reliable|dependable|never|forever|bulletproof)/.test(lovedText) && car.reliability === "high") s += 8;
      if (/(sound|exhaust|v8|engine note|loud)/.test(lovedText) && car.cabin.includes("sound")) s += 8;
    }

    // directional bias (from "show me more, leaning X" on results screen)
    if (bias === "sport") {
      if (car.drive === "connected") s += 26; else if (car.drive === "balanced") s += 13;
      if (car.aesthetic.includes("aggressive") || car.aesthetic.includes("sculpted")) s += 8;
      if (["coupe", "convertible", "hatchback"].includes(car.body)) s += 10;
    } else if (bias === "comfort") {
      if (car.drive === "smooth") s += 26; else if (car.drive === "commanding") s += 10;
      if (car.cabin.includes("quiet")) s += 12;
      if (car.cabin.includes("premium")) s += 8;
    } else if (bias === "luxury") {
      if (car.luxury) s += 26;
      if (car.cabin.includes("premium")) s += 8;
    } else if (bias === "practical") {
      s += (rank[car.reliability] - 2) * 14;
      s += (rank[car.efficiency] - 2) * 8;
      if (["suv", "wagon", "sedan"].includes(car.body)) s += 8;
      if (car.seats >= 5) s += 6;
    }

    // Everyday-practicality prior: unless their answers point to a fun or open-top car, a two-seater
    // or convertible shouldn't headline a generic search.
    if (!wantsFun) {
      if (car.seats <= 2) s -= 14;
      if (car.body === "convertible") s -= 10;
    }
    // An older luxury car squeezed into a modest budget costs more to keep running; only lead
    // with one when they've signaled they want luxury.
    if (car.luxury && !wantsLux) s -= 4;
    // Tie-break only. The heavy reliability boost is above, and only when they actually
    // say reliability or maintenance matters — otherwise a long-running Toyota sweeps
    // people who never asked for that.
    s += rank[car.reliability] - 2;
    // Long runs are a little easier to find and service. Capped so longevity can't
    // outrank a car that fits the rest of the answers.
    s += Math.min(3, Math.floor((car.run ??= yearList(car.years).length) / 4));

    // Hand-written picks win ties against the wider catalog's estimated entries.
    if (!car.gen) s += 15;

    // determine new vs used display
    let displayAvail = car.avail;
    if (car.avail === "both") displayAvail = (lovesUsed || carMid > budgetHigh * 0.7) ? "used" : "new";

    return { ...car, score: s, displayAvail, gates };
  }).sort((x, y) => y.score - x.score);
}

// ─── CAR PHOTOS ───
// A licensed imagin.studio key (no shared demo key — those watermark every image) still wins
// when one is pasted here. Otherwise the card uses the free dealer photo returned with the
// live auto.dev price lookup, and falls back to a line drawing of the body style.
const IMAGIN_KEY = "";
// "BMW 3 Series (330i/M340i)" → ["BMW", "3 Series"], with the few names where the make isn't the first word.
function makeModel(rawName) {
  const clean = rawName.split("(")[0].split(" / ")[0].trim();
  if (clean.startsWith("Land Rover ")) return ["Land Rover", clean.slice(11)];
  if (clean.startsWith("Range Rover")) return ["Land Rover", clean];
  if (clean === "Mazda3") return ["Mazda", clean];
  const [make, ...rest] = clean.split(" ");
  return [make, rest.join(" ")];
}
function carPhotoUrl(rawName, year, mm) {
  const [make, family] = mm || makeModel(rawName);
  const model = family.replace(/\b(350|1500|LS|LX|EX|C7|C8)\b/g, "").trim();
  return `https://cdn.imagin.studio/getimage?customer=${IMAGIN_KEY}` +
    `&make=${encodeURIComponent(make)}&modelFamily=${encodeURIComponent(model)}` +
    (year ? `&modelYear=${year}` : "") +
    `&angle=23&fileType=png&width=640`;
}

// Line-art side profiles (viewBox 120×46), one per body style.
const SHAPES = {
  sedan: "M8 34h6c0-6 4-10 10-11l14-9c4-2 9-3 14-3h18c7 0 12 2 17 7l7 5c8 1 15 3 18 6 2 2 2 5 2 5h-6",
  coupe: "M8 34h6c0-6 4-9 10-10l18-10c4-2 8-3 13-3h12c7 0 12 3 17 8l5 5c8 1 15 2 19 5 2 2 2 5 2 5h-6",
  convertible: "M8 34h6c0-6 4-9 10-10l20-1 8-8m0 8h40c8 1 15 2 19 5 2 2 2 5 2 5h-6",
  hatchback: "M8 34h6c0-6 4-10 10-11l14-10c4-2 8-3 13-3h24c5 0 8 2 10 6l6 10c2 1 3 3 3 6v2h-6",
  wagon: "M8 34h6c0-6 4-10 10-11l13-10c4-2 8-3 13-3h40c4 0 6 2 7 5l5 11c2 1 3 3 3 6v2h-6",
  suv: "M8 34h6c0-7 3-12 9-13l10-11c3-2 6-3 10-3h46c4 0 6 2 8 5l7 9c4 1 7 3 7 7v6h-6",
  minivan: "M8 34h6c0-7 3-11 9-12l16-12c4-2 8-3 12-3h40c5 0 8 3 9 7l3 11c3 1 5 3 5 6v3h-6",
  truck: "M8 34h6c0-7 3-11 9-12l10-11c2-2 5-3 9-3h14v15h50c3 0 5 2 5 5v6h-6",
};
function httpsPhoto(url) {
  if (typeof url !== "string") return "";
  let clean = url.trim();
  if (clean.startsWith("//")) clean = "https:" + clean;
  else if (/^http:\/\//i.test(clean)) clean = "https://" + clean.slice(7);
  return /^https:\/\//i.test(clean) ? clean : "";
}
function CarPhoto({ name, body, year, mm, imageUrl, imageUrls }) {
  // A configured imagin key takes precedence. Otherwise walk the dealer photo, then
  // one or two fallbacks from other listings, then the line drawing.
  const photos = IMAGIN_KEY
    ? [carPhotoUrl(name, year, mm)]
    : [imageUrl, ...(imageUrls || [])].map(httpsPhoto).filter((u, i, all) => u && all.indexOf(u) === i);
  const photoKey = photos.join("|");
  const [slot, setSlot] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setSlot(0); setLoaded(false); }, [photoKey]);
  const src = photos[slot] || "";
  const frame = {
    position: "relative", width: "100%", aspectRatio: "16 / 9", borderRadius: 12,
    overflow: "hidden", marginBottom: 16,
    background: "radial-gradient(120% 100% at 50% 0%, rgba(207,170,90,0.10), rgba(255,255,255,0.02) 60%)",
    border: "1px solid rgba(255,255,255,0.06)",
    display: "flex", alignItems: "center", justifyContent: "center",
  };
  const drawing = (
    <>
      <svg viewBox="0 0 120 46" width="58%" style={{ opacity: 0.6 }} fill="none" aria-hidden="true"
        stroke="#cfaa5a" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d={SHAPES[body] || SHAPES.sedan} />
        <path d="M14 34h80" opacity="0.35" />
        <circle cx="30" cy="34" r="6.5" fill="#1b1915" /><circle cx="90" cy="34" r="6.5" fill="#1b1915" />
      </svg>
      <span style={{ position: "absolute", bottom: 8, fontSize: 12, letterSpacing: 2,
        textTransform: "uppercase", color: "rgba(237,232,220,0.62)" }}>
        {body || "vehicle"}
      </span>
    </>
  );
  return (
    <div style={frame} {...(!src || !loaded ? { role: "img", "aria-label": (body || "car") + " illustration" } : {})}>
      {(!src || !loaded) && drawing}
      {src && (
        <img key={src} src={src} alt={loaded ? name : ""} aria-hidden={loaded ? undefined : true}
          loading="lazy" decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => { setLoaded(false); setSlot((n) => n + 1); }}
          style={{
            position: "absolute", inset: 0, width: "100%", height: "100%",
            objectFit: IMAGIN_KEY ? "contain" : "cover",
            padding: IMAGIN_KEY ? "6px 10px" : 0,
            opacity: loaded ? 1 : 0, transition: "opacity 0.45s ease",
          }} />
      )}
    </div>
  );
}

// Fetches a live price range from our /api/car-data service, falling back to the
// car's stored estimate while loading or if anything fails (so it can never break).
// ~7.5% APR, 72-month loan, $0 down — a conservative monthly estimate. Always shown
// alongside the total, never hiding it (the opposite of the dealership's monthly trick).
function monthlyPayment(principal) {
  const r = 0.075 / 12, n = 72;
  return Math.round((principal * r / (1 - Math.pow(1 + r, -n))) / 5) * 5;
}
// Lease estimate. These defaults are labeled estimates, not a dealer quote.
const LEASE = { term: 36, residualPct: 0.55, moneyFactor: 0.0025, acquisitionFee: 695, milesPerYear: 12000 };
function leaseMonthly(price) {
  const cap = price + LEASE.acquisitionFee;
  const residual = price * LEASE.residualPct;
  const monthly = (cap - residual) / LEASE.term + (cap + residual) * LEASE.moneyFactor;
  return Math.round(monthly / 5) * 5;
}
const k$ = (n) => "$" + Math.round(n / 1000) + "K";
const totalLabel = (lo, hi) => (k$(lo) === k$(hi) ? "≈" + k$(lo) : k$(lo) + " – " + k$(hi));
const monthlyLabel = (lo, hi) => `≈$${monthlyPayment(lo)}–$${monthlyPayment(hi)}/mo`;
const moneyLabel = (n) => "$" + Math.round(n).toLocaleString("en-US");
const milesLabel = (n) => Math.round(n).toLocaleString("en-US");
// One typical asking price, and the monthly that goes with it. Never a wide range.
const onePrice = (n, finance, lease) => lease ? `≈$${leaseMonthly(n)}/mo` : finance ? `≈$${monthlyPayment(n)}/mo` : moneyLabel(n);
function listingPrice(live, condition, mileage) {
  if (!live) return null;
  if (condition === "new") return live.typical?.average || null;
  if (mileage === "low") return live.lowerMileage?.average || live.typical?.average || null;
  if (mileage === "high") return live.higherMileage?.average || live.typical?.average || null;
  return live.typical?.average || live.lowerMileage?.average || live.higherMileage?.average || null;
}

// "2015–2019, 2024–2026" ⇄ [2015, …, 2019, 2024, …, 2026]
function yearList(label) {
  const out = [];
  for (const part of String(label || "").split(",")) {
    const [a, z = a] = (part.match(/\d{4}/g) || []).map(Number);
    for (let y = a; y && y <= z; y++) out.push(y);
  }
  return out;
}
const yearsLabel = (ys) => ys.reduce((s, y) => (s.length && s.at(-1)[1] === y - 1 ? (s.at(-1)[1] = y) : s.push([y, y]), s), [])
  .map(([a, z]) => (a === z ? a : a + "–" + z)).join(", ");

// Our price estimate for the model years that fit the shopper's budget. Each year's typical price
// rises smoothly from the oldest year's low to the newest year's high; the same numbers drive the
// budget filter, the price chip and the "years that fit" line, so they can never disagree.
function budgetFit(car, [lo, hi]) {
  const ys = yearList(car.years);
  if (ys.length < 2) return { low: car.priceLow, high: Math.min(car.priceHigh, Math.max(hi, car.priceLow)), years: ys.join(""), newest: true };
  const y0 = ys[0], span = ys.at(-1) - y0, k = car.priceHigh / car.priceLow;
  const val = (y) => car.priceLow * Math.pow(k, (y - y0) / span);
  let fit = ys.filter((y) => val(y) <= hi && val(y) >= lo * 0.75);
  if (!fit.length) fit = ys.filter((y) => val(y) <= hi);
  if (!fit.length) fit = ys; // over budget (only shown when nothing fits): show every year
  return { low: val(fit[0]) * 0.9, high: Math.min(Math.max(hi, val(fit[0])), val(fit.at(-1)) * 1.1),
    years: yearsLabel(fit), newest: fit.at(-1) === ys.at(-1), span: fit[0] + "-" + fit.at(-1) };
}

// Live asking prices and a dealer photo from /api/car-data (one auto.dev lookup).
// Shown beside our estimate as a market check; it never replaces the estimate or the budget logic.
// Results are cached for the session so opening Zero In, or expanding a card, doesn't call again.
const liveCache = new Map();
const liveInflight = new Map();
function lookupCar(car) {
  const named = makeModel(car.name || car._key);
  // A catalog row with no base model used to skip the lookup entirely, so cars
  // like a performance version never got a photo. Use the car's own model name.
  if (car.mm) return [car.mm[0] || named[0], car.mm[2] || named[1]];
  return named;
}
function liveQuery(car, condition) {
  if (!car || !car._key) return "";
  const [make, model] = lookupCar(car);
  if (!make || !model) return "";
  const q = new URLSearchParams({ make, model });
  if (car.liveYears) q.set("year", car.liveYears);
  q.set("condition", condition === "new" ? "new" : "used");
  return q.toString();
}
function loadLive(query) {
  if (liveCache.has(query)) return Promise.resolve(liveCache.get(query));
  if (liveInflight.has(query)) return liveInflight.get(query);
  const pending = fetch(`/api/car-data?${query}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      const useful = d && (d.imageUrl || d.typical || d.lowerMileage || d.higherMileage || (typeof d.priceLow === "number" && typeof d.priceHigh === "number"));
      const value = useful ? d : null;
      liveCache.set(query, value);
      return value;
    })
    .catch(() => null)
    .finally(() => liveInflight.delete(query));
  liveInflight.set(query, pending);
  return pending;
}
function useLivePrice(car, condition) {
  const query = liveQuery(car, condition || car?.newOrUsed);
  const [live, setLive] = useState(() => (query && liveCache.has(query) ? liveCache.get(query) : null));
  useEffect(() => {
    if (!query) return;
    let alive = true;
    if (liveCache.has(query)) { setLive(liveCache.get(query)); return; }
    setLive(null);
    loadLive(query).then((d) => { if (alive) setLive(d); });
    return () => { alive = false; };
  }, [query]);
  return live;
}

function MoreMatch({ car, finance, lease, onZeroIn, picked, onPick }) {
  const [open, setOpen] = useState(false);
  const panelId = "more-" + String(car._key).replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  const price = car.newOrUsed === "used" ? "typical prices" : "typical price";
  return (
    <div style={{ marginBottom: open ? 16 : 9 }}>
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)} style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%",
        textAlign: "left", cursor: "pointer", color: "inherit",
        background: open ? "rgba(207,170,90,0.08)" : "rgba(255,255,255,0.02)",
        border: open ? "1px solid rgba(207,170,90,0.35)" : "1px solid rgba(255,255,255,0.06)",
        borderRadius: 12, padding: "13px 16px",
      }}>
        <span style={{ fontFamily: "'Instrument Serif', serif", fontSize: 20, color: "#ede8dc", lineHeight: 1.1 }}>{car.name}
          {car.fitYears && <span style={{ display: "block", fontFamily: "'DM Sans', sans-serif", fontSize: 12.5, color: C.faint, marginTop: 3 }}>{car.fitYears}</span>}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: car.newOrUsed === "used" ? "#82ad6a" : "#cfaa5a" }}>{car.newOrUsed} · {price}</span>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 0.2s ease" }}>
            <path d="M4.5 7l4.5 4.5L13.5 7" fill="none" stroke="#cfaa5a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {onPick && (
        <button type="button" onClick={() => onPick(car)} aria-pressed={!!picked} style={{
          width: "100%", marginTop: 6, minHeight: 44, padding: "10px 12px", borderRadius: 12, cursor: "pointer",
          background: picked ? "rgba(207,170,90,0.16)" : "transparent", color: C.gold,
          border: `1px solid ${picked ? "rgba(207,170,90,0.45)" : C.line}`, fontSize: 13.5, fontWeight: 700,
        }}>{picked ? "Added to compare" : "Add to compare"}</button>
      )}
      {open && (
        <div id={panelId} style={{ marginTop: 8 }}>
          <CarCard car={car} finance={finance} lease={lease} onZeroIn={onZeroIn} picked={picked} onPick={onPick} />
        </div>
      )}
    </div>
  );
}

export function Segmented({ label, options, value, onChange, disabled }) {
  return (
    <div style={{ marginBottom: 12, opacity: disabled ? 0.45 : 1 }}>
      <div style={{ fontSize: 12.5, color: "rgba(237,232,220,0.62)", marginBottom: 6 }}>{label}</div>
      <div style={{ display: "flex", gap: 6 }}>
        {options.map((o) => (
          <button key={o.v} onClick={disabled ? undefined : () => onChange(o.v)} disabled={disabled} style={{
            flex: 1, padding: "9px 4px", borderRadius: 10, cursor: disabled ? "default" : "pointer", fontSize: 12.5, fontWeight: 600, transition: "all 0.12s ease",
            background: value === o.v ? "rgba(207,170,90,0.18)" : "rgba(255,255,255,0.03)",
            border: value === o.v ? "1px solid #cfaa5a" : "1px solid rgba(255,255,255,0.08)",
            color: value === o.v ? "#cfaa5a" : "rgba(237,232,220,0.68)",
          }}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

function ZeroInOption({ label, sub, selected, onClick }) {
  return (
    <button onClick={onClick} style={{
      display: "block", width: "100%", textAlign: "left", cursor: "pointer",
      background: selected ? "rgba(207,170,90,0.14)" : "rgba(255,255,255,0.03)",
      border: `1.5px solid ${selected ? "#cfaa5a" : "rgba(255,255,255,0.08)"}`,
      borderRadius: 14, padding: "16px 18px", marginBottom: 10, color: "#ede8dc", transition: "all 0.15s ease",
    }}>
      <div style={{ fontSize: 15.5, fontWeight: 600, marginBottom: sub ? 3 : 0 }}>{label}</div>
      {sub && <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", lineHeight: 1.45 }}>{sub}</div>}
    </button>
  );
}

function ZeroIn({ car, answers, onBack, onNavigate }) {
  // Choices live in the history entry, so a reload or Back from the Deal Decoder keeps them.
  const [z, setZ] = useState(() => history.state?.zi || { cur: "trim", trim: null, condition: car.avail === "used" ? "used" : null, comfortable: "", ceiling: "", mileage: null });
  useEffect(() => { history.replaceState({ ...history.state, zi: z }, ""); }, [z]);
  const set = (k) => (v) => setZ((p) => ({ ...p, [k]: v }));
  const [setTrim, setCondition, setComfortable, setCeiling, setMileage] = ["trim", "condition", "comfortable", "ceiling", "mileage"].map(set);
  const { cur, trim, condition, comfortable, ceiling } = z;
  const mileage = z.mileage || (cur === "target" ? "balanced" : null);
  // Zero In works across the car's whole estimated range (new at the top), so picking "new" can
  // honestly land above the budget-fit range shown on the card.
  const low = car.fullLow || car.priceLowNum, high = car.fullHigh || car.priceHighNum;
  const soldNew = car.avail !== "used";
  useEffect(() => { window.scrollTo(0, 0); }, [cur]);
  const cash = answers?.paymentMethod === "cash";
  const live = useLivePrice(car, condition || car.newOrUsed);
  const [findOpen, setFindOpen] = useState(false);

  const K = C;
  // Mileage doesn't apply to a new car, so that step is skipped.
  const STEPS = condition === "new" ? ["trim", "condition", "budget", "target"] : ["trim", "condition", "budget", "mileage", "target"];
  const step = STEPS.indexOf(cur);
  const go = (d) => set("cur")(STEPS[step + d]);
  const name = car.name;

  const canNext = () => {
    if (cur === "trim") return !!trim;
    if (cur === "condition") return !!condition;
    if (cur === "budget") return num(comfortable) > 0;
    if (cur === "mileage") return !!mileage;
    return true;
  };

  // Sharpen the full range into a target sub-range from their choices.
  const range = Math.max(0, high - low);
  const conditionPos = condition === "new" ? 0.72 : 0.34;
  const trimAdj = trim === "loaded" ? 0.16 : trim === "essentials" ? -0.16 : 0;
  const mileAdj = condition === "new" ? 0 : (mileage === "high" ? -0.06 : mileage === "low" ? 0.06 : 0);
  const center = Math.min(0.88, Math.max(0.16, conditionPos + trimAdj + mileAdj));
  const round1k = (n) => Math.round(n / 1000) * 1000;
  const tLow = round1k(low + Math.max(0, center - 0.13) * range);
  const tHigh = round1k(low + Math.min(1, center + 0.13) * range);
  const tMoHigh = monthlyPayment(tHigh);

  // Cash buyers budget a total price; everyone else a monthly payment.
  const comfMo = num(comfortable), ceilMo = num(ceiling);
  const fmt = (n) => cash ? money(n) : money(n) + "/mo";
  const shopAt = listingPrice(live, condition, mileage);
  const leasePay = answers?.paymentMethod === "lease";
  const cmp = shopAt ? (cash ? shopAt : leasePay ? leaseMonthly(shopAt) : monthlyPayment(shopAt)) : (cash ? tHigh : leasePay ? leaseMonthly(tHigh) : tMoHigh);
  let budget = null;
  if (comfMo > 0) {
    if (cmp <= comfMo) budget = { level: "green", msg: `That lands comfortably inside your ${fmt(comfMo)} — no stretching needed. Nicely done.` };
    else if (ceilMo > 0 && cmp <= ceilMo) budget = { level: "gold", msg: `This nudges toward the top of your range (about ${fmt(cmp)} vs your ${fmt(comfMo)} comfort zone). You can — but remember, ${cash ? "every $1,000 you don't spend stays yours." : leasePay ? "every $50/mo you don't spend stays in your pocket over the lease." : "every $50/mo you don't spend is roughly $3,600 back in your pocket over a 6-year loan."}` };
    else budget = { level: "red", msg: `Heads up — this target (about ${fmt(cmp)}) runs past ${ceilMo > 0 ? "even your ceiling" : `your ${fmt(comfMo)} comfort zone`}. Rather than stretch, tune the toggles above to dial it back into your budget.` };
  }

  const yearGuide = condition === "new" ? "the newest one or two model years"
    : "roughly 3–5 years old — after the biggest drop in value has already happened";
  const trimWord = trim === "loaded" ? "a fully equipped" : trim === "essentials" ? "a basic or mid-level" : "a mid-level";
  const mileWord = mileage === "low" ? "lower-mileage" : mileage === "high" ? "higher-mileage" : "average-mileage";
  const shopDesc = condition === "new"
    ? `${trimWord} ${name} — ${yearGuide}.`
    : `${trimWord}, ${mileWord} ${name} — ${yearGuide}.`;

  const wrap = (children) => (
    <div style={{ minHeight: "100vh", background: K.bg, color: K.text, padding: "28px 20px 60px", maxWidth: 560, margin: "0 auto" }}>
      <button onClick={onBack} style={{ background: "none", border: "none", color: "rgba(207,170,90,0.75)", cursor: "pointer", fontSize: 13.5, fontWeight: 600, padding: "10px 0", marginBottom: 4 }}>‹ Back to matches</button>
      <div style={{ letterSpacing: 2, fontSize: 12, fontWeight: 700, color: K.gold, marginBottom: 14 }}>ZERO IN · {name.toUpperCase()}</div>
      <CarPhoto name={car._key} body={car.body} year={car.year} mm={car.mm} imageUrl={live?.imageUrl} imageUrls={live?.imageUrls} />
      {children}
    </div>
  );
  const dots = (
    <div style={{ display: "flex", gap: 6, marginBottom: 26 }}>
      {STEPS.slice(0, -1).map((s, i) => (
        <div key={s} style={{ flex: 1, height: 3, borderRadius: 3, background: i <= step ? K.gold : "rgba(255,255,255,0.09)" }} />
      ))}
    </div>
  );
  const nextBtn = (
    <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
      {step > 0 && (
        <button onClick={() => go(-1)} style={{
          flex: "0 0 auto", padding: "15px 22px", borderRadius: 14, cursor: "pointer",
          background: "transparent", color: K.dim, border: `1px solid ${K.line}`, fontSize: 15, fontWeight: 600,
        }}>Back</button>
      )}
      <button onClick={() => go(1)} disabled={!canNext()} style={{
        flex: 1, padding: "15px", borderRadius: 14, cursor: canNext() ? "pointer" : "default",
        background: canNext() ? K.gold : "rgba(255,255,255,0.06)", color: canNext() ? "#1b1915" : "rgba(237,232,220,0.62)",
        border: "none", fontSize: 15, fontWeight: 700,
      }}>Continue</button>
    </div>
  );
  const h1 = (t) => <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 33, lineHeight: 1.1, margin: "0 0 8px" }}>{t}</h1>;
  const sub = (t) => <p style={{ color: K.dim, fontSize: 14.5, lineHeight: 1.5, margin: "0 0 22px" }}>{t}</p>;
  const field = (label, val, set, ph) => (
    <label style={{ display: "block", marginBottom: 14 }}>
      <div style={{ fontSize: 12.5, color: K.faint, marginBottom: 6 }}>{label}</div>
      <div style={{ position: "relative" }}>
        <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: K.faint }}>$</span>
        <input inputMode="decimal" value={val} onChange={(e) => set(cleanNum(e.target.value))} placeholder={ph}
          style={{ width: "100%", padding: "12px 12px 12px 24px", borderRadius: 10, background: "rgba(255,255,255,0.04)", border: `1.5px solid ${K.line}`, color: K.text, fontSize: 16 }} />
      </div>
    </label>
  );

  if (cur === "trim") return wrap(<>{dots}{h1("How dressed-up do you want it?")}{sub("No need to know trim names — just the vibe.")}
    <ZeroInOption label="Just the essentials" sub="Save the money; skip the fancy stuff." selected={trim === "essentials"} onClick={() => setTrim("essentials")} />
    <ZeroInOption label="A few nice touches" sub="Comfortable middle — the popular choice." selected={trim === "middle"} onClick={() => setTrim("middle")} />
    <ZeroInOption label="Load it up" sub="Leather, tech, the good stuff." selected={trim === "loaded"} onClick={() => setTrim("loaded")} />
    {nextBtn}</>);

  if (cur === "condition") return wrap(<>{dots}{h1(soldNew ? "Brand new, or smart used?" : "A smart used one it is.")}{sub(soldNew ? "A gently-used one is often ~25–30% cheaper for ~90% of the car." : "Pick this to continue.")}
    {soldNew ? <ZeroInOption label="Brand new" sub="The latest model, with the full factory warranty — the promise to fix certain problems for a set time. It costs more." selected={condition === "new"} onClick={() => setCondition("new")} />
        : <div style={{ fontSize: 14, color: K.dim, marginBottom: 10 }}>This one isn't sold new anymore, so a good used one is the way to go.</div>}
    <ZeroInOption label="Let someone else take the first drop in value" sub="A few years old — often the best value, because the first owner already paid for the steepest price drop." selected={condition === "used"} onClick={() => setCondition("used")} />
    {nextBtn}</>);

  if (cur === "budget") {
    const gap = ceilMo > 0 && comfMo > 0 && ceilMo > comfMo;
    return wrap(<>{dots}{h1("What's the real budget?")}{sub("Two numbers keep us honest — the comfortable one, and the never-past-this one.")}
      {field(cash ? "Comfortable total price" : "Comfortable monthly payment", comfortable, setComfortable, cash ? "25,000" : "300")}
      {field("Absolute ceiling (optional)", ceiling, setCeiling, cash ? "30,000" : "400")}
      {gap && (
        <div style={{ marginTop: 4, fontSize: 13, lineHeight: 1.55, color: K.dim, background: "rgba(207,170,90,0.07)", border: "1px solid rgba(207,170,90,0.22)", borderRadius: 12, padding: "12px 14px" }}>
          We'll aim for your <strong style={{ color: K.text }}>comfortable</strong> number and only reach toward the ceiling if we truly have to. {cash ? "Every dollar under the ceiling stays yours." : <>Every $50/mo you don't spend is about <strong style={{ color: K.text }}>$3,600</strong> saved over a 6-year loan — money that stays yours.</>}
        </div>
      )}
      {nextBtn}</>);
  }

  if (cur === "mileage") return wrap(<>{dots}{h1("How do you feel about miles?")}{sub("On a reliable car, higher miles ≠ trouble — and they save you plenty.")}
    <ZeroInOption label="Lowest miles I can get" sub="Peace of mind; pay a bit more." selected={mileage === "low"} onClick={() => setMileage("low")} />
    <ZeroInOption label="A sensible middle" sub="Balance price and peace of mind." selected={mileage === "balanced"} onClick={() => setMileage("balanced")} />
    <ZeroInOption label="Higher miles are fine if it saves money" sub="Smart on a dependable car." selected={mileage === "high"} onClick={() => setMileage("high")} />
    {nextBtn}</>);

  // target screen
  return wrap(<>
    <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 34, lineHeight: 1.12, margin: "0 0 16px" }}>Here's your target.</h1>
    <div style={{ border: "1px solid rgba(207,170,90,0.35)", background: "rgba(207,170,90,0.06)", borderRadius: 16, padding: "20px", marginBottom: 16 }}>
      <div style={{ fontSize: 12, letterSpacing: 1.5, fontWeight: 700, color: K.gold, marginBottom: 10 }}>GO SHOP FOR</div>
      <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: 23, lineHeight: 1.3, color: K.text, marginBottom: 14 }}>
        {shopDesc}
      </div>
      <PriceSummary car={car} live={live} finance={answers?.paymentMethod === "finance"} lease={answers?.paymentMethod === "lease"} used={condition !== "new"} mileage={mileage} estimate={Math.round((tLow + tHigh) / 2)} />
      {leasePay && (
        <div style={{ fontSize: 13, color: K.dim, lineHeight: 1.5, marginTop: 12 }}>
          This lease payment is an estimate, not a dealer quote. It assumes {LEASE.term} months, {LEASE.milesPerYear.toLocaleString("en-US")} miles a year, $0 down, and that the car is still worth about {Math.round(LEASE.residualPct * 100)}% of the price when you give it back. The lease company's start-up fee, about {moneyLabel(LEASE.acquisitionFee)}, is included in that monthly figure. Tax and the cash due at signing depend on the dealer and your state.
        </div>
      )}
    </div>

    <RunningCost car={car} />

    <div style={{ border: `1px solid ${K.line}`, background: "rgba(255,255,255,0.02)", borderRadius: 14, padding: "16px 18px", marginBottom: 16 }}>
      <div style={{ fontSize: 12, letterSpacing: 1.5, fontWeight: 700, color: K.gold, marginBottom: 4 }}>TUNE YOUR TARGET</div>
      <div style={{ fontSize: 12.5, color: K.faint, lineHeight: 1.5, marginBottom: 14 }}>Adjust any of these — the price and budget check update instantly.</div>
      <Segmented label="How equipped — the version, sometimes called the trim" options={[{ v: "essentials", label: "Basic" }, { v: "middle", label: "Mid" }, { v: "loaded", label: "Fully equipped" }]} value={trim} onChange={setTrim} />
      {soldNew && <Segmented label="New or used" options={[{ v: "new", label: "New" }, { v: "used", label: "Used" }]} value={condition} onChange={setCondition} />}
      <Segmented label={condition === "new" ? "Miles — doesn't apply to a new car" : "Miles on the car"} options={[{ v: "low", label: "Low" }, { v: "balanced", label: "Average" }, { v: "high", label: "Higher" }]} value={condition === "new" ? null : mileage} onChange={setMileage} disabled={condition === "new"} />
    </div>

    {budget && (
      <div style={{ border: `1px solid ${budget.level === "green" ? "rgba(130,173,106,0.4)" : budget.level === "gold" ? "rgba(207,170,90,0.4)" : "rgba(224,105,79,0.4)"}`,
        background: budget.level === "green" ? "rgba(130,173,106,0.08)" : budget.level === "gold" ? "rgba(207,170,90,0.07)" : "rgba(224,105,79,0.08)",
        borderRadius: 14, padding: "16px 18px", marginBottom: 16 }}>
        <div style={{ fontSize: 12, letterSpacing: 1.5, fontWeight: 700, marginBottom: 6, color: budget.level === "green" ? K.green : budget.level === "gold" ? K.gold : K.red }}>
          {budget.level === "green" ? "YOU'RE IN GREAT SHAPE" : "AN HONEST BUDGET CHECK"}
        </div>
        <div style={{ fontSize: 14, lineHeight: 1.55, color: K.dim }}>{budget.msg}</div>
      </div>
    )}

    <div style={{ border: `1px solid ${K.line}`, background: "rgba(255,255,255,0.02)", borderRadius: 14, padding: "16px 18px", marginBottom: 16, fontSize: 13, lineHeight: 1.55, color: K.dim }}>
      {leasePay ? (
        <>
          <strong style={{ color: K.text }}>A simple budget check (optional):</strong> keep the lease payment under 8% of your take-home pay, and be careful about cash due at signing. A lease is not a loan, so the usual 20% down and 3-year loan advice does not apply the same way.
          <MathToggle>
            <p style={{ margin: 0 }}>Example: if you take home $4,000 a month, 8% is $320. Cash you put down on a lease does not build ownership, because you give the car back. Your comfort number still comes first.</p>
          </MathToggle>
        </>
      ) : (
        <>
          <strong style={{ color: K.text }}>A simple budget check (optional):</strong> put about 20% down, keep the loan to 3 years, and keep the payment under 8% of your take-home pay. People call this the 20/3/8 rule.
          <MathToggle>
            <p style={{ margin: 0 }}>Example: if you take home $4,000 a month, 8% is $320. On a $30,000 car, 20% down is $6,000, leaving $24,000 to borrow. This is a gut-check, not a requirement. Your comfort number still comes first.</p>
          </MathToggle>
        </>
      )}
    </div>

    <button onClick={() => onNavigate && onNavigate("decoder", { dealType: answers?.paymentMethod || "finance", price: String(listingPrice(live, condition, mileage) || Math.round((tLow + tHigh) / 2)), carName: name })} style={{ width: "100%", padding: "15px", borderRadius: 14, cursor: "pointer", background: K.gold, color: "#1b1915", border: "none", fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Found one? Decode the deal →</button>
    <button onClick={() => setFindOpen((v) => !v)} aria-expanded={findOpen} style={{ width: "100%", padding: "14px", borderRadius: 14, cursor: "pointer", background: "rgba(207,170,90,0.12)", color: K.gold, border: "1px solid rgba(207,170,90,0.35)", fontSize: 15, fontWeight: 700, marginBottom: 10 }}>
      {findOpen ? "Hide listings" : "Help me find one"}
    </button>
    {findOpen && <ListingFinder car={car} condition={condition === "new" ? "new" : "used"} mileage={condition === "new" ? null : mileage} cutoff={live?.mileageCutoff} dealType={answers?.paymentMethod || "finance"} onNavigate={onNavigate} />}
    <CheatSheet carName={name} shopDesc={shopDesc} pay={answers?.paymentMethod || "finance"} price={listingPrice(live, condition, mileage) || Math.round((tLow + tHigh) / 2)} lease={leasePay} />
    <button onClick={() => go(-1)} style={{ width: "100%", padding: "14px", borderRadius: 14, cursor: "pointer", background: "transparent", color: K.dim, border: `1px solid ${K.line}`, fontSize: 14, fontWeight: 600 }}>‹ Back a step</button>

    <div style={{ fontSize: 12.5, color: K.faint, lineHeight: 1.5, marginTop: 16, textAlign: "center" }}>
      Prices from current listings are averages of real asking prices, not a quote. If listings aren't available, we show our own estimate instead.
    </div>
  </>);
}

// ─── QUIZ & RESULTS UI PIECES ───
// Defined at module level (not inside CarMatchmaker) so React doesn't remount them on every
// render — that reset live prices and photos and dropped keyboard focus.
const SOURCE_NOTE = {
  featured: "Written by Garage Knight from our own research. The price is our estimate for the years shown.",
  gen: "Fuel numbers are official government ratings from fueleconomy.gov. The price and the other ratings are our estimates.",
};
const Section = ({ label, color, bg, children }) => (
  <div style={{ padding: "12px 14px", background: bg, borderRadius: 10, marginBottom: 10, borderLeft: `3px solid ${color}` }}>
    <div style={{ fontSize: 12, fontWeight: 700, color, letterSpacing: "0.1em", marginBottom: 4, textTransform: "uppercase" }}>{label}</div>
    <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.55 }}>{children}</div>
  </div>
);

export { CheatSheet, LEASE, leaseMonthly };
export function MathToggle({ children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} style={{
        background: "none", border: "none", padding: "10px 0", minHeight: 44, color: C.gold,
        fontSize: 13.5, fontWeight: 650, cursor: "pointer",
      }}>{open ? "Hide the math" : "Show the math"}</button>
      {open && <div id={id} style={{ fontSize: 13, color: C.dim, lineHeight: 1.55, paddingBottom: 4 }}>{children}</div>}
    </div>
  );
}

function plainSpeak(text) {
  if (!text) return text;
  return String(text)
    .replace(/depreciation hit/gi, "big drop in value")
    .replace(/depreciation/gi, "drop in value")
    .replace(/certified pre-owned/gi, "certified pre-owned (a used car the maker inspected and warrantied)")
    .replace(/\bCPO\b/g, "certified pre-owned (a used car the maker inspected and warrantied)")
    .replace(/\btrims\b/gi, "versions")
    .replace(/\btrim\b/gi, "version")
    .replace(/\bAWD\b/g, "all-wheel drive (power to all four wheels)")
    .replace(/\bMPGe\b/g, "MPGe (miles per gallon equivalent, for electric cars)")
    .replace(/\bMPG\b/g, "MPG (miles per gallon)")
    .replace(/\bOEM\b/g, "factory parts from the carmaker")
    .replace(/aftermarket/gi, "aftermarket (parts not made by the carmaker)")
    .replace(/\bturbocharged\b/gi, "turbocharged (a booster that adds engine power)")
    .replace(/\bturbo\b/gi, "turbo (a booster that adds engine power)");
}

function LeaseMath({ price }) {
  const apr = (LEASE.moneyFactor * 2400).toFixed(1);
  return (
    <div>
      <p style={{ margin: "0 0 8px" }}>A lease payment has two parts. Depreciation is the value the car is expected to lose while you have it, divided across the months. The rent charge is the lease's interest, written as a money factor.</p>
      <p style={{ margin: "0 0 8px" }}>Our estimates, not a quote: {LEASE.term} months, {LEASE.milesPerYear.toLocaleString("en-US")} miles a year, the car still worth about {Math.round(LEASE.residualPct * 100)}% of the price at the end (the residual), a money factor of {LEASE.moneyFactor} (about {apr}% interest), and a {moneyLabel(LEASE.acquisitionFee)} acquisition fee the lease company charges to start the lease. Tax and the amount due at signing vary by dealer and state.</p>
      {price ? <p style={{ margin: 0 }}>For a {moneyLabel(price)} price: amount financed for the lease is {moneyLabel(price + LEASE.acquisitionFee)}. Estimated value at the end is {moneyLabel(price * LEASE.residualPct)}. Monthly ≈ (amount financed − ending value) ÷ {LEASE.term} + (amount financed + ending value) × {LEASE.moneyFactor}.</p> : null}
    </div>
  );
}

function PriceSummary({ car, live, finance, lease, used, mileage, estimate }) {
  const cutoff = live?.mileageCutoff;
  const lower = live?.lowerMileage;
  const higher = live?.higherMileage;
  const typical = live?.typical;
  const row = (label, group, explain) => (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
        <span style={{ fontSize: 13.5, fontWeight: 650, color: C.text, lineHeight: 1.35 }}>{label}</span>
        <span style={{ textAlign: "right", flexShrink: 0 }}>
          <span style={{ display: "block", fontSize: 18, fontWeight: 650, color: C.text }}>{onePrice(group.average, finance, lease)}</span>
          {(finance || lease) && <span style={{ display: "block", fontSize: 12.5, color: C.faint }}>{moneyLabel(group.average)} price</span>}
        </span>
      </div>
      {explain && <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 2 }}>{explain}</div>}
    </div>
  );
  const yearBit = (group, other, older) => {
    if (!group?.yearAvg) return "";
    const year = Math.round(group.yearAvg);
    const knowsAge = other?.yearAvg && (older ? group.yearAvg < other.yearAvg - 0.4 : group.yearAvg > other.yearAvg + 0.4);
    if (knowsAge) return ` In these listings they are ${older ? "older" : "newer"} models, averaging ${year}.`;
    return ` These listings average the ${year} model year.`;
  };
  let body;
  if (used && cutoff && (lower || higher)) {
    const lowExplain = `Higher-mileage listings, ${milesLabel(cutoff)} miles or more.` + yearBit(higher, lower, true);
    const highExplain = `Lower-mileage listings, under ${milesLabel(cutoff)} miles.` + yearBit(lower, higher, false);
    body = (
      <>
        {higher && row("Lower average price", higher, lowExplain)}
        {typical?.average && row("Middle average price", typical, "Typical for this used car — the average asking price across these current listings.")}
        {lower && row("Higher average price", lower, highExplain)}
        {live?.mileageNote && <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>{live.mileageNote}</div>}
        <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>
          Averages of current asking prices from auto.dev{car.fitYears ? ". " + car.fitYears + " models fit your budget" : ""}.
        </div>
        <MathToggle>
          {higher && <p style={{ margin: "0 0 8px" }}>Lower average: we averaged {higher.count} current asking prices for listings at or above {milesLabel(cutoff)} miles{higher.yearAvg ? ", whose model years average " + Math.round(higher.yearAvg) : ""}.</p>}
          {typical?.average && <p style={{ margin: "0 0 8px" }}>Middle average: we averaged {typical.count} recently updated asking prices inside the normal price range for this car. That keeps the typical price from being pulled toward only the cheapest or only the most expensive listings.</p>}
          {lower && <p style={{ margin: "0 0 8px" }}>Higher average: we averaged {lower.count} current asking prices for listings under {milesLabel(cutoff)} miles{lower.yearAvg ? ", whose model years average " + Math.round(lower.yearAvg) : ""}.</p>}
          <p style={{ margin: "0 0 8px" }}>The cutoff is the middle mileage of those listings, rounded to the nearest 5,000 miles. The typical average uses recently updated listings inside the price band, not the cheapest or priciest cars. Extra searches sorted by mileage fill in the lower-mile and higher-mile groups. Source: auto.dev dealer listings. These are averages, not a quote.</p>
          {finance && <p style={{ margin: 0 }}>Each monthly figure assumes a 7.5% yearly interest rate, 72 payments, and $0 down, rounded to the nearest $5. That is our estimate, not a lender's offer.</p>}
          {lease && <LeaseMath />}
        </MathToggle>
      </>
    );
  } else if (!used && typical?.average) {
    body = (
      <>
        {row("Typical new price", typical, "Average asking price of current new listings.")}
        <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>
          Average of current asking prices from auto.dev{car.fitYears ? ". " + car.fitYears + " models fit your budget" : ""}.
        </div>
        <MathToggle>
          <p style={{ margin: "0 0 8px" }}>We averaged {typical.count} current asking prices for new listings of this car. Source: auto.dev. This is an average, not a quote.</p>
          {finance && <p style={{ margin: 0 }}>The monthly figure assumes a 7.5% yearly interest rate, 72 payments, and $0 down, rounded to the nearest $5. That is our estimate, not a lender's offer.</p>}
          {lease && <LeaseMath />}
        </MathToggle>
      </>
    );
  } else if (used && typical?.average) {
    body = (
      <>
        {row("Average asking price", typical)}
        <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>
          {live?.mileageNote || "Mileage wasn't available on enough listings to split lower and higher miles."} This is one average of current asking prices{car.fitYears ? ". " + car.fitYears + " models fit your budget" : ""}.
        </div>
        <MathToggle>
          <p style={{ margin: "0 0 8px" }}>We averaged {typical.count} current asking prices from auto.dev. This is an average, not a quote.</p>
          {finance && <p style={{ margin: 0 }}>The monthly figure assumes a 7.5% yearly interest rate, 72 payments, and $0 down, rounded to the nearest $5. That is our estimate, not a lender's offer.</p>}
          {lease && <LeaseMath />}
        </MathToggle>
      </>
    );
  } else {
    body = (
      <>
        {row("Our estimate", { average: estimate })}
        <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>
          Our estimate{car.fitYears ? " for " + car.fitYears : ""}, for the years that fit your budget. Current listing averages aren't in yet.
        </div>
        {(finance || lease) && <MathToggle>
          {finance && <p style={{ margin: 0 }}>This monthly figure starts from our price estimate of {moneyLabel(estimate)}, then assumes a 7.5% yearly interest rate, 72 payments, and $0 down, rounded to the nearest $5. It is not a lender's offer.</p>}
          {lease && <LeaseMath price={estimate} />}
        </MathToggle>}
      </>
    );
  }
  return <div>{body}</div>;
}

function cheatText({ carName, shopDesc, pay, price, lease, extras }) {
  const target = lease
    ? `Lease target: about ${moneyLabel(leaseMonthly(price))} a month. That estimate assumes ${LEASE.term} months, ${LEASE.milesPerYear.toLocaleString("en-US")} miles a year, and that the car is still worth about ${Math.round(LEASE.residualPct * 100)}% at the end. Ask for the selling price, the ending value, the lease interest rate, the miles allowed, and every fee in writing.`
    : pay === "cash"
      ? `Target price: about ${moneyLabel(price)}. Ask for the out-the-door price in writing. That is the total to drive away, with every fee included.`
      : `Target price: about ${moneyLabel(price)}. Ask for the out-the-door price in writing — the total to drive away, with every fee included — then compare the loan separately.`;
  return [
    "Garage Knight — take this to the dealer",
    carName,
    ...(shopDesc ? [shopDesc] : []),
    target,
    "",
    "Push back on:",
    "- Paint or fabric protection you did not ask for",
    "- VIN etching or nitrogen in the tires",
    "- A paperwork fee that is much higher than a normal doc fee",
    "- Add-ons already included in the monthly payment without being listed",
    ...(extras || []).map((line) => "- " + line),
    "",
    "Ask:",
    "1. What is the selling price of the car, before fees?",
    "2. What is the out-the-door price — the total to drive away — with every fee listed?",
    lease ? "3. What ending value, lease interest rate, length, and yearly miles is this payment based on?" : "3. What interest rate and loan length is this payment based on?",
    "4. Which fees can be removed?",
    "5. Can I take the written offer and think it over?",
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
}

function CheatSheet({ carName, shopDesc, pay, price, lease, extras }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = cheatText({ carName, shopDesc, pay, price, lease, extras });
  const copy = () => navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {});
  return (
    <div style={{ marginBottom: 10 }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ width: "100%", minHeight: 44, padding: "12px 14px", borderRadius: 14, cursor: "pointer", background: "transparent", color: C.gold, border: `1px solid ${C.line}`, fontSize: 15, fontWeight: 700 }}>
        {open ? "Hide dealer cheat sheet" : "Take to the Dealer"}
      </button>
      {open && (
        <div className="cheat-sheet" style={{ marginTop: 10, border: `1px solid ${C.line}`, borderRadius: 14, padding: 14, background: "rgba(255,255,255,0.02)" }}>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 13.5, lineHeight: 1.5, color: C.text, margin: "0 0 10px" }}>{text}</pre>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={copy} style={{ minHeight: 44, padding: "10px 14px", borderRadius: 12, cursor: "pointer", background: C.gold, color: "#1b1915", border: "none", fontWeight: 700 }}>{copied ? "Copied" : "Copy cheat sheet"}</button>
            <button type="button" onClick={() => window.print()} style={{ minHeight: 44, padding: "10px 14px", borderRadius: 12, cursor: "pointer", background: "transparent", color: C.gold, border: `1px solid ${C.line}`, fontWeight: 700 }}>Print</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ListingFinder({ car, condition, mileage, cutoff, dealType, onNavigate }) {
  const [state, setState] = useState({ status: "loading", listings: [] });
  const [zip, setZip] = useState("");
  const [radius, setRadius] = useState("nationwide");
  const zipOk = /^\d{5}$/.test(zip);
  useEffect(() => {
    const [make, model] = lookupCar(car);
    if (!make || !model) { setState({ status: "empty", listings: [] }); return; }
    const q = new URLSearchParams({ make, model, view: "listings", condition });
    if (car.liveYears) q.set("year", car.liveYears);
    if (condition === "used" && mileage) q.set("miles", mileage);
    if (condition === "used" && cutoff) q.set("cutoff", String(cutoff));
    if (zipOk && radius !== "nationwide") { q.set("zip", zip); q.set("distance", radius); }
    let alive = true;
    setState({ status: "loading", listings: [] });
    fetch(`/api/car-data?${q.toString()}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        if (!alive) return;
        if (!d || d.source === "error" || d.source === "no-key") setState({ status: "error", listings: [] });
        else setState({ status: d.listings?.length ? "ready" : "empty", listings: d.listings || [], cutoff: d.mileageCutoff });
      })
      .catch(() => { if (alive) setState({ status: "error", listings: [] }); });
    return () => { alive = false; };
  }, [car._key, car.liveYears, condition, mileage, cutoff, zipOk, zip, radius]);

  const band = condition !== "used" ? "new"
    : mileage === "low" ? "lower-mileage"
    : mileage === "high" ? "higher-mileage"
    : "average-mileage";
  return (
    <div style={{ border: `1px solid ${C.line}`, background: "rgba(255,255,255,0.02)", borderRadius: 14, padding: "14px 14px 6px", marginBottom: 12 }}>
      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5, marginBottom: 10 }}>
        {condition === "new" ? "New" : "Used"} {car.name} listings for sale right now{condition === "used" ? `, ${band}` : ""}. Asking prices from dealers, via auto.dev.
        {condition === "used" && !cutoff ? " The mileage split isn't ready yet, so this list isn't limited by miles." : ""}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
        <label style={{ fontSize: 12.5, color: C.faint }}>
          ZIP code, optional
          <input inputMode="numeric" value={zip} maxLength={5} onChange={(e) => setZip(e.target.value.replace(/\D/g, "").slice(0, 5))}
            placeholder="e.g. 78701" aria-label="ZIP code"
            style={{ display: "block", width: "100%", marginTop: 4, minHeight: 44, padding: "10px 12px", borderRadius: 10, background: "rgba(255,255,255,0.04)", border: `1.5px solid ${C.line}`, color: C.text, fontSize: 16, boxSizing: "border-box" }} />
        </label>
        <label style={{ fontSize: 12.5, color: C.faint }}>
          How far to look
          <select value={radius} onChange={(e) => setRadius(e.target.value)} aria-label="Search distance" disabled={!zipOk}
            style={{ display: "block", width: "100%", marginTop: 4, minHeight: 44, padding: "10px 12px", borderRadius: 10, background: "#1b1915", border: `1.5px solid ${C.line}`, color: C.text, fontSize: 16, boxSizing: "border-box" }}>
            <option value="nationwide">Nationwide</option>
            <option value="25">25 miles</option>
            <option value="50">50 miles</option>
            <option value="100">100 miles</option>
            <option value="250">250 miles</option>
          </select>
        </label>
      </div>
      {zip && !zipOk && <div style={{ fontSize: 13, color: C.faint, marginBottom: 8 }}>Enter a 5-digit ZIP code to search nearby. Until then, the search stays nationwide.</div>}
      {state.status === "loading" && <div style={{ fontSize: 14, color: C.faint, padding: "8px 0 14px" }}>Looking up cars for sale…</div>}
      {state.status === "error" && <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.5, padding: "4px 0 14px" }}>We couldn't load listings just now. Try again in a moment, or decode a deal you already found.</div>}
      {state.status === "empty" && <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.5, padding: "4px 0 10px" }}>
        {zipOk && radius !== "nationwide"
          ? `No matching listings within ${radius} miles of ${zip}. You can widen the search or look nationwide.`
          : "No matching listings turned up for this car and mileage choice. Try a different mileage, or check back later."}
      </div>}
      {state.status === "ready" && state.listings.length < 3 && zipOk && radius !== "nationwide" && (
        <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, marginBottom: 8 }}>Only {state.listings.length} listing{state.listings.length === 1 ? "" : "s"} within {radius} miles. Widen the search if you want more choices.</div>
      )}
      {zipOk && radius !== "nationwide" && (state.status === "empty" || (state.status === "ready" && state.listings.length < 3)) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {radius !== "250" && <button type="button" onClick={() => setRadius(radius === "25" ? "50" : radius === "50" ? "100" : "250")} style={{ minHeight: 44, padding: "10px 14px", borderRadius: 12, cursor: "pointer", background: "rgba(207,170,90,0.12)", color: C.gold, border: "1px solid rgba(207,170,90,0.35)", fontWeight: 650 }}>Search farther</button>}
          <button type="button" onClick={() => setRadius("nationwide")} style={{ minHeight: 44, padding: "10px 14px", borderRadius: 12, cursor: "pointer", background: "transparent", color: C.gold, border: `1px solid ${C.line}`, fontWeight: 650 }}>Search nationwide</button>
        </div>
      )}
      {state.status === "ready" && state.listings.map((item, i) => {
        const where = [item.city, item.state].filter(Boolean).join(", ");
        return (
          <div key={(item.url || "") + i} style={{ borderTop: `1px solid ${C.line}`, padding: "12px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
              <span style={{ fontSize: 16, fontWeight: 650, color: C.text }}>{moneyLabel(item.price)}</span>
              <span style={{ fontSize: 13, color: C.faint }}>{item.year || "Year n/a"}{item.miles != null ? " · " + milesLabel(item.miles) + " mi" : ""}</span>
            </div>
            <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.45, marginTop: 3 }}>
              {[item.dealer, where].filter(Boolean).join(" · ") || "Dealer details weren't listed"}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, fontWeight: 650, color: C.gold, minHeight: 44, display: "inline-flex", alignItems: "center" }}>View listing</a>}
              <button type="button" onClick={() => onNavigate && onNavigate("decoder", { dealType, price: String(item.price), carName: car.name })} style={{ background: "none", border: "none", padding: "10px 0", minHeight: 44, color: C.gold, fontSize: 13, fontWeight: 650, cursor: "pointer" }}>
                Check this price in the Deal Decoder
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RunningCost({ car }) {
  const cost = runningCost(car);
  const epa = epaRating(car);
  return (
    <div style={{ border: `1px solid ${C.line}`, background: "rgba(255,255,255,0.02)", borderRadius: 14, padding: "16px 18px", marginBottom: 16 }}>
      <div style={{ fontSize: 12, letterSpacing: 1.5, fontWeight: 700, color: C.gold, marginBottom: 8 }}>ESTIMATED MONTHLY RUNNING COST</div>
      {cost ? (
        <>
          <div style={{ fontSize: 22, fontWeight: 650, color: C.text }}>About {moneyLabel(cost.monthly)} a month</div>
          <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, marginTop: 6 }}>
            {cost.electric ? "Charging" : "Fuel"} estimate only. It uses the official rating of up to {cost.mpg} {cost.electric ? "MPGe (miles per gallon equivalent)" : "MPG (miles per gallon)"}
            {cost.sourceName && cost.sourceName !== car.name ? " for the " + cost.sourceName : ""}. A real bill depends on how you drive and local prices.
          </div>
        </>
      ) : (
        <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5 }}>
          We don't have an official government miles-per-gallon rating for this exact car, so we won't invent a monthly fuel or charging cost.
          {car.efficiency ? " Our efficiency rating is " + (car.efficiency === "high" ? "thrifty" : car.efficiency === "low" ? "thirsty" : "typical") + "." : ""}
        </div>
      )}
      <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, marginTop: 8 }}>{upkeepNote(car.reliability)}</div>
      <div style={{ fontSize: 13, color: C.faint, lineHeight: 1.5, marginTop: 6 }}>Insurance is not included. It depends on your location, driving record, and the car, and we don't have a fair number for that.</div>
      <MathToggle>
        {cost ? (
          <p style={{ margin: "0 0 8px" }}>
            We assume {RUN.milesPerYear.toLocaleString("en-US")} miles a year, the same yearly miles the EPA uses for its fuel-cost figure, which is {Math.round(cost.milesPerMonth).toLocaleString("en-US")} miles a month.
            {cost.electric
              ? ` Charging cost ≈ miles ÷ ${cost.mpg} MPGe × ${RUN.kwhPerGallon} kilowatt-hours per gallon-equivalent × $${RUN.kwhPrice.toFixed(4)} per kilowatt-hour. The electricity price is the U.S. residential average for ${RUN.kwhAsOf}, from the Energy Information Administration.`
              : ` Fuel cost ≈ miles ÷ ${cost.mpg} MPG × $${RUN.gasPrice.toFixed(3)} per gallon. The gas price is the U.S. average for regular gasoline in ${RUN.gasAsOf}, from the Energy Information Administration.`}
            {" "}The rating is the best official combined rating in our catalog for that model, so a less efficient version can cost more. This is an estimate, not a bill.
          </p>
        ) : (
          <p style={{ margin: "0 0 8px" }}>A monthly fuel cost needs an official miles-per-gallon or MPGe rating. This car's write-up does not include one, and we did not find a matching government rating under the same model name.</p>
        )}
        <p style={{ margin: 0 }}>Maintenance is shown only as our high, typical, or lower upkeep rating. We do not turn that rating into a made-up dollar amount. {epa ? "" : ""}</p>
      </MathToggle>
    </div>
  );
}

function CarCard({ car, rank, finance, lease, onZeroIn, picked, onPick }) {
  const ranked = typeof rank === "number";
  const highlight = rank === 0;
  const live = useLivePrice(car);
  const low = car.priceLowNum, high = car.priceHighNum, used = car.newOrUsed === "used";
  return (
    <article style={{
      background: highlight ? "linear-gradient(135deg, rgba(207,170,90,0.1), rgba(207,170,90,0.02))" : "rgba(255,255,255,0.02)",
      border: highlight ? "1.5px solid rgba(207,170,90,0.3)" : "1.5px solid rgba(255,255,255,0.07)",
      borderRadius: 18, padding: 22, marginBottom: 16,
      animation: `fadeUp 0.5s ease ${(rank || 0) * 0.12}s both`,
    }}>
      <CarPhoto name={car._key} body={car.body} year={car.year} mm={car.mm} imageUrl={live?.imageUrl} imageUrls={live?.imageUrls} />
      {ranked && (
        <div style={{ fontSize: 12, fontWeight: 700, color: highlight ? C.gold : C.faint,
          letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 6 }}>
          {["Best match", "Strong alternative", "Dark horse"][rank]}
        </div>
      )}
      <h3 style={{ fontSize: highlight ? 26 : 22, fontWeight: 400, margin: 0,
        fontFamily: "'Instrument Serif', serif", color: C.text, lineHeight: 1.2 }}>{car.name}</h3>
      <div style={{ fontSize: 13, color: C.faint, marginTop: 4 }}>{car.facts}</div>

      <div style={{ margin: "14px 0 4px", padding: "12px 14px", borderRadius: 12,
        background: used ? "rgba(120,200,120,0.07)" : "rgba(207,170,90,0.08)",
        border: `1px solid ${used ? "rgba(120,200,120,0.22)" : "rgba(207,170,90,0.22)"}` }}>
        <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: used ? "#8c8" : C.gold }}>
          {used ? "Used" : "New"}
        </div>
        <PriceSummary car={car} live={live} finance={finance} lease={lease} used={used} estimate={Math.round((low + high) / 2)} />
      </div>

      {car.gates?.length > 0 && (
        <div style={{ fontSize: 13.5, color: C.red, lineHeight: 1.5, marginTop: 10 }}>
          Heads up: this one doesn't fit your {car.gates.join(" or ")}.
        </div>
      )}
      <div style={{ margin: "14px 0" }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: C.gold, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>Why it fits you</div>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {car.reasons.map((r) => (
            <li key={r} style={{ display: "flex", gap: 8, fontSize: 14.5, color: C.text, lineHeight: 1.5, marginBottom: 4 }}>
              <span aria-hidden="true" style={{ color: C.gold }}>✓</span><span>{r}</span>
            </li>
          ))}
        </ul>
      </div>

      {!car.gen && <Section label="What it feels like" color={C.gold} bg="rgba(255,255,255,0.03)">{plainSpeak(car.visceral)}</Section>}
      {car.gen && <Section label="The facts" color={C.gold} bg="rgba(255,255,255,0.03)">{plainSpeak(car.visceral)}</Section>}
      <Section label={car.gen ? "Good to know" : "Watch out for"} color="#e0a95a" bg="rgba(220,160,80,0.04)">{plainSpeak(car.watchOut)}</Section>
      <Section label="Pro tip" color="#9cc9ee" bg="rgba(120,180,220,0.04)">{plainSpeak(car.proTip)}</Section>
      <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.5, marginTop: 4 }}>{SOURCE_NOTE[car.gen ? "gen" : "featured"]}</div>
      <button onClick={() => onZeroIn(car)} style={{
        width: "100%", marginTop: 14, padding: "14px", borderRadius: 12, cursor: "pointer",
        background: highlight ? "linear-gradient(135deg, #cfaa5a, #b8923e)" : "rgba(207,170,90,0.12)",
        color: highlight ? C.bg : C.gold, border: highlight ? "none" : "1px solid rgba(207,170,90,0.35)", fontSize: 15, fontWeight: 700,
      }}>Zero in on this one →</button>
      {onPick && (
        <button type="button" onClick={() => onPick(car)} aria-pressed={!!picked} style={{
          width: "100%", marginTop: 8, minHeight: 44, padding: "12px", borderRadius: 12, cursor: "pointer",
          background: picked ? "rgba(207,170,90,0.16)" : "transparent", color: C.gold,
          border: `1px solid ${picked ? "rgba(207,170,90,0.45)" : C.line}`, fontSize: 14, fontWeight: 700,
        }}>{picked ? "Added to compare" : "Add to compare"}</button>
      )}
    </article>
  );
}

const Pill = ({ label, selected, onClick, icon, desc }) => (
  <button onClick={onClick} style={{
    display: "flex", alignItems: "center", gap: 14, width: "100%",
    padding: desc ? "16px 18px" : "14px 18px",
    background: selected ? "rgba(207,170,90,0.1)" : "rgba(255,255,255,0.02)",
    border: selected ? "1.5px solid rgba(207,170,90,0.5)" : "1.5px solid rgba(255,255,255,0.07)",
    borderRadius: 14, cursor: "pointer", textAlign: "left", color: "#ede8dc",
    transition: "all 0.25s ease",
  }}>
    {icon && <span style={{ fontSize: 24, width: 36, textAlign: "center", flexShrink: 0 }}>{icon}</span>}
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 15, fontWeight: 600,
        color: selected ? "#cfaa5a" : "#ede8dc" }}>{label}</div>
      {desc && <div style={{ fontSize: 13.5, color: "rgba(237,232,220,0.7)", marginTop: 3, lineHeight: 1.45 }}>{desc}</div>}
    </div>
    {selected && <div style={{ width: 20, height: 20, borderRadius: "50%", background: "#cfaa5a",
      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ color: "#1b1915", fontSize: 12, fontWeight: 700 }}>✓</span>
    </div>}
  </button>
);

const QuizNav = ({ step, onBack, canNext = true, nextLabel = "Continue", onNext, showBack = true }) => (
  <div style={{ display: "flex", gap: 12, marginTop: 32 }}>
    {showBack && step > 1 && (
      <button onClick={onBack} style={{ padding: "14px 22px", borderRadius: 50,
        background: "transparent", border: "1.5px solid rgba(255,255,255,0.08)",
        color: "rgba(237,232,220,0.68)", cursor: "pointer", fontSize: 14, fontWeight: 500 }}>Back</button>
    )}
    <button onClick={canNext ? onNext : undefined} disabled={!canNext} style={{
      flex: 1, padding: "14px 24px", borderRadius: 50,
      background: canNext ? "linear-gradient(135deg, #cfaa5a, #b8923e)" : "rgba(255,255,255,0.05)",
      border: "none", cursor: canNext ? "pointer" : "default", fontSize: 15, fontWeight: 600,
      color: canNext ? "#1b1915" : "rgba(237,232,220,0.62)",
      transition: "all 0.3s ease",
      boxShadow: canNext ? "0 4px 20px rgba(207,170,90,0.2)" : "none",
    }}>{nextLabel}</button>
  </div>
);

const SectionTag = ({ label }) => (
  <div style={{ fontSize: 12, fontWeight: 700,
    letterSpacing: "0.18em", textTransform: "uppercase", color: "#cfaa5a", marginBottom: 14 }}>{label}</div>
);

const Title = ({ children }) => (
  <h2 style={{ fontSize: 28, fontWeight: 400, fontFamily: "'Instrument Serif', serif",
    letterSpacing: "-0.01em", lineHeight: 1.25, marginBottom: 8, color: "#ede8dc" }}>{children}</h2>
);

const Subtitle = ({ children }) => (
  <p style={{ fontSize: 14.5, color: "rgba(237,232,220,0.68)", marginBottom: 28,
    lineHeight: 1.55, fontWeight: 400 }}>{children}</p>
);

const MM_KEY = "gk-matchmaker";
const EMPTY_ANSWERS = {
  lovedCars: [],
  currentCarInput: "",
  currentLoveInput: [],
  currentLoveText: "",
  powertrain: [],
  vibe: [],
  driveStyle: [],
  cabinPriorities: [],
  hiddenFactors: [],
  passengers: [],
  primaryUse: [],
  dealbreakers: [],
  cargoNeeds: null,
  paymentMethod: "finance",
  monthlyBudget: null,
  cashBudget: null,
  openToUsed: null,
  ownershipLength: null,
  techComfort: null,
};
const LOADING_IDX = STEPS.findIndex((st) => st.id === "loading");
const RESULTS_IDX = STEPS.findIndex((st) => st.id === "results");
const OWNERSHIP_IDX = STEPS.findIndex((st) => st.id === "ownership");

function CompareColumn({ car, pay, cond, onZeroIn }) {
  const live = useLivePrice(car, cond);
  const low = car.fullLow || car.priceLowNum;
  const high = car.fullHigh || car.priceHighNum;
  const conditionPrice = cond === "new" ? Math.round(high) : Math.round(low);
  const price = listingPrice(live, cond, "balanced") || conditionPrice;
  const payLabel = pay === "cash" ? moneyLabel(price) : pay === "lease" ? "≈$" + leaseMonthly(price) + "/mo" : "≈$" + monthlyPayment(price) + "/mo";
  const cost = runningCost(car);
  const epa = epaRating(car);
  const body = car.body === "suv" ? "SUV" : car.body;
  return (
    <div style={{ flex: "0 0 168px", width: 168, border: `1px solid ${C.line}`, borderRadius: 14, padding: 12, background: "rgba(255,255,255,0.02)" }}>
      <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: 20, lineHeight: 1.15, marginBottom: 8 }}>{car.name}</div>
      <div style={{ fontSize: 12, color: C.faint, marginBottom: 8 }}>{cond === "new" ? "New" : "Used"}</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: C.text }}>{payLabel}</div>
      <div style={{ fontSize: 12.5, color: C.faint, marginBottom: 8 }}>{moneyLabel(price)} price{live?.typical ? "" : " · our estimate"}</div>
      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.45, marginBottom: 8 }}>{cost ? "About " + moneyLabel(cost.monthly) + "/mo " + (cost.electric ? "charging" : "fuel") : "Fuel cost not available"}</div>
      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.45, marginBottom: 8 }}>{car.seats || "?"} seats · {body}{car.awd ? " · all-wheel drive available" : ""}</div>
      <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.4, marginBottom: 8 }}>Cargo space in cubic feet is not in our catalog, so we don't guess it.</div>
      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.45, marginBottom: 8 }}>{epa ? "Up to " + epa.mpg + (epa.electric ? " MPGe" : " MPG") : "No official MPG rating"}</div>
      <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.45, marginBottom: 10 }}>{upkeepNote(car.reliability)}</div>
      <button type="button" onClick={() => onZeroIn(car)} style={{ width: "100%", minHeight: 44, padding: "10px 8px", borderRadius: 12, cursor: "pointer", background: "rgba(207,170,90,0.12)", color: C.gold, border: "1px solid rgba(207,170,90,0.35)", fontSize: 13, fontWeight: 700 }}>Zero in</button>
    </div>
  );
}

function CompareView({ cars, missing, pay, cond, onPay, onCond, onBack, onZeroIn }) {
  const [copied, setCopied] = useState(false);
  const link = shareLink(cars.map((c) => c.name), pay, cond);
  const copy = () => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {});
  return (
    <div>
      <button type="button" onClick={onBack} style={{ background: "none", border: "none", color: C.gold, cursor: "pointer", fontSize: 13.5, fontWeight: 600, padding: "10px 0", minHeight: 44 }}>‹ Back to matches</button>
      <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 32, lineHeight: 1.1, margin: "0 0 8px" }}>Compare your finalists.</h1>
      <p style={{ fontSize: 14, color: C.dim, lineHeight: 1.5, margin: "0 0 14px" }}>Side by side, using the payment style and new-or-used choice below. Prices are estimates unless a live listing average has loaded.</p>
      {missing?.length > 0 && <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5 }}>We couldn't find {missing.join(", ")} in the car list.</p>}
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        {[["finance", "Loan"], ["lease", "Lease"], ["cash", "Cash"]].map(([v, label]) => (
          <button key={v} type="button" onClick={() => onPay(v)} aria-pressed={pay === v} style={{ flex: 1, minHeight: 44, borderRadius: 12, cursor: "pointer", fontWeight: 650, background: pay === v ? "rgba(207,170,90,0.16)" : "transparent", color: pay === v ? C.gold : C.dim, border: `1px solid ${pay === v ? C.gold : C.line}` }}>{label}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {[["used", "Used"], ["new", "New"]].map(([v, label]) => (
          <button key={v} type="button" onClick={() => onCond(v)} aria-pressed={cond === v} style={{ flex: 1, minHeight: 44, borderRadius: 12, cursor: "pointer", fontWeight: 650, background: cond === v ? "rgba(207,170,90,0.16)" : "transparent", color: cond === v ? C.gold : C.dim, border: `1px solid ${cond === v ? C.gold : C.line}` }}>{label}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 8, marginBottom: 8 }}>
        {cars.map((car) => <CompareColumn key={car._key || car.name} car={car} pay={pay} cond={cond} onZeroIn={onZeroIn} />)}
      </div>
      {cars.length > 2 && <p style={{ fontSize: 12.5, color: C.faint, margin: "0 0 12px" }}>Swipe sideways to see every car.</p>}
      <button type="button" onClick={copy} style={{ width: "100%", minHeight: 44, padding: "12px", borderRadius: 14, cursor: "pointer", background: C.gold, color: "#1b1915", border: "none", fontSize: 15, fontWeight: 700 }}>{copied ? "Link copied" : "Share shortlist"}</button>
      <p style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.45, marginTop: 8 }}>The link opens this same shortlist, with the loan, lease, or cash choice and new or used. Fuel and upkeep notes use the same estimates as Zero In.</p>
    </div>
  );
}

function CarMatchmaker({ onHome, onNavigate, share }) {
  // Progress survives reloads and trips to other screens (per tab, via sessionStorage).
  const [saved] = useState(() => { try { return JSON.parse(sessionStorage.getItem(MM_KEY)) || {}; } catch { return {}; } });
  const [answers, setAnswers] = useState(saved.answers || EMPTY_ANSWERS);
  const [results, setResults] = useState(saved.results || null);
  const [step, setStep] = useState(() => {
    if (share) return RESULTS_IDX;
    const n = history.state?.step ?? saved.step ?? 0;
    return Math.min(n, saved.results ? RESULTS_IDX : OWNERSHIP_IDX);
  });
  const [zeroInCar, setZeroInCar] = useState(() => history.state?.zero || null);
  const [picked, setPicked] = useState([]);
  const [compareOpen, setCompareOpen] = useState(!!share);
  const [comparePay, setComparePay] = useState(share?.pay || answers.paymentMethod || "finance");
  const [compareCond, setCompareCond] = useState(share?.cond || "used");
  const [sharedCars, setSharedCars] = useState([]);
  const [shareMissing, setShareMissing] = useState([]);
  const [shareReady, setShareReady] = useState(!share);
  const [extraBatches, setExtraBatches] = useState(saved.extraBatches || []);
  const [loadingMore, setLoadingMore] = useState(null);
  const [showWarranty, setShowWarranty] = useState(false);
  const [showPowerInfo, setShowPowerInfo] = useState(false);
  const [showPayInfo, setShowPayInfo] = useState(false);
  const [error, setError] = useState(null);
  const timer = useRef(0); // bumps to cancel a pending results computation
  const [carCount, setCarCount] = useState(ALL_CARS.length);
  useEffect(() => {
    const count = () => setCarCount(ALL_CARS.length);
    loadFeatured().then(count); loadCatalog().then(count);
  }, []);
  useEffect(() => {
    if (!share) return;
    let alive = true;
    loadCatalog().then(() => {
      if (!alive) return;
      const found = [];
      const missing = [];
      for (const name of share.cars) {
        const raw = findNamedCar(name);
        if (!raw) { missing.push(name); continue; }
        try {
          const displayAvail = share.cond === "new" && raw.avail !== "used" ? "new" : "used";
          found.push(buildCarDisplay({ ...raw, gates: raw.gates || [], displayAvail }, { ...EMPTY_ANSWERS, paymentMethod: share.pay }));
        } catch {
          missing.push(name);
        }
      }
      setSharedCars(found);
      setShareMissing(missing);
      setShareReady(true);
      setCompareOpen(true);
      setStep(RESULTS_IDX);
    });
    return () => { alive = false; };
  }, [share]);
  useEffect(() => {
    if (!compareOpen) return;
    const cars = sharedCars.length ? sharedCars : picked;
    if (cars.length < 2) return;
    history.replaceState(history.state, "", shareLink(cars.map((c) => c.name), comparePay, compareCond));
  }, [compareOpen, comparePay, compareCond, sharedCars, picked]);
  const togglePick = (car) => setPicked((prev) => prev.some((c) => c._key === car._key) ? prev.filter((c) => c._key !== car._key) : prev.length >= 3 ? prev : [...prev, car]);
  const isPicked = (car) => picked.some((c) => c._key === car._key);

  const currentStep = STEPS[step];

  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  useEffect(() => {
    try { sessionStorage.setItem(MM_KEY, JSON.stringify({ step, answers, results, extraBatches })); } catch { /* storage full or blocked */ }
  }, [step, answers, results, extraBatches]);

  // Each quiz step is a browser history entry, so the phone's Back gesture steps back
  // through the quiz instead of leaving the app.
  useEffect(() => { history.replaceState({ ...history.state, view: "matchmaker", step }, ""); }, []);
  useEffect(() => {
    const onPop = (e) => {
      const st = e.state;
      if (st?.view !== "matchmaker") return;
      timer.current++;
      setZeroInCar(st.zero || null);
      setStep(Math.min(st.step ?? 0, results ? RESULTS_IDX : OWNERSHIP_IDX));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [results]);
  useEffect(() => () => { timer.current++; }, []);

  const goTo = (n) => { setStep(n); history.pushState({ view: "matchmaker", step: n }, ""); };
  const goNext = () => goTo(Math.min(step + 1, STEPS.length - 1));
  const goBack = () => (history.state?.step === step ? history.back() : goTo(Math.max(0, step - 1)));
  const openZeroIn = (car) => { setZeroInCar(car); history.pushState({ view: "matchmaker", step, zero: car }, ""); };
  const update = (key, val) => setAnswers((a) => ({ ...a, [key]: val }));
  const toggleMulti = (key, val) => {
    setAnswers((a) => {
      const curr = a[key] || [];
      return { ...a, [key]: curr.includes(val) ? curr.filter((v) => v !== val) : [...curr, val] };
    });
  };

  const removeLovedCar = (idx) => {
    update("lovedCars", answers.lovedCars.filter((_, i) => i !== idx));
  };

  // ─── AI RECOMMENDATION ───

  const getRecommendations = () => {
    setStep(LOADING_IDX);
    setError(null);
    setExtraBatches([]);

    // Wait for the wider catalog (up to 5s; the featured cars are the fallback) and a brief
    // beat so the loading animation feels intentional, then compute locally.
    const run = ++timer.current;
    Promise.all([loadFeatured(), Promise.race([loadCatalog(), wait(5000)]), wait(1600)]).then(() => {
      if (run !== timer.current) return; // the user navigated away meanwhile
      if (!ALL_CARS.length) { setError("We couldn't load our car list. Check your connection, then tap Try Again."); return; }
      try {
        const ranked = bestPerFamily(scoreCars(answers));
        // Never headline a car that breaks a must-have (budget, power type, body style).
        const fits = ranked.filter(c => !c.gates.length);
        const pool = fits.length ? fits : ranked;
        const { top: top3, note: brandNoteText } = selectTopThree(pool, answers);
        if (top3.length === 0) throw new Error("No matches");

        const chosen = new Set(top3.map(c => c.fam || c.name));
        const cars = top3.map(c => buildCarDisplay(c, answers));
        // Skipped same-brand siblings stay available here, just not in the top 3.
        const more = pool.filter(c => !chosen.has(c.fam || c.name) && c.score > -100).slice(0, 3).map(c => buildCarDisplay(c, answers));
        const philosophy = buildPhilosophy(answers, top3);
        const notice = !fits.length
          ? "Nothing in our garage checks every must-have you picked, so these are the closest — each card notes what it misses. Loosening your budget, power type, or body style will open things up."
          : fits.length < 3
          ? `Only ${fits.length === 1 ? "one car" : "two cars"} in our garage ${fits.length === 1 ? "checks" : "check"} every must-have you picked. Loosening your budget, power type, or body style will show more.`
          : null;
        setResults({ cars, more, philosophy, notice, brandNote: brandNoteText });
        goTo(RESULTS_IDX);
      } catch (err) {
        console.error("Scoring error:", err);
        setError("Something went wrong. Tap below to try again.");
      }
    });
  };

  // Turn a scored car into a display object (shared by initial + "show more")
  function buildCarDisplay(c, a) {
    const fit = budgetFit(c, priceTier(a));
    const power = carPowertrains(c);
    return {
      _key: c.name,
      name: c.name,
      fam: c.fam || c.name,
      gen: c.gen,
      mm: c.mm,
      body: c.body,
      year: fit.span ? fit.span.slice(-4) : c.years?.slice(-4),
      facts: [c.years, c.body === "suv" ? "SUV" : c.body[0].toUpperCase() + c.body.slice(1),
        power.includes("ev") ? "Electric" : power.includes("hybrid") ? (power.includes("gas") ? "Gas or hybrid" : "Hybrid") : "Gas",
        c.seats + " seats"].join(" · "),
      fitYears: fit.years,
      liveYears: fit.span,
      newOrUsed: fit.newest ? c.displayAvail : "used",
      priceLowNum: Math.round(fit.low),
      priceHighNum: Math.round(fit.high),
      fullLow: c.priceLow,
      fullHigh: c.priceHigh,
      avail: c.avail,
      gates: c.gates,
      reasons: whyCar(c, a, fit),
      visceral: c.visceral,
      watchOut: c.watchOut,
      proTip: c.proTip,
      seats: c.seats,
      reliability: c.reliability,
      efficiency: c.efficiency,
      mpg: c.mpg || null,
      range: c.range || null,
      power: carPowertrains(c),
      awd: !!c.awd,
    };
  }

  function bumpBudget(b) {
    if (!b) return "$700 – $1,200/month";
    if (b.startsWith("Under $400")) return "$400 – $700/month";
    if (b.startsWith("$400")) return "$700 – $1,200/month";
    if (b.startsWith("$700")) return "$1,200 – $2,000/month";
    if (b.startsWith("$1,200")) return "$2,000+/month";
    return null; // already at top
  }
  function bumpCash(b) {
    if (!b) return "$30k – $60k";
    if (b.startsWith("Under $15")) return "$15k – $30k";
    if (b.startsWith("$15")) return "$30k – $60k";
    if (b.startsWith("$30")) return "$60k – $100k";
    if (b.startsWith("$60")) return "$100k+";
    return null; // already at top
  }

  // "Show me three more, leaning in a direction"
  const showMore = (kind) => {
    setLoadingMore(kind);
    Promise.all([loadFeatured(), Promise.race([loadCatalog(), wait(3000)]), wait(700)]).then(() => {
      let mods = answers;
      let bias = null;
      let label = "";
      let prevHigh = null;
      if (kind === "sport") { bias = "sport"; label = "Leaning more driver-focused"; }
      else if (kind === "comfort") { bias = "comfort"; label = "Leaning more comfort & calm"; }
      else if (kind === "luxury") { bias = "luxury"; label = "Leaning more luxury"; }
      else if (kind === "practical") { bias = "practical"; label = "Leaning more practical & reliable"; }
      else if (kind === "budgetUp") {
        prevHigh = priceTier(answers)[1];
        if (answers.paymentMethod === "cash") {
          const bumped = bumpCash(answers.cashBudget);
          mods = { ...answers, cashBudget: bumped || answers.cashBudget };
          label = bumped ? "With a higher budget" : "At your top budget";
        } else {
          const bumped = bumpBudget(answers.monthlyBudget);
          mods = { ...answers, monthlyBudget: bumped || answers.monthlyBudget };
          label = bumped ? "With a higher budget" : "At your top budget";
        }
        bias = "budgetUp";
      }

      // Exclude everything already shown
      const shown = new Set([
        ...(results?.cars || []).map(c => c.fam),
        ...(results?.more || []).map(c => c.fam),
        ...extraBatches.flatMap(b => b.cars.map(c => c.fam)),
      ]);

      const nextPool = bestPerFamily(scoreCars(mods, bias, prevHigh))
        .filter(c => !shown.has(c.fam || c.name) && !c.gates.length);
      const next = selectTopThree(nextPool, mods).top.map(c => buildCarDisplay(c, mods));

      if (next.length > 0) {
        setExtraBatches(prev => [...prev, { label, cars: next }]);
      } else {
        setExtraBatches(prev => [...prev, { label: "That's every car in our garage that fits — try adjusting your answers for more", cars: [] }]);
      }
      setLoadingMore(null);
    });
  };

  // Generate a personalized "why these" intro + per-car reasoning from the answers
  function buildPhilosophy(a, picks) {
    const bits = [];
    const dArr = Array.isArray(a.driveStyle) ? a.driveStyle : a.driveStyle ? [a.driveStyle] : [];
    if (dArr.some(d => d.startsWith("Commanding"))) bits.push("your taste for a commanding, high seating position");
    if (dArr.some(d => d.startsWith("Connected"))) bits.push("your love of a connected, alive driving feel");
    else if (dArr.some(d => d.startsWith("Smooth"))) bits.push("your preference for a smooth, serene ride");
    else if (dArr.some(d => d.startsWith("Spirited"))) bits.push("your want for something spirited yet composed");
    else if (dArr.some(d => d.startsWith("Easy"))) bits.push("your want for something easy and effortless");

    if (a.hiddenFactors.some(f => f.startsWith("Reliability"))) bits.push("a strong emphasis on reliability");
    if (a.hiddenFactors.some(f => f.startsWith("I hate complicated"))) bits.push("a desire to avoid frustrating tech");
    if (a.openToUsed?.startsWith("Absolutely")) bits.push("an openness to a smart used buy");

    const lead = bits.length
      ? `These three balance ${bits.slice(0, 3).join(", ")}.`
      : "These three balance how you want the car to look, feel, and fit your life and budget.";
    return lead + " Each is a meaningfully different path to a car you'll genuinely love living with.";
  }

  // Build a personalized "why this car" sentence from matched attributes
  // Plain-English reasons, each tied to something the shopper told us (best first, max 4).
  function whyCar(car, a, fit) {
    const parts = [];
    const has = (list, prefix) => (Array.isArray(list) ? list : list ? [list] : []).some((x) => x.startsWith(prefix));
    const [bLo, bHi] = priceTier(a);
    if (!car.gates.includes("budget") && bHi < 999999)
      parts.push(`${fit.years ? "The " + fit.years + " models" : "It"} fit your budget`);
    const ptArr = Array.isArray(a.powertrain) ? a.powertrain : [];
    if (ptArr.includes("ev") && carPowertrains(car).includes("ev")) parts.push("Fully electric, as you asked");
    else if (ptArr.includes("hybrid") && carPowertrains(car).includes("hybrid")) parts.push("Comes as a hybrid — a gas engine plus a battery that helps save fuel");
    const db = a.dealbreakers || [];
    if (db.includes("Must be a truck / pickup") && car.body === "truck") parts.push("It's the pickup you need");
    if (db.includes("Must be a convertible") && car.body === "convertible") parts.push("The open-top car you asked for");
    if (db.includes("Must be an SUV / crossover") && car.body === "suv") parts.push("The SUV shape you asked for");
    if (db.includes("Manual transmission") && carHasManual(car)) parts.push("You can still get it with a manual, so you shift the gears yourself");
    if (db.includes("All-wheel / 4-wheel drive") && carHasAWD(car)) parts.push("Offered with all-wheel or four-wheel drive, so power can go to all four wheels");
    if (has(a.driveStyle, "Commanding") && ["suv", "truck", "minivan"].includes(car.body)) parts.push("Sits up high, with the view you wanted");
    if ((a.cargoNeeds?.startsWith("Serious") || (Array.isArray(a.primaryUse) ? a.primaryUse : []).some((u) => u.startsWith("I work out of"))) && ["suv", "wagon", "minivan", "truck"].includes(car.body))
      parts.push("Room for the cargo you described");
    const vibeMap = { Sculpted: "sculpted", Clean: "minimal", Bold: "aggressive", Retro: "retro", Rugged: "rugged", Elegant: "elegant" };
    if ((a.vibe || []).some((v) => Object.keys(vibeMap).some((k) => v.startsWith(k) && car.aesthetic.includes(vibeMap[k])))) parts.push("Its look matches the style you picked");
    const feel = { Connected: ["connected", "Feels connected and alive, the way you like"], Smooth: ["smooth", "Rides smooth and calm, the way you like"],
      Commanding: ["commanding", "Sits up high with the planted, commanding feel you like"], Spirited: ["balanced", "Spirited but composed, your sweet spot"] };
    const f = Object.entries(feel).find(([k, [d]]) => has(a.driveStyle, k) && car.drive === d
      && !(k === "Commanding" && ["suv", "truck", "minivan"].includes(car.body)));
    if (f) parts.push(f[1][1]);
    else if (has(a.driveStyle, "Easy") && (car.drive === "smooth" || car.drive === "balanced")) parts.push("Easy and relaxed to drive");
    if (has(a.hiddenFactors, "Reliability") && car.reliability === "high") parts.push(car.gen ? "From a brand with a strong reliability record" : "Known for strong reliability, which you flagged");
    if (has(a.hiddenFactors, "I hate complicated") && car.techComplexity === "low") parts.push("Simple, no-fuss controls");
    if (has(a.hiddenFactors, "I care about fuel") && car.efficiency === "high") parts.push("Easy on fuel");
    if (has(a.cabinPriorities, "Quiet") && car.cabin.includes("quiet")) parts.push("A genuinely quiet cabin");
    const seatsNeed = has(a.passengers, "5+") ? 7 : has(a.passengers, "Family") ? 5 : 0;
    if (seatsNeed && car.seats >= seatsNeed) parts.push(`Seats ${car.seats}, enough for your crew`);
    if (a.lovedCars.some((lc) => lc.name.toLowerCase().includes(car.name.split(" ")[0].toLowerCase()))) parts.push("Same maker as a car you loved");
    if (parts.length < 2) parts.push("A solid all-round match for your space and priorities");
    return parts.slice(0, 4);
  }

  // ─── SCREENS ───
  const renderStep = () => {
    switch (currentStep.id) {

      case "welcome":
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center",
            justifyContent: "center", minHeight: "80vh", textAlign: "center" }}>
            <div style={{ fontSize: 12, fontWeight: 700,
              letterSpacing: "0.25em", textTransform: "uppercase", color: "#cfaa5a", marginBottom: 28 }}>
              CAR MATCHMAKER
            </div>
            <h1 style={{ fontSize: 42, fontWeight: 400, fontFamily: "'Instrument Serif', serif",
              lineHeight: 1.15, marginBottom: 18, color: "#ede8dc", maxWidth: 400 }}>
              Every person has a perfect car. Let's find yours.
            </h1>
            <p style={{ fontSize: 15, color: "rgba(237,232,220,0.68)", maxWidth: 380,
              lineHeight: 1.6, marginBottom: 16 }}>
              We'll ask about cars you've loved, how you want to feel behind the wheel,
              what fits your life, and what fits your wallet.
            </p>
            <p style={{ fontSize: 13.5, color: "rgba(237,232,220,0.62)", maxWidth: 360,
              lineHeight: 1.6, marginBottom: 44, fontStyle: "italic" }}>
              New or used — some of the best cars ever made are available right now for a fraction of their original price. We'll find what's right for you.
            </p>
            <button onClick={goNext} style={{
              padding: "16px 48px", borderRadius: 50,
              background: "linear-gradient(135deg, #cfaa5a, #b8923e)", border: "none",
              cursor: "pointer", fontSize: 16, fontWeight: 600,
              color: "#1b1915", letterSpacing: "0.02em",
              boxShadow: "0 4px 24px rgba(207,170,90,0.25)",
            }}>Let's Start</button>
            <div style={{ fontSize: 12, color: "rgba(237,232,220,0.62)", marginTop: 18 }}>About 3 minutes</div>
          </div>
        );

      case "carHistory":
        const buildEntry = () => {
          const combined = [
            ...answers.currentLoveInput,
            ...(answers.currentLoveText?.trim() ? [answers.currentLoveText.trim()] : []),
          ];
          const name = answers.currentCarInput.trim() || (combined.length ? "A car I liked" : "");
          if (!name) return null;
          return { name, loved: combined.length ? combined : ["(just the vibe)"] };
        };
        const handleCarHistoryNext = () => {
          const entry = buildEntry();
          if (entry) {
            setAnswers(a => ({ ...a, lovedCars: [...a.lovedCars, entry],
              currentCarInput: "", currentLoveInput: [], currentLoveText: "" }));
          }
          goTo(2);
        };
        const hasCurrentInput = answers.currentCarInput.trim() || answers.currentLoveInput.length > 0 || answers.currentLoveText?.trim();

        return (<>
          <SectionTag label="Your Car Story" />
          <Title>Tell us about a car you've enjoyed</Title>
          <Subtitle>No need to know the make or model — just tell us what you liked. A rental, a friend's car, your old one... anything counts. (And if nothing comes to mind, that's totally fine — skip ahead.)</Subtitle>

          {answers.lovedCars.map((car, i) => (
            <div key={i} style={{ padding: "14px 16px", background: "rgba(207,170,90,0.08)",
              border: "1px solid rgba(207,170,90,0.2)", borderRadius: 12, marginBottom: 10,
              display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600, color: "#cfaa5a" }}>{car.name}</div>
                <div style={{ fontSize: 12, color: "rgba(237,232,220,0.62)", marginTop: 3 }}>{car.loved.join(" · ")}</div>
              </div>
              <button onClick={() => removeLovedCar(i)} style={{ background: "none", border: "none",
                color: "rgba(237,232,220,0.62)", cursor: "pointer", fontSize: 18, padding: "4px 8px" }}>×</button>
            </div>
          ))}

          {/* Descriptive tags — always visible, no name required */}
          <div style={{ fontSize: 13.5, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>What did you like about it? Tap anything that fits:</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            {["It was comfortable", "Cabin was so quiet", "It felt luxurious", "It felt fast",
              "It was pure fun — made me grin", "It sat up high — I could see everything",
              "It felt rugged & go-anywhere", "It looked amazing", "It turned heads",
              "The seats were perfect", "Great sound system", "It was super reliable",
              "The tech was great", "It just felt like me"
            ].map((trait) => (
              <button key={trait} onClick={() => toggleMulti("currentLoveInput", trait)} style={{
                padding: "8px 14px", borderRadius: 20, fontSize: 13, fontWeight: 500, cursor: "pointer",
                background: answers.currentLoveInput.includes(trait) ? "rgba(207,170,90,0.15)" : "rgba(255,255,255,0.04)",
                border: answers.currentLoveInput.includes(trait) ? "1px solid rgba(207,170,90,0.4)" : "1px solid rgba(255,255,255,0.06)",
                color: answers.currentLoveInput.includes(trait) ? "#cfaa5a" : "rgba(237,232,220,0.68)",
                transition: "all 0.2s ease",
              }}>{trait}</button>
            ))}
          </div>

          <textarea
            value={answers.currentLoveText || ""}
            onChange={(e) => update("currentLoveText", e.target.value)}
            placeholder="Anything else, in your own words? e.g. 'I loved feeling tucked in and quiet' or 'it was zippy and easy to park'"
            rows={2}
            style={{
              width: "100%", padding: "12px 16px", borderRadius: 12, resize: "none",
              background: "rgba(255,255,255,0.04)", border: "1.5px solid rgba(255,255,255,0.08)",
              color: "#ede8dc", fontSize: 16,
              outline: "none", lineHeight: 1.5, marginBottom: 16,
            }}
            onFocus={(e) => e.target.style.borderColor = "rgba(207,170,90,0.4)"}
            onBlur={(e) => e.target.style.borderColor = "rgba(255,255,255,0.08)"}
          />

          {/* Optional name */}
          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.62)", marginBottom: 8 }}>Happen to know what it was? Add it (totally optional):</div>
          <input
            value={answers.currentCarInput}
            onChange={(e) => update("currentCarInput", e.target.value)}
            placeholder="e.g. Jeep Wrangler, my mom's Lexus, a rental Mustang..."
            style={{
              width: "100%", padding: "14px 16px", borderRadius: 12, marginBottom: 16,
              background: "rgba(255,255,255,0.04)", border: "1.5px solid rgba(255,255,255,0.08)",
              color: "#ede8dc", fontSize: 16, outline: "none",
            }}
            onFocus={(e) => e.target.style.borderColor = "rgba(207,170,90,0.4)"}
            onBlur={(e) => e.target.style.borderColor = "rgba(255,255,255,0.08)"}
          />

          {hasCurrentInput && (
            <button onClick={() => {
              const entry = buildEntry();
              if (!entry) return;
              setAnswers(a => ({ ...a, lovedCars: [...a.lovedCars, entry],
                currentCarInput: "", currentLoveInput: [], currentLoveText: "" }));
            }} style={{
              padding: "10px 20px", borderRadius: 50, background: "rgba(207,170,90,0.15)",
              border: "1px solid rgba(207,170,90,0.3)", color: "#cfaa5a", cursor: "pointer", fontSize: 13, fontWeight: 600, marginBottom: 8,
            }}>+ Save this & tell us about another</button>
          )}

          <QuizNav step={step} onBack={goBack} canNext={true}
            nextLabel={answers.lovedCars.length === 0 && !hasCurrentInput ? "I'm not sure yet — skip" : "Continue"}
            onNext={handleCarHistoryNext} />
        </>);

      case "powertrain":
        return (<>
          <SectionTag label="Power Type" />
          <Title>Gas, hybrid, or electric?</Title>
          <Subtitle>Pick whatever sounds good — or tap more than one if you're open. Not sure? Peek at the quick pros & cons below.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "gas", label: "Gas", icon: "⛽",
                desc: "Familiar, fuel up anywhere, the widest selection of cars" },
              { value: "hybrid", label: "Hybrid", icon: "🔋",
                desc: "A gas engine plus a battery that helps save fuel. No plugging in required." },
              { value: "ev", label: "Electric", icon: "⚡",
                desc: "Instant, silent, cheapest per mile — best if you can charge at home" },
              { value: "any", label: "I'm open — surprise me", icon: "🤷",
                desc: "Show me the best car regardless of how it's powered" },
            ].map((o) => (
              <Pill key={o.value} label={o.label} icon={o.icon} desc={o.desc}
                selected={answers.powertrain.includes(o.value)} onClick={() => toggleMulti("powertrain", o.value)} />
            ))}
          </div>

          <button onClick={() => setShowPowerInfo(v => !v)} style={{
            marginTop: 14, background: "none", border: "none", color: "#cfaa5a", cursor: "pointer", fontSize: 13.5, fontWeight: 600, padding: "4px 0",
            display: "flex", alignItems: "center", gap: 6,
          }}>{showPowerInfo ? "▾" : "▸"} Curious? See the pros & cons of each</button>

          {showPowerInfo && (
            <div style={{ marginTop: 10, padding: "16px 18px", background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12,
              fontSize: 13.5, lineHeight: 1.65, color: "rgba(237,232,220,0.7)" }}>
              <div style={{ marginBottom: 12 }}>
                <strong style={{ color: "#cfaa5a" }}>⛽ Gas</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> Cheapest to buy, refuel in 5 min anywhere, most choices.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> Most expensive to run, more maintenance (oil, etc.).
              </div>
              <div style={{ marginBottom: 12 }}>
                <strong style={{ color: "#cfaa5a" }}>🔋 Hybrid</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> Way better fuel economy, no charging needed, very reliable. A great "no-homework" middle ground.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> Costs a bit more up front than gas.
              </div>
              <div>
                <strong style={{ color: "#cfaa5a" }}>⚡ Electric</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> Cheapest per mile, almost no maintenance, instant smooth power, quiet.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> Best if you can charge at home; road trips need planning.
              </div>
            </div>
          )}

          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={answers.powertrain.length > 0} />
        </>);

      case "vibe":
        return (<>
          <SectionTag label="Visual Taste" />
          <Title>What catches your eye?</Title>
          <Subtitle>When a car makes you look twice in a parking lot — what is it about the design? Tap as many as you like.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "Sculpted & flowing — organic curves, athletic stance", icon: "🌊",
                desc: "like a Mazda MX-5, Jaguar F-Type, or Porsche 911" },
              { value: "Clean & minimal — simple lines, understated elegance", icon: "◻️",
                desc: "like a Tesla Model 3, Volvo, or Audi" },
              { value: "Bold & aggressive — wide stance, sharp edges, presence", icon: "🔱",
                desc: "like a Dodge Challenger, BMW M3, or Cadillac Escalade" },
              { value: "Retro & classic — heritage cues, timeless proportions", icon: "📻",
                desc: "like a Ford Bronco, Mini Cooper, or Mustang" },
              { value: "Rugged & capable — built tough, purposeful", icon: "🪨",
                desc: "like a Jeep Wrangler, 4Runner, or Land Rover Defender" },
              { value: "Elegant & refined — luxury without being flashy", icon: "✨",
                desc: "like a Lexus ES, Genesis G80, or Mercedes E-Class" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon} desc={o.desc} selected={answers.vibe.includes(o.value)}
                onClick={() => toggleMulti("vibe", o.value)} />
            ))}
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={answers.vibe.length > 0} />
        </>);

      case "drive":
        return (<>
          <SectionTag label="The Feel" />
          <Title>You're on a winding road. What do you want?</Title>
          <Subtitle>Go with your gut — and tap more than one if you're torn between a couple.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "Connected & alive — I want to feel every ripple, tight steering, I AM the car", icon: "🏎️",
                desc: "Think Porsche Cayman, BMW M2, Mazda MX-5" },
              { value: "Spirited but composed — fun when I want, smooth when I don't", icon: "⚖️",
                desc: "Think BMW 3 Series, Audi S5, Genesis G70" },
              { value: "Smooth & serene — glide over everything, arrive calm", icon: "☁️",
                desc: "Think Lexus ES, Mercedes E-Class, Lincoln" },
              { value: "Commanding & high — sit tall, see everything, feel planted", icon: "🏔️",
                desc: "Think 4Runner, Range Rover, Rivian R1S" },
              { value: "Easy & effortless — light, simple, just gets me there", icon: "🍃",
                desc: "Think Honda Civic, Toyota Corolla, Kia Soul" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon} desc={o.desc}
                selected={answers.driveStyle.includes(o.value)} onClick={() => toggleMulti("driveStyle", o.value)} />
            ))}
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={answers.driveStyle.length > 0} />
        </>);

      case "cabin":
        return (<>
          <SectionTag label="The Feel" />
          <Title>When you're inside the car, what matters most?</Title>
          <Subtitle>Tap everything that resonates — pick as many as you like.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "Quiet cabin — I want my own bubble, sealed from the world", icon: "🫧" },
              { value: "Premium materials — real leather, real wood, things that feel good to touch", icon: "🤌" },
              { value: "Great sound system — music is a big part of the drive for me", icon: "🎵" },
              { value: "Perfect seats — I want to sit in this car for hours and feel great", icon: "💆" },
              { value: "Big windows & visibility — I want to see everything around me", icon: "🪟" },
              { value: "Simple controls — physical buttons, intuitive layout, not a tablet on wheels", icon: "🎛️" },
              { value: "Tech-forward — big screen, latest features, voice control, I love it", icon: "📱" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.cabinPriorities.includes(o.value)}
                onClick={() => toggleMulti("cabinPriorities", o.value)} />
            ))}
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={true} />
        </>);

      case "hidden":
        return (<>
          <SectionTag label="The Stuff People Miss" />
          <Title>A few things people wish they'd thought about.</Title>
          <Subtitle>These are the little things that shape how you feel about a car a couple years in. Tap any that ring true — or skip if none do.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "Reliability is critical — I don't want surprises at the mechanic", icon: "🛡️",
                desc: "Some beautiful cars have expensive known problems. We'll steer you clear." },
              { value: "I hate complicated tech — if the screen is glitchy or confusing, I'll resent the car", icon: "😤",
                desc: "This is the #1 regret factor in new car purchases right now." },
              { value: "Maintenance costs matter — I need to know what I'm signing up for", icon: "🔧",
                desc: "A $50K BMW can cost twice as much to maintain as a $50K Lexus." },
              { value: "I want a car that holds its value — resale matters to me", icon: "📈",
                desc: "Some cars lose 50% in 3 years. Others barely depreciate." },
              { value: "I want something unique — I don't want to see my car everywhere", icon: "💎",
                desc: "We'll find something with character, not just another crossover." },
              { value: "I care about fuel costs — efficiency is practical, not boring", icon: "⛽",
                desc: "Hybrids and efficient engines can save thousands per year." },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon} desc={o.desc}
                selected={answers.hiddenFactors.includes(o.value)}
                onClick={() => toggleMulti("hiddenFactors", o.value)} />
            ))}
          </div>

          <div style={{ marginTop: 24, marginBottom: 4 }}>
            <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 12 }}>And how do you like your car tech?</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {[
                { value: "Keep it simple — buttons, knobs, minimal screens", icon: "📻" },
                { value: "Modern but intuitive — nice tech that actually works well", icon: "👌" },
                { value: "Give me everything — latest tech, biggest screens, all the features", icon: "🚀" },
              ].map((o) => (
                <Pill key={o.value} label={o.value} icon={o.icon}
                  selected={answers.techComfort === o.value}
                  onClick={() => update("techComfort", o.value)} />
              ))}
            </div>
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={true} />
        </>);

      case "lifeFit":
        return (<>
          <SectionTag label="Life Fit" />
          <Title>Let's make sure it fits your actual life.</Title>
          <Subtitle>Quick practical stuff — tap whatever applies (more than one is fine).</Subtitle>

          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>How many people do you usually carry?</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
            {[
              { value: "Just me most of the time", icon: "🧍" },
              { value: "Me and one other person", icon: "👥" },
              { value: "Family of 3-4", icon: "👨‍👩‍👧" },
              { value: "5+ people regularly", icon: "👨‍👩‍👧‍👦" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.passengers.includes(o.value)} onClick={() => toggleMulti("passengers", o.value)} />
            ))}
          </div>

          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>What will you mostly use it for?</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
            {[
              { value: "Daily commute", icon: "🏢" },
              { value: "A long highway commute", icon: "🛤️" },
              { value: "Weekend adventures & road trips", icon: "🛣️" },
              { value: "Around town & errands", icon: "🏘️" },
              { value: "I work out of my vehicle", icon: "🧰" },
              { value: "Rideshare / delivery driving", icon: "🚕" },
              { value: "A bit of everything", icon: "🔄" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.primaryUse.includes(o.value)} onClick={() => toggleMulti("primaryUse", o.value)} />
            ))}
          </div>

          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>Cargo needs?</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {[
              { value: "Minimal — a trunk is fine", icon: "🎒" },
              { value: "Moderate — groceries, gear, stroller", icon: "🧳" },
              { value: "Serious — sports equipment, large items, hauling", icon: "📦" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.cargoNeeds === o.value} onClick={() => update("cargoNeeds", o.value)} />
            ))}
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={true} />
        </>);

      case "dealbreakers":
        return (<>
          <SectionTag label="Life Fit" />
          <Title>Any absolute dealbreakers?</Title>
          <Subtitle>Most people skip this — but if there's something you flat-out need (or won't accept), tap it. Otherwise just hit Continue.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "Must be a truck / pickup", icon: "🛻" },
              { value: "Must be an SUV / crossover", icon: "🚙", desc: "A crossover is a car-based SUV: higher up, easier to get into." },
              { value: "No SUVs or trucks — just a car", icon: "🚗" },
              { value: "Manual transmission", icon: "🕹️", desc: "You shift the gears yourself, with a clutch pedal." },
              { value: "All-wheel / 4-wheel drive", icon: "❄️", desc: "Power can go to all four wheels. Helpful in rain, snow, and loose ground." },
              { value: "Must be a convertible", icon: "🌤️" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon} desc={o.desc}
                selected={answers.dealbreakers.includes(o.value)}
                onClick={() => toggleMulti("dealbreakers", o.value)} />
            ))}
          </div>
          <div style={{ fontSize: 12, color: "rgba(237,232,220,0.62)", marginTop: 14, fontStyle: "italic", lineHeight: 1.5 }}>
            Heads up: manuals are rare these days, so picking "manual" narrows things a lot — we'll favor the cars that still offer one rather than hide everything else.
          </div>
          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={true} />
        </>);

      case "financial":
        return (<>
          <SectionTag label="Smart Money" />
          <Title>Let's talk about what makes sense financially.</Title>
          <Subtitle>Whether it's $300 a month or $2,000, there's a great car waiting. We'll match to what feels comfortable — not stretch you past it.</Subtitle>

          {/* How are you paying? This changes what a budget actually buys. */}
          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>How are you planning to pay?</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 24 }}>
            {[
              { value: "finance", label: "Loan — monthly payment, and you own it", icon: "🏦" },
              { value: "lease", label: "Lease — monthly payment, then you give it back", icon: "🔁" },
              { value: "cash", label: "Pay cash — the full price up front", icon: "💵" },
            ].map((o) => (
              <Pill key={o.value} label={o.label} icon={o.icon}
                selected={answers.paymentMethod === o.value} onClick={() => update("paymentMethod", o.value)} />
            ))}
          </div>

          <button onClick={() => setShowPayInfo(v => !v)} style={{
            marginTop: 2, marginBottom: 18, background: "none", border: "none", color: "#cfaa5a", cursor: "pointer", fontSize: 13.5, fontWeight: 600, padding: "4px 0",
            display: "flex", alignItems: "center", gap: 6,
          }}>{showPayInfo ? "▾" : "▸"} Not sure which is right? See the pros & cons</button>

          {showPayInfo && (
            <div style={{ marginBottom: 22, padding: "16px 18px", background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12,
              fontSize: 13.5, lineHeight: 1.65, color: "rgba(237,232,220,0.7)" }}>
              <div style={{ marginBottom: 12 }}>
                <strong style={{ color: "#cfaa5a" }}>🏦 Finance (loan)</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> You own it at the end. The part you have paid off is yours — that's equity. No mileage limits. You can sell or modify it whenever you want.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> Higher monthly payment than leasing. You absorb the drop in value. Longer loans pile on interest.
              </div>
              <div style={{ marginBottom: 12 }}>
                <strong style={{ color: "#cfaa5a" }}>🔁 Lease</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> Lower payment for the same car; always under warranty; easy to step into a newer car every few years.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> You never own it; mileage caps with overage fees; wear charges; payments never end if you keep leasing; costly to exit early.
              </div>
              <div>
                <strong style={{ color: "#cfaa5a" }}>💵 Cash</strong><br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Pros:</span> No interest and no monthly payment; you own it outright; strongest negotiating position, especially on used cars.<br/>
                <span style={{ color: "rgba(237,232,220,0.68)" }}>Cons:</span> Ties up a big chunk of cash at once — money that can't be invested or kept as a cushion.
              </div>
            </div>
          )}

          {answers.paymentMethod !== "cash" && (<>
            <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>
              What's a comfortable {answers.paymentMethod === "lease" ? "monthly lease payment" : "monthly payment"}?
            </div>
            <div style={{ fontSize: 12, color: "rgba(237,232,220,0.62)", marginBottom: 14, fontStyle: "italic" }}>
              {answers.paymentMethod === "lease"
                ? "Leasing stretches a monthly budget further, so we'll open up some pricier cars to match."
                : "Think total: payment + insurance + gas + maintenance. Not just the payment."}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 28 }}>
              {[
                { value: "Under $400/month — and that's totally fine, there are gems here", icon: "💚" },
                { value: "$400 – $700/month — the sweet spot for amazing used and solid new", icon: "💛" },
                { value: "$700 – $1,200/month — opens up a lot of great options", icon: "🔶" },
                { value: "$1,200 – $2,000/month — premium territory", icon: "⭐" },
                { value: "$2,000+/month — no limits", icon: "💎" },
              ].map((o) => (
                <Pill key={o.value} label={o.value} icon={o.icon}
                  selected={answers.monthlyBudget === o.value} onClick={() => update("monthlyBudget", o.value)} />
              ))}
            </div>
          </>)}

          {answers.paymentMethod === "cash" && (<>
            <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>What total are you comfortable spending?</div>
            <div style={{ fontSize: 12, color: "rgba(237,232,220,0.62)", marginBottom: 14, fontStyle: "italic" }}>
              The all-in price you'd pay — paying cash is especially powerful in the used market.
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 28 }}>
              {[
                { value: "Under $15k — there are real gems down here", icon: "💚" },
                { value: "$15k – $30k — huge sweet spot for used", icon: "💛" },
                { value: "$30k – $60k — lots of great options", icon: "🔶" },
                { value: "$60k – $100k — premium territory", icon: "⭐" },
                { value: "$100k+ — no limits", icon: "💎" },
              ].map((o) => (
                <Pill key={o.value} label={o.value} icon={o.icon}
                  selected={answers.cashBudget === o.value} onClick={() => update("cashBudget", o.value)} />
              ))}
            </div>
          </>)}

          <div style={{ fontSize: 13, color: "rgba(237,232,220,0.68)", marginBottom: 10, fontWeight: 600 }}>Are you open to a used car?</div>
          <div style={{ padding: "14px 16px", background: "rgba(207,170,90,0.06)",
            border: "1px solid rgba(207,170,90,0.12)", borderRadius: 12, marginBottom: 14,
            fontSize: 13, color: "rgba(237,232,220,0.68)", lineHeight: 1.55 }}>
            💡 A quick thought: a 3-year-old car with 30,000 miles has already taken its biggest drop in value — someone else paid for that. You can often get a $60K car for $35K, and it drives exactly the same. Some of the most beloved cars ever made are 5–15 years old.
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {[
              { value: "Absolutely — show me the best car for the money, new or used", icon: "✅" },
              { value: "Maybe — if it's the right car with low miles and good history", icon: "🤔" },
              { value: "I prefer new — warranty and peace of mind matter to me", icon: "🆕" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.openToUsed === o.value} onClick={() => update("openToUsed", o.value)} />
            ))}
          </div>

          {/* Warranty learn-more */}
          <button onClick={() => setShowWarranty(v => !v)} style={{
            marginTop: 14, width: "100%", padding: "13px 16px", borderRadius: 12,
            background: "rgba(120,180,220,0.06)", border: "1px solid rgba(120,180,220,0.18)",
            color: "rgba(150,200,240,0.85)", cursor: "pointer", textAlign: "left", fontSize: 13.5, fontWeight: 600,
            display: "flex", justifyContent: "space-between", alignItems: "center",
          }}>
            <span>🛡️ Worried about used cars? Here's how warranties work</span>
            <span style={{ transform: showWarranty ? "rotate(180deg)" : "none", transition: "transform 0.3s", fontSize: 12 }}>▾</span>
          </button>
          {showWarranty && (
            <div style={{ marginTop: 8, padding: "16px 18px", background: "rgba(120,180,220,0.04)",
              border: "1px solid rgba(120,180,220,0.12)", borderRadius: 12,
              fontSize: 13.5, color: "rgba(237,232,220,0.72)", lineHeight: 1.65, animation: "fadeUp 0.4s ease both" }}>
              <p style={{ marginBottom: 12 }}>
                <strong style={{ color: "rgba(150,200,240,0.85)" }}>Certified Pre-Owned (CPO):</strong> A used car the manufacturer has inspected, refurbished, and re-warrantied. It costs a bit more than a regular used car, but you get a manufacturer-backed warranty — often extending coverage to 6 years / 100K miles total. This is the easiest way to get new-car peace of mind at a used-car price.
              </p>
              <p style={{ marginBottom: 12 }}>
                <strong style={{ color: "rgba(150,200,240,0.85)" }}>Extended warranties:</strong> Even on a non-CPO used car, you can buy a separate service contract that covers major repairs. These typically run roughly $1,000–$3,000 for several years of coverage. Buy from the manufacturer or a reputable provider — and feel free to decline high-pressure dealer add-ons.
              </p>
              <p style={{ margin: 0, fontStyle: "italic", color: "rgba(237,232,220,0.68)" }}>
                Bottom line: a used car with a warranty can give you the same "I won't get a surprise bill" confidence as new — for thousands less.
              </p>
            </div>
          )}

          <QuizNav step={step} onBack={goBack} onNext={goNext} canNext={true} />
        </>);

      case "ownership":
        return (<>
          <SectionTag label="Smart Money" />
          <Title>Last one — how long do you see yourself keeping it?</Title>
          <Subtitle>This nudges the picks a bit. A keep-forever car and a trade-in-after-3 car aren't always the same car.</Subtitle>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {[
              { value: "1-2 years — I like to switch it up", icon: "🔄" },
              { value: "3-4 years — a good run then move on", icon: "📅" },
              { value: "5-7 years — I want to get my money's worth", icon: "🤝" },
              { value: "As long as it runs — I drive them into the ground", icon: "♾️" },
            ].map((o) => (
              <Pill key={o.value} label={o.value} icon={o.icon}
                selected={answers.ownershipLength === o.value} onClick={() => update("ownershipLength", o.value)} />
            ))}
          </div>
          <QuizNav step={step} onBack={goBack} canNext={true} nextLabel="Find My Cars" onNext={getRecommendations} />
        </>);

      case "loading":
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center",
            justifyContent: "center", minHeight: "70vh", textAlign: "center" }}>
            {!error && <>
              <div className="spinner" />
              <div style={{ fontSize: 22, fontFamily: "'Instrument Serif', serif", marginTop: 32,
                color: "#ede8dc", marginBottom: 10 }}>Finding your perfect cars...</div>
              <div style={{ fontSize: 14, color: "rgba(237,232,220,0.62)", maxWidth: 320, lineHeight: 1.5 }}>
                {catalogMeta
                  ? `We're comparing your answers against ${carCount.toLocaleString()} cars — nearly every one sold in the U.S. since 2010, over ${(Math.floor(catalogMeta.modelYears / 100) * 100).toLocaleString()} model years — to find the three that were made for you.`
                  : `We're comparing your answers against our${carCount ? " " + carCount : ""} hand-picked cars to find the three that were made for you.`}
              </div>
            </>}
            {error && (
              <div style={{ padding: "20px 24px", background: "rgba(220,80,80,0.08)",
                border: "1px solid rgba(220,80,80,0.25)", borderRadius: 16, maxWidth: 360 }}>
                <div style={{ fontSize: 30, marginBottom: 12 }}>🔧</div>
                <div style={{ fontSize: 15, color: "rgba(237,232,220,0.7)",
                  lineHeight: 1.5, marginBottom: 18 }}>{error}</div>
                <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                  <button onClick={() => { setError(null); setStep(OWNERSHIP_IDX); }} style={{ padding: "11px 22px",
                    borderRadius: 50, background: "transparent", border: "1px solid rgba(255,255,255,0.12)",
                    color: "rgba(237,232,220,0.72)", cursor: "pointer", fontSize: 13, fontWeight: 600,
                  }}>Go Back</button>
                  <button onClick={getRecommendations} style={{ padding: "11px 26px",
                    borderRadius: 50, background: "linear-gradient(135deg, #cfaa5a, #b8923e)", border: "none",
                    color: "#1b1915", cursor: "pointer", fontSize: 13, fontWeight: 600,
                  }}>Try Again</button>
                </div>
              </div>
            )}
          </div>
        );

      case "results":
        if (compareOpen) {
          const compareCars = sharedCars.length ? sharedCars : picked;
          return (<>
            {zeroInCar && <ZeroIn key={zeroInCar._key} car={zeroInCar} answers={{ ...answers, paymentMethod: comparePay }} onBack={() => history.back()} onNavigate={onNavigate} />}
            {!zeroInCar && (!shareReady
              ? <div style={{ fontSize: 14, color: C.dim, padding: "20px 0" }}>Loading this shortlist…</div>
              : compareCars.length >= 2
                ? <CompareView cars={compareCars} missing={shareMissing} pay={comparePay} cond={compareCond} onPay={setComparePay} onCond={setCompareCond} onBack={() => { setCompareOpen(false); if (!results) onHome && onHome(); }} onZeroIn={openZeroIn} />
                : <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.5, padding: "20px 0" }}>We couldn't reopen that shortlist.{shareMissing.length ? " Missing: " + shareMissing.join(", ") + "." : ""}</div>)}
          </>);
        }
        if (!results) return null;
        const finance = answers.paymentMethod === "finance";
        const lease = answers.paymentMethod === "lease";
        const leanOptions = [
          { kind: "sport", label: "More driver-focused", icon: "🏎️" },
          { kind: "comfort", label: "More comfort & calm", icon: "☁️" },
          { kind: "luxury", label: "More luxury", icon: "👑" },
          { kind: "practical", label: "More practical & reliable", icon: "🛡️" },
          { kind: "budgetUp", label: "Show me a higher budget", icon: "⬆️" },
        ];
        return (<>
          {zeroInCar && <ZeroIn key={zeroInCar._key} car={zeroInCar} answers={answers} onBack={() => history.back()} onNavigate={onNavigate} />}
          {!zeroInCar && (<>
          <div style={{ textAlign: "center", marginBottom: 36, paddingTop: 10 }}>
            <SectionTag label="YOUR MATCHES" />
            <Title>We found your cars.</Title>
            <p style={{ fontSize: 14, color: "rgba(237,232,220,0.62)", lineHeight: 1.6, maxWidth: 420, margin: "0 auto" }}>
              {results.philosophy}
            </p>
            {results.brandNote && (
              <p style={{ fontSize: 14, color: "rgba(237,232,220,0.78)", lineHeight: 1.55, maxWidth: 420, margin: "14px auto 0" }}>
                {results.brandNote}
              </p>
            )}
          </div>

          {results.notice && (
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: "rgba(237,232,220,0.7)",
              background: "rgba(224,105,79,0.08)", border: "1px solid rgba(224,105,79,0.3)", borderRadius: 14, padding: "14px 16px", marginBottom: 18 }}>
              {results.notice}
            </div>
          )}

          {results.cars.map((car, i) => <CarCard key={car._key} car={car} rank={i} finance={finance} lease={lease} onZeroIn={openZeroIn} picked={isPicked(car)} onPick={togglePick} />)}

          {results.more && results.more.length > 0 && (
            <div style={{ marginTop: 30 }}>
              <div style={{ fontSize: 12, letterSpacing: 2, fontWeight: 700, color: "rgba(237,232,220,0.62)", marginBottom: 12 }}>A FEW MORE THAT FIT</div>
              {results.more.map((car) => (
                <MoreMatch key={car._key} car={car} finance={finance} lease={lease} onZeroIn={openZeroIn} picked={isPicked(car)} onPick={togglePick} />
              ))}
            </div>
          )}

          {/* Explore more */}
          <div style={{ marginTop: 32, marginBottom: 8, padding: "22px 20px",
            background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 16 }}>
            <div style={{ fontSize: 16, fontFamily: "'Instrument Serif', serif", color: "#ede8dc",
              marginBottom: 4, textAlign: "center" }}>Want to explore in a direction?</div>
            <div style={{ fontSize: 13, color: "rgba(237,232,220,0.62)",
              textAlign: "center", marginBottom: 18, lineHeight: 1.5 }}>
              Tap any lean and we'll pull three more cars that nudge that way — no repeats.
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
              {leanOptions.map(opt => (
                <button key={opt.kind} disabled={loadingMore !== null}
                  onClick={() => showMore(opt.kind)} style={{
                    display: "flex", alignItems: "center", gap: 8, padding: "11px 16px", borderRadius: 50,
                    background: loadingMore === opt.kind ? "rgba(207,170,90,0.25)" : "rgba(207,170,90,0.1)",
                    border: "1px solid rgba(207,170,90,0.3)", color: "#cfaa5a",
                    cursor: loadingMore !== null ? "default" : "pointer", opacity: loadingMore !== null && loadingMore !== opt.kind ? 0.4 : 1, fontSize: 13, fontWeight: 600,
                    transition: "all 0.2s ease",
                  }}>
                  <span style={{ fontSize: 15 }}>{opt.icon}</span>
                  {loadingMore === opt.kind ? "Finding…" : opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Extra leaned batches */}
          {extraBatches.map((batch, bi) => (
            <div key={bi} style={{ marginTop: 28 }}>
              <div style={{ fontSize: 12, fontWeight: 700,
                letterSpacing: "0.15em", textTransform: "uppercase", color: "#cfaa5a",
                marginBottom: 16, textAlign: "center" }}>
                {batch.label}
              </div>
              {batch.cars.map((car) => <CarCard key={car._key} car={car} finance={finance} lease={lease} onZeroIn={openZeroIn} picked={isPicked(car)} onPick={togglePick} />)}
            </div>
          ))}

          {picked.length > 0 && (
            <div style={{ position: "sticky", bottom: 12, marginTop: 18, padding: 12, borderRadius: 14, background: "#241f18", border: `1px solid ${C.line}` }}>
              <div style={{ fontSize: 13, color: C.dim, marginBottom: 8 }}>{picked.length === 1 ? "Pick one or two more cars to compare." : picked.length + " cars selected."}</div>
              <button type="button" disabled={picked.length < 2} onClick={() => {
                const pay = answers.paymentMethod || "finance";
                const cond = picked.every((c) => c.newOrUsed === "new") ? "new" : "used";
                setComparePay(pay); setCompareCond(cond); setSharedCars([]); setCompareOpen(true);
                history.replaceState(history.state, "", shareLink(picked.map((c) => c.name), pay, cond));
              }} style={{ width: "100%", minHeight: 44, borderRadius: 12, border: "none", cursor: picked.length < 2 ? "default" : "pointer", background: picked.length < 2 ? "rgba(207,170,90,0.25)" : C.gold, color: "#1b1915", fontWeight: 700 }}>Compare side by side</button>
            </div>
          )}

          <div style={{ textAlign: "center", marginTop: 28, paddingBottom: 40 }}>
            <button onClick={() => { goTo(0); setExtraBatches([]); setLoadingMore(null);
              setAnswers(EMPTY_ANSWERS); setResults(null); setPicked([]); setCompareOpen(false); }} style={{
              padding: "14px 32px", borderRadius: 50, background: "transparent",
              border: "1.5px solid rgba(207,170,90,0.25)", color: "#cfaa5a", cursor: "pointer", fontSize: 14, fontWeight: 600 }}>Start Over</button>
          </div>
          </>)}
        </>);

      default:
        return null;
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "#1b1915", color: "#ede8dc", position: "relative", overflow: "hidden" }}>

      {/* Ambient glow */}
      <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "none", zIndex: 0 }}>
        <div style={{ position: "absolute", top: "-40%", right: "-30%", width: "80vw", height: "80vw",
          background: "radial-gradient(circle, rgba(207,170,90,0.03) 0%, transparent 65%)", borderRadius: "50%" }} />
      </div>

      <div style={{ position: "relative", zIndex: 1, maxWidth: compareOpen ? 760 : 540,
        margin: "0 auto", padding: "36px 20px", minHeight: "100vh" }}>

        {onHome && !zeroInCar && (
          <button onClick={onHome} style={{ background: "none", border: "none", color: "rgba(207,170,90,0.75)",
            cursor: "pointer", fontSize: 13.5, fontWeight: 600,
            padding: "10px 0", marginBottom: 6 }}>‹ Home</button>
        )}

        {/* Progress bar */}
        {!zeroInCar && currentStep.phase !== "intro" && currentStep.id !== "loading" && (
          <div style={{ marginBottom: 28 }}>
            {step < LOADING_IDX && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: C.faint, marginBottom: 8 }}>
                <span style={{ color: C.gold, fontWeight: 600 }}>{PHASE_LABELS[currentStep.phase]}</span>
                <span>Step {step} of {LOADING_IDX - 1}{step < LOADING_IDX - 1 ? ` · about ${Math.max(1, Math.round((LOADING_IDX - 1 - step) * 0.3))} min left` : " · last one"}</span>
              </div>
            )}
            <div role="progressbar" aria-valuemin={0} aria-valuemax={LOADING_IDX - 1} aria-valuenow={Math.min(step, LOADING_IDX - 1)}
              aria-label="Quiz progress" style={{ display: "flex", gap: 4 }}>
              {STEPS.slice(1, LOADING_IDX).map((st, i) => (
                <div key={st.id} style={{ flex: 1, height: 3, borderRadius: 2,
                  background: i < step ? "#cfaa5a" : "rgba(255,255,255,0.1)",
                  transition: "background 0.5s ease" }} />
              ))}
            </div>
          </div>
        )}

        <div key={step} style={{ animation: "contentIn 0.45s ease" }}>
          {renderStep()}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  HOME — the single front door to the whole car journey
// ─────────────────────────────────────────────────────────────

function PathwayCard({ eyebrow, title, body, onClick }) {
  const [hover, setHover] = useState(false);
  return (
    <button onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{
        display: "block", width: "100%", textAlign: "left", cursor: "pointer",
        background: hover ? "rgba(207,170,90,0.07)" : "rgba(255,255,255,0.03)",
        border: `1px solid ${hover ? "rgba(207,170,90,0.45)" : C.line}`,
        borderLeft: `3px solid ${C.gold}`, borderRadius: 16, padding: "20px 20px", marginBottom: 14,
        color: C.text, transition: "all 0.2s ease",
      }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
        <span style={{ fontSize: 12.5, letterSpacing: 1.5, fontWeight: 700, color: C.gold }}>{eyebrow}</span>
        <span style={{ color: C.gold, fontSize: 20, transform: hover ? "translateX(3px)" : "none", transition: "transform 0.2s ease" }}>→</span>
      </div>
      <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: 27, lineHeight: 1.05, marginBottom: 7 }}>{title}</div>
      <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.5 }}>{body}</div>
    </button>
  );
}

function SoonCard({ title, body }) {
  return (
    <div style={{ flex: 1, background: "rgba(255,255,255,0.02)", border: `1px dashed ${C.line}`,
      borderRadius: 14, padding: "14px 14px" }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: C.dim, marginBottom: 3 }}>{title}</div>
      <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.4 }}>{body}</div>
    </div>
  );
}

function Home({ go }) {
  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text,
      padding: "44px 20px 56px", maxWidth: 560, margin: "0 auto" }}>

      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 30 }}>
        <span style={{ fontSize: 24, color: C.gold, lineHeight: 1 }}>♞</span>
        <span style={{ fontFamily: "'Instrument Serif', serif", fontSize: 25, color: C.text, letterSpacing: 0.3 }}>Garage Knight</span>
      </div>
      <div style={{ letterSpacing: 2.2, fontSize: 12, fontWeight: 700, color: C.gold, marginBottom: 12 }}>THE ANTI-DEALERSHIP</div>
      <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: "clamp(36px, 10vw, 48px)", lineHeight: 1.05, margin: "0 0 14px", maxWidth: 440 }}>
        We'll make sure you never get ripped off.
      </h1>
      <p style={{ color: C.dim, fontSize: 16, lineHeight: 1.55, margin: "0 0 8px", maxWidth: 440 }}>
        We're in your corner when you buy, finance, or fix a car — so nobody takes advantage of you.
      </p>
      <p style={{ color: C.faint, fontSize: 13.5, lineHeight: 1.5, margin: "0 0 30px" }}>
        No dealer pays us. No ads. Just a straight answer before you sign or pay.
      </p>

      <PathwayCard eyebrow="FIND YOUR CAR · ABOUT 3 MIN" title="What should I actually buy?"
        body="A few plain questions, then honest matches — new or used — with the catches spelled out, not a sales pitch."
        onClick={() => go("matchmaker")} />

      <PathwayCard eyebrow="AT THE DEALERSHIP" title="Is this offer a rip-off?"
        body="Paste their numbers before you sign. We show the traps and what you're really paying."
        onClick={() => go("decoder")} />

      <PathwayCard eyebrow="IN THE GARAGE" title="Is this repair worth it?"
        body="Bring the quote. We'll tell you if it's fair, and how not to overpay at the shop."
        onClick={() => go("repair")} />

      <div style={{ marginTop: 28, marginBottom: 12, fontSize: 12, letterSpacing: 2, fontWeight: 700, color: C.faint }}>COMING SOON</div>
      <div style={{ display: "flex", gap: 12 }}>
        <SoonCard title="Your Garage" body="Track service & remember what's due." />
        <SoonCard title="Sell or Keep?" body="Is it time to move on from your car?" />
      </div>

      <div style={{ marginTop: 34, fontSize: 12, color: C.faint, textAlign: "center", lineHeight: 1.5 }}>
        Every number tells you where it came from.
      </div>
    </div>
  );
}

export default function App() {
  // The current screen lives in browser history, so Back/forward and reloads behave.
  const [share] = useState(() => readShare());
  const [nav, setNav] = useState(() => share ? { view: "matchmaker" } : (history.state || { view: "home" }));
  useEffect(() => {
    const onPop = (e) => setNav(e.state || { view: "home" });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const go = (view, deal) => { const st = { view, deal }; history.pushState(st, ""); setNav(st); window.scrollTo(0, 0); };
  const home = () => go("home");
  if (nav.view === "matchmaker") return <CarMatchmaker onHome={home} onNavigate={go} share={share} />;
  if (nav.view === "decoder") return <Suspense fallback={<Loading />}><DealDecoder key={nav.deal ? nav.deal.dealType + nav.deal.price : "example"} onHome={home} prefill={nav.deal} /></Suspense>;
  if (nav.view === "repair") return <Suspense fallback={<Loading />}><RepairCheck onHome={home} /></Suspense>;
  return <Home go={go} />;
}
