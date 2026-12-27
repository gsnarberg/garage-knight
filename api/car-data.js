// api/car-data.js — Garage Knight's price service.
//
// This is the ONLY file that talks to Auto.dev. The app calls /api/car-data and
// gets back typical asking prices, a photo, or a short list of for-sale cars.
// The API key stays in AUTODEV_API_KEY and is never sent to the browser.
//
// Price lookups still use the same three listing requests as before. Mileage is
// read from those same rows. "Help me find one" is a separate request, made only
// when the shopper asks for it.

const HARD_MIN = 2000;
const HARD_MAX = 400000;
const MIN_SAMPLE = 4;       // a mileage group needs this many listings before we average it
const MILE_CAP = 250000;
const FIND_LIMIT = 12;

function cleanImageUrl(raw) {
  const found = [];
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string") found.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object") walk(v.url || v.src || v.href || v.uri || v.link);
  };
  walk(raw);
  for (const value of found) {
    let url = value.trim();
    if (url.startsWith("//")) url = "https:" + url;
    else if (/^http:\/\//i.test(url)) url = "https://" + url.slice(7);
    if (!/^https:\/\//i.test(url)) continue;
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" || !u.hostname || u.username || u.password) continue;
      if (u.pathname === "/" || u.pathname === "") continue;
      return u.toString();
    } catch { /* skip malformed */ }
  }
  return null;
}

