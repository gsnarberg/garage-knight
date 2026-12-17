// Builds public/cars.json — Garage Knight's wider catalog — from the U.S. government's
// fueleconomy.gov vehicle dataset (DOE/EPA, public domain). No dependencies.
//
//   node scripts/build-catalog.mjs
//
// Downloads the raw data once into data-raw/ (not shipped), then writes one compact
// entry per distinct car version (make + model + powertrain + performance line + body)
// sold in the U.S. since 2010. Facts (body class, drive, transmission, powertrain, MPG,
// years) come straight from EPA data. Prices and ratings are transparent ESTIMATES from
// the brand/segment rules below; the app shows live listing prices when it can.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAW = path.join(ROOT, "data-raw");
const CSV = path.join(RAW, "vehicles.csv");
const SRC = "https://www.fueleconomy.gov/feg/epadata/vehicles.csv.zip";
const NOW = new Date().getFullYear(); // model-year "age" is measured from here
const FIRST_YEAR = 2010, MIN_LAST_YEAR = 2013, MAX_SPAN = 12;

// ── 1. Raw data (cached) ──────────────────────────────────────────────
async function ensureCsv() {
  if (fs.existsSync(CSV)) return;
  fs.mkdirSync(RAW, { recursive: true });
  const zipPath = path.join(RAW, "vehicles.csv.zip");
  if (!fs.existsSync(zipPath)) {
    console.log("Downloading " + SRC);
    const res = await fetch(SRC);
    if (!res.ok) throw new Error("Download failed: HTTP " + res.status);
    fs.writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
  }
  const buf = fs.readFileSync(zipPath);
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error(zipPath + " is not a zip (the site may be down — try again later)");
  let p = buf.readUInt32LE(eocd + 16); // first central-directory entry
  const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), local = buf.readUInt32LE(p + 42);
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + size);
  fs.writeFileSync(CSV, method === 8 ? zlib.inflateRawSync(data) : data);
}

function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// ── 2. Rules ──────────────────────────────────────────────────────────
const MAKE_FIX = { Mini: "MINI", "McLaren Automotive": "McLaren", SRT: "Dodge" };
const SKIP_MAKES = new Set(["RUF Automobile", "Roush Performance", "Mobility Ventures LLC", "Kandi", "Bugatti",
  "Bugatti Rimac", "Koenigsegg", "Pagani", "Lordstown", "CODA Automotive", "BYD"]); // aftermarket, fleet-only, defunct or hypercar one-offs
const JUNK = /chassis|police|taxi|fleet|limo|hearse|ambulance|cutaway|incomplete|clubvan|cargo|\bvan\b|payload/i;
// Base new price by EPA size class (base trim, today's dollars), then brand/line/powertrain multipliers.
const CLASS_PRICE = [[/Two Seaters/, 35], [/Minicompact/, 26], [/Subcompact/, 22], [/Compact/, 25], [/Midsize Cars/, 29],
  [/Large Cars/, 38], [/Small Station/, 25], [/Midsize.? ?Station/, 35], [/Small Sport Utility/, 30],
  [/Standard Sport Utility/, 44], [/Sport Utility Vehicle -/, 36], [/Small Pickup/, 32], [/Standard Pickup/, 46], [/Minivan/, 38]];
const BRAND = { Mitsubishi: 0.85, Kia: 0.92, Hyundai: 0.92, Fiat: 0.85, smart: 0.8, Scion: 0.85, Suzuki: 0.85, Nissan: 0.97,
  Chevrolet: 0.98, GMC: 1.15, Buick: 1.08, MINI: 1.15, Vinfast: 1.1, Jeep: 1.05, Ram: 1.05, BYD: 1,
  Acura: 1.4, Infiniti: 1.45, Lincoln: 1.6, Volvo: 1.5, Genesis: 1.5, Lexus: 1.55, Cadillac: 1.65, Audi: 1.6, BMW: 1.7,
  "Mercedes-Benz": 1.75, "Alfa Romeo": 1.55, Jaguar: 1.8, Polestar: 1.6, Tesla: 1.35, Lucid: 2.6, Rivian: 2.1,
  Fisker: 1.3, Karma: 3, "Land Rover": 2, Porsche: 2.6, Maserati: 2.6, Lotus: 3, "INEOS Automotive": 2.3,
  "Aston Martin": 5.5, Bentley: 6.5, Ferrari: 7.5, Lamborghini: 8, McLaren: 6.5, "Rolls-Royce": 11 };
