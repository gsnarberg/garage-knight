// api/car-data.js — Garage Knight's price service.
//
// This is the ONLY file that talks to Auto.dev. The app calls /api/car-data and
// gets back a simple { priceLow, priceHigh, imageUrl } in our own shape. If we ever
// switch data providers, we change ONLY this file — the app never knows the difference.
//
// Requires a Vercel environment variable named AUTODEV_API_KEY.
// Photos come from the same listings requests as the prices — no extra upstream calls.

const HARD_MIN = 2000;    // absolute sanity floor
const HARD_MAX = 400000;  // absolute sanity ceiling
const MIN_SAMPLE = 4;     // fewer real listings than this per end => don't trust it

// auto.dev returns a string URL, and with ?select= the key is flat ("retailListing.primaryImage").
// Accept only a real https image URL so a bad row can never inject a script or a watermarked demo.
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
    const url = value.trim();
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

function rowImage(row) {
  return cleanImageUrl(row?.["retailListing.primaryImage"]) || cleanImageUrl(row?.retailListing?.primaryImage);
}

async function fetchListings(key, make, model, year, lo, hi, sort) {
  const p = new URLSearchParams();
  p.set("vehicle.make", make);
  p.set("vehicle.model", model);
  if (year) p.set("vehicle.year", year);
  p.set("retailListing.price", `${Math.round(lo)}-${Math.round(hi)}`);
  p.set("select", "retailListing.price,retailListing.primaryImage");
  if (sort) p.set("sort", sort);
  p.set("limit", "20");

  const upstream = await fetch(`https://api.auto.dev/listings?${p.toString()}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!upstream.ok) throw new Error("upstream " + upstream.status);

  const json = await upstream.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  return rows
    .map((row) => {
      const price = typeof row["retailListing.price"] === "number"
        ? row["retailListing.price"]
        : row?.retailListing?.price;
      return { price, image: rowImage(row) };
    })
    .filter((v) => typeof v.price === "number" && v.price >= lo && v.price <= hi)
    .sort((a, b) => a.price - b.price);
}

const median = (arr) => arr[Math.floor(arr.length / 2)];
const pricesOf = (rows) => rows.map((r) => r.price);

// Photos closest to the car's own price, so a cheap salvage or parts listing doesn't win.
// Up to two extra URLs from other listings, in case one dealer photo 404s.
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

// Band listings sit near the real price, so their photos come first. Anchor photos
// only fill in when the band didn't have enough distinct pictures.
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

export default async function handler(req, res) {
  const make = String(req.query.make || "").trim();
  const model = String(req.query.model || "").trim();
  const year = String(req.query.year || "").trim();

  if (!make || !model) {
    res.status(400).json({ error: "make and model are required" });
    return;
  }

  const key = process.env.AUTODEV_API_KEY;
  if (!key) {
    res.status(200).json({ priceLow: null, priceHigh: null, source: "no-key" });
    return;
  }

  try {
    // 1) Anchor: a quick natural sample tells us roughly what this car costs.
    const anchor = await fetchListings(key, make, model, year, HARD_MIN, HARD_MAX, null);
    const anchorPrices = pricesOf(anchor);
    if (anchorPrices.length < MIN_SAMPLE) {
      const mid = anchorPrices.length ? median(anchorPrices) : null;
      res.status(200).json({
        priceLow: null, priceHigh: null, count: anchorPrices.length, source: "too-few",
        ...imageFields(pickImages(anchor, mid)),
      });
      return;
    }
    const mid = median(anchorPrices);

    // 2) Build a smart band around the car's own price level — this auto-rejects the
    //    salvage/parts junk at the bottom and the data-error typos at the top, and it
    //    adapts per car (a Rivian's band is nothing like a Civic's).
    const lo = Math.max(HARD_MIN, mid * 0.4);
    const hi = Math.min(HARD_MAX, mid * 2.5);

    // 3) Sample the clean low and high ends within that band.
    const [lows, highs] = await Promise.all([
      fetchListings(key, make, model, year, lo, hi, "price.asc"),
      fetchListings(key, make, model, year, lo, hi, "price.desc"),
    ]);
    const lowPrices = pricesOf(lows);
    const highPrices = pricesOf(highs);
    const images = mergeImages(lows.concat(highs), anchor, mid);

    if (lowPrices.length < MIN_SAMPLE || highPrices.length < MIN_SAMPLE) {
      res.status(200).json({
        priceLow: null, priceHigh: null, count: anchorPrices.length, source: "too-few",
        ...images,
      });
      return;
    }

    let priceLow = median(lowPrices);
    let priceHigh = median(highPrices);
    if (priceLow > priceHigh) [priceLow, priceHigh] = [priceHigh, priceLow];

    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.status(200).json({ priceLow, priceHigh, count: lowPrices.length + highPrices.length, source: "auto.dev", ...images });
  } catch (e) {
    res.status(200).json({ priceLow: null, priceHigh: null, source: "error" });
  }
}