function cleanPageUrl(raw) {
  if (typeof raw !== "string") return null;
  const url = raw.trim();
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function field(row, flat, nest) {
  if (row && row[flat] != null) return row[flat];
  return nest ? nest : undefined;
}

function rowImage(row) {
  return cleanImageUrl(row?.["retailListing.primaryImage"]) || cleanImageUrl(row?.retailListing?.primaryImage);
}

function num(row, flat, nested) {
  const v = field(row, flat, nested);
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function text(row, flat, nested) {
  const v = field(row, flat, nested);
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null;
}

function readRow(row) {
  const price = num(row, "retailListing.price", row?.retailListing?.price);
  const miles = num(row, "retailListing.miles", row?.retailListing?.miles);
  const year = num(row, "vehicle.year", row?.vehicle?.year);
  const used = field(row, "retailListing.used", row?.retailListing?.used);
  const vin = text(row, "vehicle.vin", row?.vehicle?.vin) || text(row, "vin", row?.vin);
  return {
    price,
    miles,
    year,
    used: typeof used === "boolean" ? used : null,
    vin,
    image: rowImage(row),
    dealer: text(row, "retailListing.dealer", row?.retailListing?.dealer),
    city: text(row, "retailListing.city", row?.retailListing?.city),
    state: text(row, "retailListing.state", row?.retailListing?.state),
    vdp: cleanPageUrl(field(row, "retailListing.vdp", row?.retailListing?.vdp)),
  };
}

async function fetchListings(key, params) {
  const upstream = await fetch(`https://api.auto.dev/listings?${params.toString()}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!upstream.ok) throw new Error("upstream " + upstream.status);
  const json = await upstream.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  return rows.map(readRow);
}

function priceParams(make, model, year, lo, hi, sort, condition) {
  const p = new URLSearchParams();
  p.set("vehicle.make", make);
  p.set("vehicle.model", model);
  if (year) p.set("vehicle.year", year);
  p.set("retailListing.price", `${Math.round(lo)}-${Math.round(hi)}`);
  if (condition === "used") p.set("retailListing.used", "true");
  if (condition === "new") p.set("retailListing.used", "false");
  p.set("select", "vehicle.vin,vehicle.year,retailListing.price,retailListing.miles,retailListing.used,retailListing.primaryImage");
  if (sort) p.set("sort", sort);
  p.set("limit", "20");
  return p;
}

// auto.dev matches the whole model name. "Ioniq 5" and "Ioniq5" are both tried,
// and a year range is dropped only if the tighter search finds nothing.
function modelAliases(model) {
  const aliases = [model];
  const compact = model.replace(/\s+/g, "");
  if (!aliases.includes(compact)) aliases.push(compact);
  const spaced = model.replace(/([A-Za-z])(\d)/g, "$1 $2").replace(/\s+/g, " ").trim();
  if (!aliases.includes(spaced)) aliases.push(spaced);
  return aliases;
}

async function fetchFirstHit(key, make, model, year, build) {
  const years = year ? [year, ""] : [""];
  for (const y of years) {
    for (const m of modelAliases(model)) {
      const rows = await fetchListings(key, build(m, y));
      if (rows.length) return { rows, model: m, year: y };
    }
  }
  return { rows: [], model, year: year || "" };
}

const median = (arr) => arr[Math.floor(arr.length / 2)];
const average = (nums) => Math.round(nums.reduce((s, n) => s + n, 0) / nums.length);

function dedupe(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = row.vin || [row.price, row.miles, row.year, row.dealer].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function inBand(rows, lo, hi, condition) {
  return rows.filter((r) => {
    if (typeof r.price !== "number" || r.price < lo || r.price > hi) return false;
    if (condition === "used" && r.used === false) return false;
    if (condition === "new" && r.used === true) return false;
    return true;
  });
}

// Two used-car groups, split at the median mileage of the listings we actually saw,
// rounded to the nearest 5,000 miles. A group is reported only when it has enough
// real asking prices. We never fill a gap with a guess.
function mileageSplit(rows) {
  const withMiles = rows.filter((r) => typeof r.miles === "number" && r.miles >= 0 && r.miles <= MILE_CAP);
  if (withMiles.length < MIN_SAMPLE) {
    return { mileageCutoff: null, lowerMileage: null, higherMileage: null,
      mileageNote: "Too few of these listings include mileage, so we can't split lower-mileage and higher-mileage prices." };
  }
  const miles = withMiles.map((r) => r.miles).sort((a, b) => a - b);
  const cutoff = Math.max(5000, Math.round(median(miles) / 5000) * 5000);
  const lower = withMiles.filter((r) => r.miles < cutoff);
  const higher = withMiles.filter((r) => r.miles >= cutoff);
  const group = (list) => {
    if (list.length < MIN_SAMPLE) return null;
    const years = list.map((r) => r.year).filter((y) => typeof y === "number" && y >= 1990 && y <= 2035);
    const out = { average: average(list.map((r) => r.price)), count: list.length };
    // Year is included only when the listings actually carry it, so the card
    // never guesses that a mileage group is older or newer.
    if (years.length >= MIN_SAMPLE) out.yearAvg = Math.round((years.reduce((s, y) => s + y, 0) / years.length) * 10) / 10;
    return out;
  };
  const lowerMileage = group(lower);
  const higherMileage = group(higher);
  let mileageNote = null;
  if (!lowerMileage && !higherMileage) {
    mileageNote = "Neither mileage group had enough listings for an average.";
  } else if (!lowerMileage) {
    mileageNote = `Only ${lower.length} listing${lower.length === 1 ? "" : "s"} under ${cutoff.toLocaleString("en-US")} miles, so there isn't a lower-mileage average.`;
  } else if (!higherMileage) {
    mileageNote = `Only ${higher.length} listing${higher.length === 1 ? "" : "s"} at or above ${cutoff.toLocaleString("en-US")} miles, so there isn't a higher-mileage average.`;
  }
  return { mileageCutoff: cutoff, lowerMileage, higherMileage, mileageNote };
}

function pickImages(listings, mid, limit = 3) {
  if (!listings.length || typeof mid !== "number") return [];
  const ranked = listings
    .filter((l) => l.image)
    .sort((a, b) => Math.abs(a.price - mid) - Math.abs(b.price - mid) || a.price - b.price);
  const urls = [];
  for (const row of ranked) {
    if (!urls.includes(row.image)) urls.push(row.image);
    if (urls.length === limit) break;
  }
  return urls;
}

function imageFields(urls) {
  if (!urls.length) return {};
  const out = { imageUrl: urls[0] };
  if (urls.length > 1) out.imageUrls = urls.slice(1);
  return out;
}

function mergeImages(primary, fallback, mid) {
  const urls = pickImages(primary, mid);
  if (urls.length < 3) {
    for (const url of pickImages(fallback, mid)) {
      if (!urls.includes(url)) urls.push(url);
      if (urls.length === 3) break;
    }
  }
  return imageFields(urls);
}

function milesFilter(choice, cutoff) {
  if (!cutoff || !choice || choice === "any") return null;
  if (choice === "low") return `0-${cutoff - 1}`;
  if (choice === "high") return `${cutoff}-${MILE_CAP}`;
  if (choice === "balanced") {
    const lo = Math.max(0, Math.round(cutoff * 0.75));
    const hi = Math.min(MILE_CAP, Math.round(cutoff * 1.25));
    return `${lo}-${hi}`;
  }
  return null;
}

async function findListings(req, res, key, make, model, year) {
  const condition = req.query.condition === "new" ? "new" : "used";
  const choice = String(req.query.miles || "");
  let cutoff = Number(req.query.cutoff);
  if (!Number.isFinite(cutoff) || cutoff < 5000 || cutoff > MILE_CAP) cutoff = null;

  const p = new URLSearchParams();
  p.set("vehicle.make", make);
  p.set("vehicle.model", model);
  if (year) p.set("vehicle.year", year);
  p.set("retailListing.used", condition === "used" ? "true" : "false");
  p.set("retailListing.price", `${HARD_MIN}-${HARD_MAX}`);
  const band = condition === "used" ? milesFilter(choice, cutoff) : null;
  if (band) p.set("retailListing.miles", band);
  const zip = String(req.query.zip || "").trim();
  const distance = Number(req.query.distance);
  if (/^\d{5}$/.test(zip) && [25, 50, 100, 250].includes(distance)) {
    p.set("zip", zip);
    p.set("distance", String(distance));
  }
  p.set("select", "vehicle.vin,vehicle.year,retailListing.price,retailListing.miles,retailListing.used,retailListing.dealer,retailListing.city,retailListing.state,retailListing.vdp");
  p.set("sort", "price.asc");
  p.set("limit", String(FIND_LIMIT));

  try {
    const hit = await fetchFirstHit(key, make, model, year, (m, y) => {
      const next = new URLSearchParams(p);
      next.set("vehicle.model", m);
      if (y) next.set("vehicle.year", y);
      else next.delete("vehicle.year");
      return next;
    });
    const rows = dedupe(hit.rows).filter((r) => {
      if (typeof r.price !== "number" || r.price < HARD_MIN || r.price > HARD_MAX) return false;
      if (condition === "used" && r.used === false) return false;
      if (condition === "new" && r.used === true) return false;
      if (band && typeof r.miles === "number") {
        const [lo, hi] = band.split("-").map(Number);
        if (r.miles < lo || r.miles > hi) return false;
      }
      return true;
    });
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    res.status(200).json({
      source: "auto.dev",
      condition,
      mileageCutoff: condition === "used" ? cutoff : null,
      listings: rows.slice(0, FIND_LIMIT).map((r) => ({
        price: Math.round(r.price),
        miles: typeof r.miles === "number" ? Math.round(r.miles) : null,
        year: typeof r.year === "number" ? r.year : null,
        dealer: r.dealer,
        city: r.city,
        state: r.state,
        url: r.vdp,
      })),
    });
  } catch (e) {
    res.status(200).json({ source: "error", listings: [] });
  }
}

export default async function handler(req, res) {
  const make = String(req.query.make || "").trim();
  let model = String(req.query.model || "").trim();
  let year = String(req.query.year || "").trim();
  if (year && !/^(\d+(,\d+)*|\d+-(\d+)?|-\d+)$/.test(year)) year = "";
  const condition = req.query.condition === "new" ? "new" : req.query.condition === "used" ? "used" : "";

  if (!make || !model) {
    res.status(400).json({ error: "make and model are required" });
    return;
  }

  const key = process.env.AUTODEV_API_KEY;
  if (!key) {
    res.status(200).json({ priceLow: null, priceHigh: null, source: "no-key", listings: [] });
    return;
  }

  if (req.query.view === "listings") {
    await findListings(req, res, key, make, model, year);
    return;
  }

  try {
    const resolved = await fetchFirstHit(key, make, model, year, (m, y) => priceParams(make, m, y, HARD_MIN, HARD_MAX, null, condition));
    const anchor = dedupe(resolved.rows);
    model = resolved.model;
    year = resolved.year;
    const anchorPrices = anchor.map((r) => r.price).filter((n) => typeof n === "number").sort((a, b) => a - b);
    if (anchorPrices.length < MIN_SAMPLE) {
      const mid = anchorPrices.length ? median(anchorPrices) : null;
      res.status(200).json({
        priceLow: null, priceHigh: null, count: anchorPrices.length, source: "too-few", condition: condition || null,
        ...imageFields(pickImages(anchor, mid)),
      });
      return;
    }
    const mid = median(anchorPrices);
    const lo = Math.max(HARD_MIN, mid * 0.4);
    const hi = Math.min(HARD_MAX, mid * 2.5);

    // Recent listings inside the price band are the middle-of-market sample.
    // Mileage-sorted calls only fill in the low-mile and high-mile ends, so the
    // typical average is not pulled toward the cheapest or priciest cars.
    const [market, lowMiles, highMiles] = await Promise.all([
      fetchListings(key, priceParams(make, model, year, lo, hi, null, condition)),
      fetchListings(key, priceParams(make, model, year, lo, hi, "miles.asc", condition)),
      fetchListings(key, priceParams(make, model, year, lo, hi, "miles.desc", condition)),
    ]);
    const marketBand = dedupe(inBand(market, lo, hi, condition));
    const band = dedupe(inBand(market.concat(lowMiles, highMiles, anchor), lo, hi, condition));
    const images = mergeImages(marketBand, band, mid);
    const typicalRows = marketBand.length >= MIN_SAMPLE ? marketBand : band;
    const prices = typicalRows.map((r) => r.price).sort((a, b) => a - b);

    if (prices.length < MIN_SAMPLE) {
      res.status(200).json({
        priceLow: null, priceHigh: null, count: anchorPrices.length, source: "too-few", condition: condition || null,
        ...images,
      });
      return;
    }

    const body = {
      condition: condition || null,
      count: prices.length,
      source: "auto.dev",
      typical: { average: average(prices), count: prices.length },
      sample: marketBand.length >= MIN_SAMPLE ? "recent" : "combined",
      ...images,
    };
    if (condition !== "new") Object.assign(body, mileageSplit(band));

    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.status(200).json(body);
  } catch (e) {
    res.status(200).json({ priceLow: null, priceHigh: null, source: "error" });
  }
}