const LUX = new Set(["Acura", "Infiniti", "Lincoln", "Volvo", "Genesis", "Lexus", "Cadillac", "Audi", "BMW", "Mercedes-Benz",
  "Alfa Romeo", "Jaguar", "Polestar", "Tesla", "Lucid", "Rivian", "Karma", "Land Rover", "Porsche", "Maserati", "Lotus",
  "INEOS Automotive", "Aston Martin", "Bentley", "Ferrari", "Lamborghini", "McLaren", "Rolls-Royce"]);
const EXOTIC = new Set(["Aston Martin", "Bentley", "Ferrari", "Lamborghini", "McLaren", "Rolls-Royce", "Lotus", "Karma"]);
// Performance lines, as named in EPA model strings → price multiplier.
const PERF = [["AMG", /\bAMG\b/, 1.5], ["M", /^M\d|\bM\d{1,3}[id]?\b/, 1.5], ["RS", /\bRS ?\d|\bRS\b/, 1.7], ["S", /^S\d\b/, 1.3],
  ["Type R", /Type R/, 1.6], ["Si", /\bSi\b/, 1.15], ["SRT", /\bSRT|Hellcat|Trackhawk|Demon/, 1.6], ["Raptor", /Raptor/, 1.7],
  ["TRD Pro", /TRD Pro/, 1.4], ["Nismo", /NISMO|Nismo/, 1.4], ["N", /\bN\b/, 1.3], ["STI", /\bSTI\b/, 1.4],
  ["Shelby", /Shelby|GT350|GT500/, 1.8], ["ZL1", /ZL1/, 1.6], ["SS", /\bSS\b/, 1.3], ["Z06", /Z06|ZR1|ZR2/, 1.7],
  ["V", /-V\b|V-Series|Blackwing/, 1.5], ["JCW", /JCW|John Cooper Works/, 1.3], ["GTI", /\bGTI\b/, 1.25], ["Golf R", /Golf R\b/, 1.5],
  ["GR", /^GR |\bGR\b/, 1.4], ["TRX", /\bTRX\b/, 2], ["Black Badge", /Black Badge/, 1.15], ["Turbo", /\bTurbo S?\b/, 1.6],
  ["GTS", /\bGTS\b/, 1.3], ["GT3", /GT3|GT2|GT4/, 1.8], ["Dark Horse", /Dark Horse|Mach 1|Bullitt/, 1.5]];
const POWER_MULT = { gas: 1, hybrid: 1.08, phev: 1.2, ev: 1.25 };
const HIGH_REL = new Set(["Toyota", "Lexus", "Honda", "Acura", "Mazda"]);
const LOW_REL = new Set(["Land Rover", "Jaguar", "Alfa Romeo", "Maserati", "Fiat", "Fisker", "Karma", "Vinfast"]);
const LOW_DEP = new Set(["Toyota", "Lexus", "Honda", "Subaru", "Porsche"]);
const THREE_ROW = /Highlander|Pilot|Telluride|Palisade|Atlas|Ascent|Pathfinder|Tahoe|Suburban|Yukon|Expedition|Navigator|Escalade|Sequoia|Traverse|Explorer|Durango|CX-9|CX-90|XC90|QX60|QX80|Armada|\bGX|\bLX|Land Cruiser|X7|GLS|Q7|MDX|Enclave|Acadia|Sorento|Grand Highlander|Wagoneer|Aviator|R1S|Model X|EV9|Santa Fe XL|Flex|\bTX\b|Kodiaq|Grand Cherokee L|Outlander|Range Rover$/;
const RUGGED = /Wrangler|Bronco(?! Sport)|4Runner|Gladiator|Defender|G-Class|Grenadier|Land Cruiser|Tacoma|Frontier|Xterra|Raptor|TRD Pro|Sequoia|FJ Cruiser|Colorado|Ranger|Tundra|Titan|Silverado|Sierra|F150|F-150|Ram|Ridgeline|Canyon|Hummer|Cybertruck|R1T/;
// Well-known sports models that EPA files under ordinary size classes.
const SPORTY = /4C|GT-R|Viper|Corvette|Supra|370Z|350Z|^Z$|86|BRZ|MX-5|Miata|Camaro|Challenger|WRX|Veloster N|911|Cayman|Boxster|F-Type|Evora|Elise|Exige|^M[234]|^RS|AMG GT|NSX|i8|R8|Huracan|Aventador/;
const HYPER = /\b(P1|918|LaFerrari|Senna|Speedtail|Elva|Sian|Countach|Monza SP\d|Daytona SP3|Valhalla|W1)\b/; // limited-run hypercars: no honest price estimate, skipped
const HALO = /GT-R|Viper|NSX|i8|R8|AMG GT|Z06|ZR1/; // flagship sports cars price far above their size class
const RETRO = /Mustang|Camaro|Challenger|Beetle|\b500\b|Cooper|Bronco|Wrangler|Defender|FJ Cruiser|Hornet|Hummer/;

// Short codes for public/cars.json (the app's CODES table decodes them).
const CODE = { sedan: "se", suv: "su", hatchback: "h", coupe: "co", convertible: "cv", wagon: "w", truck: "t", minivan: "m",
  connected: "x", balanced: "b", smooth: "s", commanding: "c" };
const age = (y) => Math.max(0, NOW - y);
const r500 = (n) => Math.max(3000, Math.round(n / 500) * 500);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const cleanName = (m) => m.replace(/\(.*?\)/g, " ")
  .replace(/\b\d{3}\/\d{2}Z?R\d{2}\b|\bManual\b/gi, " ")
  .replace(/\b(2WD|4WD|AWD|FWD|RWD|4x4|xDrive|sDrive|4matic|quattro|q4|SH-AWD|e-AWD|eAWD|FFV|CNG|Pickup|Dual Motor|Single Motor|Tri Motor|Quad Motor|Long Range|Standard Range|Extended Range|GVWR.*|\d\d? ?in(ch)?( Wheels?)?)\b/gi, " ")
  .replace(/\s+/g, " ").replace(/^[\s/-]+|[\s/-]+$/g, "");

function powerOf(r) {
  if (r.atvType === "EV" || r.fuelType1 === "Electricity") return "ev";
  if (r.atvType === "Plug-in Hybrid") return "phev";
  if (r.atvType === "Hybrid") return "hybrid";
  if (/FCV/.test(r.atvType) || /Hydrogen/.test(r.fuelType)) return "h2";
  return "gas";
}
const perfOf = (m) => (PERF.find(([, re]) => re.test(m)) || [""])[0];
function bodyTok(m, vc) {
  if (/Convertible|Cabrio|Roadster|Spyder|Spider|Volante|Targa|Drophead|Aperta/i.test(m)) return "conv";
  if (/Coupe|2 ?Door|2dr/i.test(m) && !/4dr Coupe|Gran Coupe|4 Door Coupe/i.test(m) && !HATCH_NAMES.test(m)) return "coupe"; // a 2-door hatch is still a hatch
  if (/Wagon|Sportwagen|Estate|Avant|Allroad/i.test(m) && /Station/.test(vc)) return "wagon";
  return "";
}
// EPA size classes measure interior volume, not body shape, so well-known shapes are named here.
const SUV_NAMES = /Crown Signia|\bADX\b|Envista|Trax|Encore|Kona|Niro|Juke|Kicks|HR-V|CX-30|CX-3\b|Venue|Seltos|Bolt EUV|Countryman|Crosstrek|Renegade|Compass|EcoSport|Bronco Sport|C-HR|Corolla Cross|Ioniq 5|Model Y|Mach-E|ID\.4|Q4|EQB|GLA|GLB|\bX1\b|\bX2\b|\bUX|XC40|Taos|Murano|Cullinan|Paceman/;
const CONV_NAMES = /MX-5|Miata|124 Spider|Boxster|SLK|SLC|\bZ4\b|Solstice|S2000|Elise|Lexus SC/;
const HATCH_NAMES = /\b500(e|L|X)?\b|\bFit\b|Spark|\bBolt\b|Leaf|\bi3\b|Golf|GTI|Cooper|Hardtop|Yaris|Versa Note|\bSoul\b|Mirage|Fiesta|Focus|Prius(?! v)|fortwo|\biQ\b|Accent|\bRio\b|Sonic|Veloster|Mazda2|Elantra GT|C-Max|Insight|CR-Z|Beetle|\bxB\b|\bxD\b|Matrix|Vibe|Cube|Ioniq(?! [569])|Clubman|Bolt EV|Kizashi|SX4|Caliber|\bi-MiEV|Fusion Energi? Hatch/;
const COUPE_NAMES = /Mustang|Camaro|Challenger|\b86\b|BRZ|FR-S|Supra|370Z|350Z|^Z$|\bRC\b|\bLC\b|\btC\b|Genesis Coupe|\bM2\b|\bM4\b|\b2 Series|\b4 Series(?! Gran)|\bTT\b|911|Cayman|718|F-Type|Continental GT|\bDB\d|Vantage|California|Portofino|Roma|GT-R|Corvette|NSX|\bi8\b|\bR8\b|Huracan|Gallardo|AMG GT|Evora|Exige|Q60|\bXK|Eclipse|Viper|Gran ?Turismo|GranTurismo|Granturismo/;
function classBody(vc) {
  if (/Pickup/.test(vc)) return "truck";
  if (/Minivan/.test(vc)) return "minivan";
  if (/Sport Utility/.test(vc)) return "suv";
  if (/Station/.test(vc)) return "wagonish";
  if (/Two Seaters|Minicompact/.test(vc)) return "coupe";
  return "sedan";
}
const majority = (arr) => Object.entries(arr.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1])[0][0];

// ── 3. Build ──────────────────────────────────────────────────────────
await ensureCsv();
const featured = [...fs.readFileSync(path.join(ROOT, "featured-cars.js"), "utf8").matchAll(/\{ name: "([^"]+)", years:/g)].map((m) => {
  const n = m[1].split("(")[0].trim();
  if (n.startsWith("Range Rover")) return ["landrover", norm(n)];
  const [mk, ...rest] = n.replace("Land Rover ", "Land-Rover ").split(" ");
  return [norm(mk), norm(rest.join(" "))];
});
const isFeatured = (make, model) => featured.some(([fm, fmod]) => fm === norm(make) && fmod && model && (fmod.startsWith(model) || model.startsWith(fmod)));

const groups = new Map();
for (const r of parseCsv(fs.readFileSync(CSV, "utf8"))) {
  const year = +r.year;
  const make = MAKE_FIX[r.make] || r.make;
  if (year < FIRST_YEAR || SKIP_MAKES.has(make) || JUNK.test(r.model) || HYPER.test(r.model) || /^(Vans|Special Purpose)/.test(r.VClass)) continue;
  const power = powerOf(r);
  if (power === "h2") continue; // hydrogen cars can only be fueled in a few places
  const key = [make, norm(cleanName(r.baseModel)), power, perfOf(r.model), bodyTok(r.model, r.VClass)].join("|");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push({ ...r, make, year, power });
}
const famPowers = new Map();
for (const [key, rows] of groups) { const f = key.split("|").slice(0, 2).join("|"); famPowers.set(f, new Set([...(famPowers.get(f) || []), rows[0].power])); }
for (const [f, set] of famPowers) famPowers.set(f, set.size === 1 ? [...set][0] : set.has("gas") ? "gas" : [...set][0]); // base powertrain

const makes = [], cars = [];
let modelYears = 0;
for (const [key, rows] of groups) {
  const [make, famNorm, power, perf, btok] = key.split("|");
  const years = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b);
  const y1 = years[years.length - 1];
  if (y1 < MIN_LAST_YEAR) continue; // long-discontinued
  const yCut = Math.max(years[0], y1 - MAX_SPAN + 1);
  // Sold years as ranges, so gaps show (e.g. "2015-2019,2024-2026"); empty when continuous.
  const spans = years.filter((y) => y >= yCut).reduce((s, y) => (s.length && s.at(-1)[1] === y - 1 ? (s.at(-1)[1] = y) : s.push([y, y]), s), []);
  const gaps = spans.length > 1 ? spans.map(([a, z]) => (a === z ? a : a + "-" + z)).join(",") : "";
  const y0 = spans[0][0]; // first year actually sold within the window
  const base = majority(rows.map((r) => cleanName(r.baseModel)));
  const famBase = famPowers.get(make + "|" + famNorm);
  const fam = power === famBase && !perf && !btok; // the plain version of this model
  if ((fam || power === "hybrid") && !perf && !btok && isFeatured(make, norm(base))) continue; // hand-written version exists
  // Display name: the family name plus what makes this version different.
  let model = base;
  if (perf) model = rows.map((r) => cleanName(r.model)).sort((a, b) => a.length - b.length)[0] || base + " " + perf;
  else {
    if (btok && !/Convertible|Cabrio|Spider|Spyder|Roadster|Coupe|Wagon/i.test(model)) model += { conv: " Convertible", coupe: " Coupe", wagon: " Wagon" }[btok];
    if (power !== famBase && !/EV|Electric|e-tron|Hybrid|Plug|Prime|Energi|Volt/i.test(model))
      model += { hybrid: " Hybrid", phev: " Plug-in Hybrid", ev: " Electric" }[power];
  }
  if (cars.some((c) => c[0] === make && c[1] === model)) model += perf && !model.includes(perf) ? " " + perf : "";
  if (cars.some((c) => c[0] === make && c[1] === model)) continue;

  const vcs = rows.map((r) => r.VClass);
  const nameAll = rows.map((r) => r.model).join(" ");
  let body = majority(vcs.map(classBody));
  const shape = base + " " + nameAll;
  if (SUV_NAMES.test(shape) && body !== "truck") body = "suv";
  else if (body !== "suv" && body !== "truck" && body !== "minivan" && !btok) {
    if (CONV_NAMES.test(shape)) body = "convertible";
    else if (HATCH_NAMES.test(base)) body = "hatchback";
    else if (COUPE_NAMES.test(base)) body = "coupe";
    else if (body === "coupe" && /Minicompact/.test(majority(vcs))) body = "hatchback"; // small, not a known coupe
  }
  if (btok === "conv") body = "convertible"; else if (btok === "coupe" && body !== "suv") body = "coupe";
  else if (btok === "wagon") body = "wagon";
  else if (body === "wagonish") body = /Wagon|Outback|Allroad|Sportwagen|Avant|Estate/.test(nameAll) ? "wagon" : "hatchback";
  else if (body === "sedan" && /Hatch|Sportback|5-?door|5 Door/i.test(nameAll)) body = "hatchback";
  const vc = majority(vcs);
  const seats = /Two Seaters/.test(vc) ? 2 : body === "minivan" ? 7 : (body === "suv" && THREE_ROW.test(base + " " + nameAll)) ? 7
    : body === "coupe" || body === "convertible" || /Minicompact/.test(vc) ? 4 : 5;
  const awd = rows.some((r) => /4-Wheel|All-Wheel/.test(r.drive));
  const manual = rows.some((r) => /^Manual/.test(r.trany));
  const lux = LUX.has(make);
  const mpg = Math.max(...rows.map((r) => +r.comb08 || 0));
  const range = power === "ev" ? Math.max(...rows.map((r) => +r.range || 0)) : 0;

  // Estimated price: base by class × brand × line × powertrain; used value by age.
  const classPrice = (CLASS_PRICE.find(([re]) => re.test(vc)) || [0, 30])[1];
  const sportsModel = !perf && SPORTY.test(base);
  const perfMult = (PERF.find(([n]) => n === perf) || [0, 0, sportsModel ? 1.5 : 1])[2] * (HALO.test(base + " " + model) && (BRAND[make] || 1) < 2 ? 2.5 : 1);
  const newPrice = classPrice * 1000 * (BRAND[make] || 1) * perfMult * POWER_MULT[power];
  const dep = power === "ev" ? "high" : LOW_DEP.has(make) || body === "truck" || RUGGED.test(base) ? "low"
    : lux && !/Porsche/.test(make) ? "high" : "mid";
  const exotic = EXOTIC.has(make) || sportsModel || !!perf; // enthusiast cars hold value better
  const keep = exotic ? 0.93 : { low: 0.9, mid: 0.87, high: 0.82 }[dep];
  const value = (y) => newPrice * Math.max(0.15, Math.pow(keep, age(y)) * (age(y) && !exotic ? 0.9 : 1));
  const current = y1 >= NOW;
  const priceLow = r500(value(y0));
  const priceHigh = r500(current ? newPrice * (perf ? 1.2 : 1.3) : value(y1) * 1.3);
  const avail = y0 >= NOW ? "new" : current ? "both" : "used";

  // Character tags: conservative, rule-based, and left blank when the data can't support one.
  const sporty = !!perf || sportsModel || /Two Seaters/.test(vc) || ((body === "convertible" || body === "coupe") && !lux);
  const drive = sporty ? "connected" : body === "truck" || (body === "suv" && (seats >= 7 || RUGGED.test(base))) ? "commanding"
    : (lux && body !== "hatchback") || body === "minivan" || /Large Cars/.test(vc) ? "smooth" : "balanced";
  const aes = [];
  if (RUGGED.test(base) || body === "truck") aes.push("rugged");
  if (perf || sportsModel) aes.push("aggressive");
  if (body === "coupe" || body === "convertible" || /Two Seaters/.test(vc)) aes.push("sculpted");
  if (RETRO.test(base)) aes.push("retro");
  if (lux && !perf && body !== "truck") aes.push("elegant");
  if (power === "ev" && !perf && !aes.length) aes.push("minimal");
  const cabin = [];
  if (lux) cabin.push("premium", "quiet"); else if (power === "ev") cabin.push("quiet");
  if (power === "ev") cabin.push("tech");
  if (body === "suv" || body === "truck" || body === "minivan") cabin.push("visibility");
  const rel = HIGH_REL.has(make) ? "h" : LOW_REL.has(make) || EXOTIC.has(make) ? "l" : "m";
  const tech = power === "ev" || lux ? "h" : newPrice < 24000 ? "l" : "m";
  const eff = power !== "gas" || mpg >= 32 ? "h" : mpg >= 23 ? "m" : "l";
  const uniq = EXOTIC.has(make) || perf || sportsModel || body === "convertible" || /Two Seaters/.test(vc) ? "h" : lux ? "m" : "l";
  const powers = power === "ev" ? "e" : power === "gas" ? "g" : "h";

  if (!makes.includes(make)) makes.push(make);
  modelYears += years.filter((y) => y >= y0).length;
  // [make, model, family (photo/price lookups), base version?, y0, y1, body, seats, power, flags,
  //  mpg, EV range, price low/100, price high/100, drive, aesthetic, cabin, rel+tech+dep+eff+uniq, avail, year gaps]
  cars.push([make, model, base, fam ? 1 : 0, y0, y1, CODE[body], seats, powers,
    (awd ? 1 : 0) | (manual ? 2 : 0) | (lux ? 4 : 0), mpg, range, priceLow / 100, priceHigh / 100, CODE[drive],
    aes.map((a) => a.slice(0, 2)).join(","), cabin.map((c) => c.slice(0, 2)).join(","), rel + tech + dep[0] + eff + uniq, avail[0], gaps]);
}
cars.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
const out = { v: 1, source: "fueleconomy.gov (U.S. DOE/EPA)", built: new Date().toISOString().slice(0, 10), modelYears,
  makes, cars: cars.map((c) => [makes.indexOf(c[0]), ...c.slice(1)]) };
fs.mkdirSync(path.join(ROOT, "public"), { recursive: true });
const json = JSON.stringify(out);
fs.writeFileSync(path.join(ROOT, "public", "cars.json"), json);
console.log("Wrote public/cars.json: " + cars.length + " versions, " + makes.length + " makes, " + modelYears + " model-years, "
  + (json.length / 1024).toFixed(0) + " KB (" + (zlib.gzipSync(json).length / 1024).toFixed(0) + " KB gzipped)");
