// Deal Decoder + Repair Check. Loaded on demand from App.jsx, so the home page and
// matchmaker don't download them until someone opens one of these tools.
import { useState, useMemo } from "react";

// Typical add-on ranges are estimates of common dealer markups, not quotes.
const JUNK_FEES = [
  { id: "etch", name: "VIN etching", why: "A tracking number scratched into the glass. The car already has a VIN, and this add-on is usually marked up far past the cost of doing it.", range: "Often a few hundred dollars. Typical estimate, not a quote.", say: "Please remove the VIN etching. I didn't ask for it." },
  { id: "nitrogen", name: "Nitrogen in the tires", why: "Regular air is free at most gas stations and is already fine for everyday driving. Nitrogen is usually sold at a steep markup.", range: "Often about $100 to $300. Typical estimate, not a quote.", say: "Please take the nitrogen charge off. Regular air is fine." },
  { id: "protect", name: "Paint or fabric protection", why: "Dealer coatings are often overpriced, and a careful wash does the same everyday job for most people.", range: "Often a few hundred dollars, sometimes more than $1,000. Typical estimate, not a quote.", say: "Please remove the paint and fabric protection. I don't want that add-on." },
  { id: "prep", name: "Dealer prep or reconditioning fee", why: "Getting a car ready to sell is part of the dealer's job. A separate prep fee is often padding on top of the price.", range: "Often a few hundred dollars. Typical estimate, not a quote.", say: "Please remove the prep fee, or show me exactly what it covers." },
  { id: "market", name: "Market adjustment", why: "This is an extra charge above the selling price. It is not a required fee, and you can ask for it to come off.", range: "Can add hundreds or thousands of dollars. Typical estimate, not a quote.", say: "Please remove the market adjustment. I'll pay the selling price, not a markup on top of it." },
  { id: "doc", name: "Inflated paperwork fee", why: "A paperwork fee, sometimes called a doc fee, covers the dealer's forms. A modest fee can be normal. A very large one is often extra profit.", range: "Our fair-deal check uses about $150 as a reasonable paperwork fee. A much larger fee is worth questioning. Estimate, not a quote.", say: "What is the paperwork fee, and can you lower it to a normal amount?" },
  { id: "warranty", name: "Extended warranty or service contract", why: "These are optional. Dealer contracts are often marked up, and you can usually buy coverage later if you still want it.", range: "Often $1,000 to $3,000 or more. Typical estimate, not a quote.", say: "Please remove the service contract. I don't want it in this deal." },
  { id: "gap", name: "GAP insurance markup", why: "GAP can cover the difference if the car is totaled and you owe more than it is worth. Dealer GAP is often much more expensive than coverage from your own insurer.", range: "Dealer GAP is often several hundred dollars more than buying it elsewhere. Typical estimate, not a quote.", say: "Please remove the GAP charge. I'll check the price with my own insurer." },
];
import { C, money, num, cleanNum, Segmented, MathToggle, CheatSheet, LEASE, leaseMonthly } from "./App.jsx";

export function analyzeDeal(inp) {
  const dealType = inp.dealType || "lease";
  const cash = dealType === "cash";
  // Fields hidden for a cash deal must not count, even if they still hold old values.
  const monthly = cash ? 0 : num(inp.monthly);
  const term = cash ? 0 : num(inp.termMonths);
  const cashDown = cash ? 0 : num(inp.cashDown);
  const price = num(inp.price);
  const tradeValue = num(inp.tradeValue);
  const tradeOwed = num(inp.tradeOwed);
  const maintPerMo = cash ? 0 : num(inp.maintPerMo);
  const otherFees = num(inp.otherFees);
  const milesPerYear = num(inp.milesPerYear);

  const tradeEquity = Math.max(0, tradeValue - tradeOwed);
  const negEquity = Math.max(0, tradeOwed - tradeValue);
  const downTotal = cashDown + tradeEquity;
  const totalPayments = monthly * term;
  const totalMaint = maintPerMo * term;
  // Cash: the car itself is the cost, plus fees and any trade loan you have to pay off.
  const totalCost = cash ? price + otherFees + negEquity : downTotal + totalPayments + totalMaint + otherFees;
  const cashDue = Math.max(0, totalCost - tradeEquity);
  const effectiveMonthly = term ? totalCost / term : 0;
  const ownsAtEnd = dealType !== "lease";

  const flags = [];
  if (dealType === "lease" && cashDown >= 1000)
    flags.push({ level: "red", title: "Cash down on a lease", ask: "Can we restructure this lease with $0 down?",
      body: `You put ${money(cashDown)} down on a car you hand back. A lease never becomes yours, so that cash doesn't build ownership — it only lowers the payment, and it's gone if the car is totaled.` });
  if (dealType === "lease" && tradeEquity >= 1000)
    flags.push({ level: "red", title: "You traded owned value into a lease", ask: "What would this look like if I sold my trade separately, or financed instead of leasing?",
      body: `Your trade was worth about ${money(tradeEquity)} more than you still owed on it. Rolled into a lease, that value disappears over ${term || 36} months with nothing to show for it.` });
  if (negEquity >= 500)
    flags.push({ level: "gold", title: "You owe more than your trade is worth", ask: "Show me exactly where the amount I still owe on my trade went in this deal.",
      body: `You still owe about ${money(negEquity)} more than the dealer is giving you for it. ${cash ? "That gets paid off at signing — it's included in your total." : "Dealers often quietly roll that into the new loan or lease. Ask exactly where it went."}` });
  if (totalMaint >= 600)
    flags.push({ level: "gold", title: "Marked-up maintenance", ask: "Please remove the maintenance plan. I'll handle service myself.",
      body: `${money(maintPerMo)}/mo adds up to ${money(totalMaint)}. A low-mileage ${dealType === "lease" ? "lease" : "car"} usually needs only ~$300–500 of service over this term.` });
  if (otherFees >= 500)
    flags.push({ level: "gold", title: "Unexplained fees", ask: `What is each of the ${money(otherFees)} in other fees for? Please remove any add-ons I didn't ask for.`,
      body: `${money(otherFees)} in vague "other" charges. Ask for a list of every fee — this is where extras hide, like paint protection, VIN etching (a tracking number scratched into the glass), nitrogen in the tires, or a padded paperwork fee.` });
  if (dealType === "finance" && term > 72)
    flags.push({ level: "gold", title: "Very long loan", ask: "What would the payment be on a 60-month loan?",
      body: `${term} months means you'll likely owe more than the car is worth for years. Shorter is safer.` });
  if (dealType === "lease" && milesPerYear > 0 && milesPerYear <= 10000)
    flags.push({ level: "gold", title: "Tight mileage cap", ask: "What does it cost to raise the mileage allowance to what I really drive?",
      body: `${milesPerYear.toLocaleString()} miles/year is low. Go over and it's about $0.15–$0.30 per extra mile — make sure the cap fits how you actually drive.` });
  if (dealType !== "cash") {
    const gap = effectiveMonthly - (monthly + maintPerMo);
    if (gap > 50)
      flags.push({ level: "gold", title: "Your real payment is higher than it looks", ask: "What's the total to drive away, over the whole loan or lease, including everything due at signing?",
        body: `It feels like ${money(monthly + maintPerMo)} a month — but counting everything you put in, the true cost is about ${money(effectiveMonthly)} a month.` });
  }

  let verdict;
  if (flags.some((f) => f.level === "red")) verdict = { level: "red", label: "Don't sign this yet" };
  else if (flags.length) verdict = { level: "gold", label: "A few things to question" };
  else verdict = { level: "green", label: "This one looks fair" };

  return { dealType, term, downTotal, tradeEquity, negEquity, cashDue, totalPayments, totalMaint, otherFees,
    totalCost, effectiveMonthly, ownsAtEnd, monthly, maintPerMo, flags, verdict };
}

// A rough "what a fair version looks like" benchmark. Deliberately conservative and
// clearly labeled as a ballpark — real numbers vary by state, credit, and the car.
export function fairDeal(inp) {
  const dealType = inp.dealType || "lease";
  const price = num(inp.price);
  if (price <= 0) return null;
  const term = num(inp.termMonths) || 36;
  const down = num(inp.cashDown) + Math.max(0, num(inp.tradeValue) - num(inp.tradeOwed));
  const tax = price * 0.09;   // rough state tax + title
  const doc = 150;            // a reasonable doc fee (vs. junk padding)

  if (dealType === "cash") {
    const total = price + tax + doc;
    return { dealType, fairMonthly: 0, fairDown: total, fairTotal: total, term: 0, doc };
  }
  if (dealType === "lease") {
    const fairMonthly = leaseMonthly(price);
    return { dealType, fairMonthly, fairDown: 0, fairTotal: fairMonthly * term, term };
  }
  // finance
  const financed = Math.max(0, price + tax + doc - down);
  const rate = 0.07 / 12;                   // ~7% APR ballpark
  const fairMonthly = financed * rate / (1 - Math.pow(1 + rate, -term));
  return { dealType, fairMonthly, fairDown: down, fairTotal: down + fairMonthly * term, term };
}

const tone = { red: C.red, gold: C.gold, green: C.green };

// ─── Shared pieces for the Deal Decoder and Repair Check ───
const eyebrow = (color) => ({ fontSize: 12, letterSpacing: 2, fontWeight: 700, color, marginBottom: 8, textTransform: "uppercase" });
const card = (border, bg) => ({ border: `1px solid ${border}`, background: bg, borderRadius: 16, padding: "18px 20px", marginBottom: 16 });
function ToolHeader({ onHome, title, intro }) {
  return (<>
    {onHome && (
      <button onClick={onHome} style={{ background: "none", border: "none", color: C.gold,
        cursor: "pointer", fontSize: 13.5, fontWeight: 600, padding: "10px 0", marginBottom: 6 }}>‹ Home</button>
    )}
    <div style={eyebrow(C.gold)}>The Anti-Dealership</div>
    <h1 style={{ fontFamily: "'Instrument Serif', serif", fontSize: 44, lineHeight: 1, margin: "0 0 10px" }}>{title}</h1>
    <p style={{ color: C.dim, fontSize: 15.5, lineHeight: 1.55, margin: "0 0 24px" }}>{intro}</p>
  </>);
}
// A short checklist of next steps, with one tap to copy the questions to take with you.
function NextSteps({ title, items, copyLabel }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(items.map((x, i) => `${i + 1}. ${x}`).join("\n")).then(() => setCopied(true), () => {});
  return (
    <div style={card(C.line, C.panel)}>
      <div style={eyebrow(C.gold)}>{title}</div>
      <ol style={{ margin: 0, paddingLeft: 20 }}>
        {items.map((g) => <li key={g} style={{ fontSize: 14.5, lineHeight: 1.55, color: C.text, marginBottom: 8 }}>{g}</li>)}
      </ol>
      {copyLabel && (
        <button onClick={copy} style={{ marginTop: 6, background: "none", border: `1px solid ${C.gold}`, color: C.gold,
          borderRadius: 50, padding: "10px 16px", cursor: "pointer", fontSize: 13.5, fontWeight: 600 }}>
          {copied ? "Copied ✓" : copyLabel}
        </button>
      )}
    </div>
  );
}
// Shown math: label/value rows that add up, so nothing is a black box.
const MathRows = ({ rows }) => (
  <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.5 }}>
    {rows.map(([k, v, strong]) => (
      <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0",
        borderTop: strong ? `1px solid ${C.line}` : "none", color: strong ? C.text : C.dim, fontWeight: strong ? 700 : 400 }}>
        <span>{k}</span><span>{v}</span>
      </div>
    ))}
  </div>
);

// Honest repair decision helper: is this repair worth doing, given the car's value and its health?
// Our rule of thumb, not repair-cost data: other recent problems count the repair as a bigger share.
const HEALTH = { none: 1, some: 1.25, many: 1.6 };
export function analyzeRepair(inp) {
  const cost = num(inp.repairCost);
  const value = num(inp.carValue);
  if (cost <= 0 || value <= 0) return null;
  const ratio = cost / value;
  const weighted = ratio * (HEALTH[inp.health] || 1);
  let verdict;
  if (weighted >= 1)
    verdict = { level: "red", label: "The repair costs about what the car's worth",
      note: "When one fix approaches the car's whole value, it's usually time to seriously weigh replacing it rather than pouring money in." };
  else if (weighted >= 0.5)
    verdict = { level: "gold", label: "That's a big share of the car's value",
      note: "Worth doing only if the car is otherwise solid and you'll keep it a while. If problems are piling up, weigh replacing it." };
  else if (weighted >= 0.25)
    verdict = { level: "gold", label: "Meaningful — but often worth it",
      note: "If the car is otherwise reliable and you like it, a repair this size usually beats taking on a new car payment." };
  else
    verdict = { level: "green", label: "Usually worth fixing",
      note: "This is modest next to the car's value. Fixing a car you already like almost always beats a new monthly payment." };
  return { cost, value, ratio, weighted, verdict };
}

export function RepairCheck({ onHome }) {
  const [what, setWhat] = useState("");
  const [repairCost, setRepairCost] = useState("");
  const [carValue, setCarValue] = useState("");
  const [health, setHealth] = useState("none");
  const r = useMemo(() => analyzeRepair({ repairCost, carValue, health }), [repairCost, carValue, health]);
  const job = what.trim() ? `the ${what.trim()} job` : "this repair";
  const steps = [
    "Get a second written quote. Independent shops often charge less than dealers for labor.",
    `Ask for ${job} itemized: parts versus labor, and whether the parts are factory parts from the carmaker or aftermarket parts made by someone else.`,
    "Ask \"Is this a safety issue, and what happens if I wait?\" Some repairs can safely hold a while.",
    "Say no to \"while we're in there…\" add-ons you didn't come in for, unless they explain why.",
  ];
  if (r?.verdict.level === "red") steps.splice(1, 0, "Before you pay, get a trade-in or sale offer for the car as it is, so you can compare.");

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, padding: "28px 18px 60px", maxWidth: 560, margin: "0 auto" }}>
      <ToolHeader onHome={onHome} title="Repair Check"
        intro="Got a repair quote? In under a minute, see whether it's worth doing, and how to make sure you're not overpaying." />

      <label style={{ display: "block", marginBottom: 14 }}>
        <div style={{ fontSize: 13, color: C.faint, marginBottom: 6 }}>What needs fixing? (optional)</div>
        <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. transmission, brakes, A/C compressor"
          style={{ width: "100%", padding: "11px 12px", borderRadius: 10, background: "rgba(255,255,255,0.04)",
            border: `1.5px solid ${C.line}`, color: C.text, fontSize: 16 }} />
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
        <Field label="Repair quote" v={repairCost} set={setRepairCost}
          help={`The total the shop quoted for this repair. Ask for it in writing, itemized.`} />
        <Field label="What's your car worth?" v={carValue} set={setCarValue}
          help={`A rough resale value. A quick Kelley Blue Book or Edmunds lookup for your year, version (sometimes called the trim), and mileage gets you close.`} />
      </div>
      <div style={{ marginBottom: 24 }}>
        <Segmented label="Any other problems with the car lately?" value={health} onChange={setHealth}
          options={[{ v: "none", label: "None" }, { v: "some", label: "A few" }, { v: "many", label: "Lots" }]} />
      </div>

      {!r && (
        <div style={{ border: `1px dashed ${C.line}`, borderRadius: 16, padding: "18px 20px", marginBottom: 16, fontSize: 14.5, color: C.dim, lineHeight: 1.5, textAlign: "center" }}>
          Enter the quote and your car's value to see the verdict.
        </div>
      )}
      {r && (
        <div key={r.verdict.level} style={{ ...card(tone[r.verdict.level], `${tone[r.verdict.level]}14`), animation: "rise 0.4s ease" }}>
          <div style={eyebrow(tone[r.verdict.level])}>Should you do it?</div>
          <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: 29, lineHeight: 1.08, marginBottom: 10 }}>{r.verdict.label}</div>
          <div style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, marginBottom: 14 }}>{r.verdict.note}</div>
          <MathToggle>
            <MathRows rows={[
              ["Repair quote", money(r.cost)],
              ["Your car's value (your estimate)", money(r.value)],
              ["Repair as a share of the car's value", Math.round(r.ratio * 100) + "%", health === "none"],
              ...(health !== "none" ? [["After counting other recent problems", Math.round(r.weighted * 100) + "%", true]] : []),
            ]} />
            <div style={{ fontSize: 13, color: C.faint, lineHeight: 1.5, marginTop: 10 }}>
              Our rule of thumb, not repair-cost data: under 25% is usually worth fixing, 25–50% often is, 50–100% only if the car is otherwise solid, and 100% or more means weigh replacing it.
              {health === "some" && " Because the car has had a few other problems, we multiply that share by 1.25."}
              {health === "many" && " Because the car has had lots of other problems, we multiply that share by 1.6."}
            </div>
          </MathToggle>
        </div>
      )}

      <NextSteps title={r ? "What to do next" : "How to not get fleeced"} items={steps} copyLabel="Copy these for the shop" />

      <div style={{ fontSize: 13, color: C.faint, lineHeight: 1.5, textAlign: "center" }}>
        We can't price-check this exact job for your area yet. These steps keep you protected in the meantime. Not a substitute for a trusted mechanic.
      </div>
    </div>
  );
}

export function DealDecoder({ onHome, prefill }) {
  // Opens with a real-world CR-V lease as an example, or with the car you just zeroed in on.
  const ex = !prefill;
  const [dealType, setDealType] = useState(prefill?.dealType || "lease");
  const [monthly, setMonthly] = useState(ex ? "279" : "");
  const [termMonths, setTermMonths] = useState(ex ? "36" : prefill.dealType === "finance" ? "60" : "36");
  const [price, setPrice] = useState(ex ? "32370" : prefill.price || "");
  const [cashDown, setCashDown] = useState(ex ? "0" : "");
  const [tradeValue, setTradeValue] = useState(ex ? "11000" : "");
  const [tradeOwed, setTradeOwed] = useState(ex ? "0" : "");
  const [maintPerMo, setMaintPerMo] = useState(ex ? "34" : "");
  const [otherFees, setOtherFees] = useState(ex ? "1000" : "");
  const [milesPerYear, setMilesPerYear] = useState(ex ? "12000" : "");
  const [example, setExample] = useState(ex);
  // Optional fields fold away until needed; once open they stay open.
  const [more, setMore] = useState(ex || !!(prefill && (prefill.tradeValue || prefill.cashDown)));
  const [checkedFees, setCheckedFees] = useState([]);
  const toggleFee = (id) => setCheckedFees((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  const feeExtras = JUNK_FEES.filter((f) => checkedFees.includes(f.id)).map((f) => f.name + ": " + f.say);
  // Switching deal type moves an untouched term to that type's usual length.
  const pickType = (v) => { setDealType(v); if (["", "36", "60"].includes(termMonths)) setTermMonths(v === "finance" ? "60" : "36"); };
  const ed = (f) => (v) => { setExample(false); f(v); };
  const clearAll = () => {
    [setMonthly, setPrice, setCashDown, setTradeValue, setTradeOwed, setMaintPerMo, setOtherFees, setMilesPerYear].forEach((f) => f(""));
    setExample(false);
  };

  const r = useMemo(() => analyzeDeal({ dealType, price, monthly, termMonths, cashDown, tradeValue, tradeOwed, maintPerMo, otherFees, milesPerYear }),
    [dealType, price, monthly, termMonths, cashDown, tradeValue, tradeOwed, maintPerMo, otherFees, milesPerYear]);
  const cash = dealType === "cash";
  // Only give a verdict once the numbers that matter are in.
  const ready = cash ? num(price) > 0 : num(monthly) > 0 && num(termMonths) > 0;

  const fair = useMemo(() => fairDeal({ dealType, price, termMonths, cashDown, tradeValue, tradeOwed }),
    [dealType, price, termMonths, cashDown, tradeValue, tradeOwed]);
  // Cash: the price is your own number, so the negotiable part is fees beyond a fair doc fee.
  const overBy = !fair ? 0 : cash ? num(otherFees) - fair.doc : r.totalCost - fair.fairTotal;


  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text,
      padding: "28px 18px 60px", maxWidth: 560, margin: "0 auto" }}>

      <ToolHeader onHome={onHome} title="Deal Decoder"
        intro={<>Type in the dealer's numbers. See what you're <em>really</em> paying, before you sign.</>} />

      {/* Deal type */}
      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        {[["finance", "Loan"], ["lease", "Lease"], ["cash", "Cash"]].map(([v, label]) => (
          <button key={v} onClick={() => pickType(v)} aria-pressed={dealType === v} style={{
            flex: 1, padding: "11px 0", borderRadius: 12, cursor: "pointer", fontSize: 14, fontWeight: 600,
            background: dealType === v ? "rgba(207,170,90,0.16)" : "rgba(255,255,255,0.04)",
            border: dealType === v ? `1px solid ${C.gold}` : `1px solid ${C.line}`,
            color: dealType === v ? C.gold : C.dim }}>{label}</button>
        ))}
      </div>
      <p style={{ fontSize: 13, color: C.faint, lineHeight: 1.5, margin: "-8px 0 18px" }}>
        A loan means monthly payments until you own the car. A lease means you pay to use it, then give it back. Cash means you pay the price up front.
      </p>

      {example && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, fontSize: 13, color: C.dim,
          lineHeight: 1.45, background: "rgba(207,170,90,0.07)", border: "1px solid rgba(207,170,90,0.25)", borderRadius: 12,
          padding: "10px 12px", marginBottom: 18 }}>
          <span>These are example numbers from a real CR-V lease. Swap in your dealer's numbers.</span>
          <button onClick={clearAll} style={{ flexShrink: 0, background: "none", border: `1px solid ${C.gold}`, color: C.gold,
            borderRadius: 50, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Clear</button>
        </div>
      )}

      {/* Inputs */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
        <Field label="Sale price" v={price} set={ed(setPrice)}
          help={`The price of the car itself, before fees and interest. The sticker price, sometimes called MSRP, is the maker's suggested price — the sale price is what you're actually being charged. Ask the dealer: "What's the selling price of the vehicle?" — not the monthly payment.`} />
        {dealType !== "cash" && <Field label="Monthly payment" v={monthly} set={ed(setMonthly)}
          help={`What you'll pay every month. Ask: "What's the exact monthly payment, and what's bundled into it?"`} />}
        {dealType !== "cash" && <Field label="Term (months)" v={termMonths} set={ed(setTermMonths)} dollar={false}
          help={`How many months the loan or lease runs. 36 = 3 years, 60 = 5 years. Ask: "How long is the term?"`} />}
        {dealType === "lease" && <Field label="Miles per year" v={milesPerYear} set={ed(setMilesPerYear)} dollar={false}
          help={`Your yearly mileage limit on the lease — usually 10k, 12k, or 15k. Ask: "What's the annual mileage allowance, and the charge per mile if I go over?"`} />}
      </div>
      <button onClick={() => setMore(true)} hidden={more} style={{ width: "100%", marginBottom: 18, padding: "13px 16px", borderRadius: 12, cursor: "pointer",
        background: "rgba(255,255,255,0.03)", border: `1px dashed ${C.line}`, color: C.gold, fontSize: 14.5, fontWeight: 600, textAlign: "left" }}>
        + Add trade-in, down payment & fees <span style={{ color: C.faint, fontWeight: 400 }}>(only if they apply)</span>
      </button>
      {more && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 26 }}>
        {dealType !== "cash" && <Field label="Cash down" v={cashDown} set={ed(setCashDown)}
          help={`Money you pay up front out of pocket at signing — separate from your trade-in. Ask: "How much cash am I putting down at signing?"`} />}
        <Field label="Trade-in value" v={tradeValue} set={ed(setTradeValue)}
          help={`What the dealer is giving you for your current car. Ask: "What number are you giving me for my trade-in?"`} />
        <Field label="Still owed on trade" v={tradeOwed} set={ed(setTradeOwed)}
          help={`Any loan still left on the car you're trading in. Call your current lender and ask for the "payoff amount." Enter 0 if it's paid off.`} />
        {dealType !== "cash" && <Field label="Maintenance / mo" v={maintPerMo} set={ed(setMaintPerMo)}
          help={`Any service or maintenance plan added to your monthly bill. Ask: "Is a maintenance plan bundled in, and how much per month is it?"`} />}
        <Field label={'Other / "misc" fees'} v={otherFees} set={ed(setOtherFees)}
          help={`Extra add-ons and fees beyond the car — paint protection, VIN etching, and the dealer paperwork fee (often called a doc fee). Ask: "Give me the full out-the-door price — the total I pay to drive away, including every fee."`} />
      </div>}

      <div style={{ border: `1px solid ${C.line}`, background: "rgba(255,255,255,0.02)", borderRadius: 16, padding: "16px 16px 8px", marginBottom: 16 }}>
        <div style={{ fontSize: 12, letterSpacing: 1.5, fontWeight: 700, color: C.gold, marginBottom: 6 }}>CHECK FOR JUNK FEES</div>
        <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, margin: "0 0 10px" }}>Tap any add-on the dealer put on the deal. We'll say why it is usually a bad deal, and what to say back. Dollar ranges are typical estimates, not quotes.</p>
        {JUNK_FEES.map((fee) => {
          const on = checkedFees.includes(fee.id);
          return (
            <div key={fee.id} style={{ borderTop: `1px solid ${C.line}`, padding: "8px 0" }}>
              <button type="button" onClick={() => toggleFee(fee.id)} aria-pressed={on} style={{ width: "100%", minHeight: 44, textAlign: "left", padding: "10px 12px", borderRadius: 12, cursor: "pointer", background: on ? "rgba(207,170,90,0.12)" : "transparent", color: C.text, border: `1px solid ${on ? "rgba(207,170,90,0.4)" : C.line}`, fontSize: 14.5, fontWeight: 650 }}>
                {on ? "Checked: " : ""}{fee.name}
              </button>
              {on && (
                <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5, padding: "8px 4px 4px" }}>
                  <div>{fee.why}</div>
                  <div style={{ marginTop: 4 }}>{fee.range}</div>
                  <div style={{ marginTop: 6, color: C.text }}>Say this: "{fee.say}"</div>
                </div>
              )}
            </div>
          );
        })}
        {checkedFees.length > 0 && (
          <p style={{ fontSize: 13, color: C.faint, lineHeight: 1.45, margin: "8px 0 10px" }}>
            {checkedFees.length} checked add-on{checkedFees.length === 1 ? "" : "s"}. These stay out of the total above unless the charges are already inside the numbers you typed. Ask for them to be removed before you sign.
          </p>
        )}
      </div>

      {!ready && (
        <div style={{ border: `1px dashed ${C.line}`, borderRadius: 16, padding: "18px 20px", marginBottom: 16, fontSize: 14.5, color: C.dim, lineHeight: 1.5, textAlign: "center" }}>
          {cash ? "Enter the sale price to see your verdict." : "Enter the monthly payment and term to see your verdict."}
        </div>
      )}
      {ready && (<>
      {/* Verdict */}
      <div key={r.verdict.level + r.flags.length} style={{ animation: "rise 0.4s ease",
        border: `1px solid ${tone[r.verdict.level]}`, background: `${tone[r.verdict.level]}14`,
        borderRadius: 16, padding: "18px 20px", marginBottom: 16 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, fontWeight: 700, color: tone[r.verdict.level], marginBottom: 6 }}>
          VERDICT
        </div>
        <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: 30, lineHeight: 1.05, marginBottom: 8 }}>
          {r.verdict.label}
        </div>
        <div style={{ fontSize: 15, color: C.dim, lineHeight: 1.55, marginBottom: 14 }}>
          {cash ? <>All in, you'd pay <strong style={{ color: C.text }}>{money(r.totalCost)}</strong>.</>
            : <>Over {r.term} months you'd pay <strong style={{ color: C.text }}>{money(r.totalCost)}</strong> in total. That's about <strong style={{ color: C.text }}>{money(r.effectiveMonthly)}/mo</strong> once the down payment, trade-in and fees are counted{r.ownsAtEnd ? ", and the car is yours at the end." : ", and you hand the car back at the end."}</>}
          {r.flags.length > 0 && ` We found ${r.flags.length} thing${r.flags.length > 1 ? "s" : ""} worth questioning below.`}
        </div>
        <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
          <Stat label={dealType === "cash" ? "Total cost" : "True cost per month"}
            value={dealType === "cash" ? money(r.totalCost) : money(r.effectiveMonthly)}
            sub={dealType !== "cash" ? `The monthly bill looks like ${money(r.monthly + r.maintPerMo)}. The true cost also counts cash down, trade-in, and fees, spread across the months.` : null} big />
          {cash ? r.tradeEquity > 0 && <Stat label="Cash due after trade-in" value={money(r.cashDue)} />
            : <Stat label="Total over term" value={money(r.totalCost)} />}
          <Stat label="You own at the end" value={r.ownsAtEnd ? "The car" : "Nothing"}
            tone={r.ownsAtEnd ? C.green : C.red} />
        </div>
        <MathToggle>
          <MathRows rows={cash ? [
            ["Car price", money(num(price))],
            ["Other fees", money(r.otherFees)],
            ...(r.negEquity ? [["Paying off your trade's loan", money(r.negEquity)]] : []),
            ["Total cost", money(r.totalCost), true],
            ...(r.tradeEquity ? [["Minus your trade-in equity", "−" + money(r.tradeEquity)], ["Cash due", money(r.cashDue), true]] : []),
          ] : [
            ["Cash down", money(num(cashDown))],
            ["Trade-in equity you put in", money(r.tradeEquity)],
            [`Payments: ${money(r.monthly)} × ${r.term}`, money(r.totalPayments)],
            ...(r.totalMaint ? [[`Maintenance: ${money(r.maintPerMo)} × ${r.term}`, money(r.totalMaint)]] : []),
            ["Other fees", money(r.otherFees)],
            ["Total you put in", money(r.totalCost), true],
            [`÷ ${r.term} months = true cost per month`, money(r.effectiveMonthly), true],
          ]} />
          <div style={{ fontSize: 13, color: C.faint, marginTop: 8, lineHeight: 1.5 }}>All from the numbers you typed in. Taxes are only included if they're in the dealer's figures. Trade-in equity means what your current car is worth minus what you still owe on it.</div>
        </MathToggle>
      </div>

      {/* Fair-deal target */}
      {fair && fair.fairTotal > 0 && (
        <div style={{ border: `1px solid rgba(207,170,90,0.35)`, background: "rgba(207,170,90,0.06)",
          borderRadius: 16, padding: "18px 20px", marginBottom: 16 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, fontWeight: 700, color: C.gold, marginBottom: 10 }}>
            FAIR-DEAL TARGET <span style={{ color: C.faint, fontWeight: 600, letterSpacing: 0.5 }}>· ballpark</span>
          </div>
          <div style={{ fontSize: 15, lineHeight: 1.6, color: C.text, marginBottom: overBy > 500 || overBy < -500 ? 12 : 4 }}>
            {dealType === "cash"
              ? <>At this price, a fair total to drive away lands around <strong style={{ color: C.gold }}>{money(fair.fairTotal)}</strong>. The fees are where dealers pad cash deals.</>
              : <>A fair version looks like about <strong style={{ color: C.gold }}>{money(fair.fairMonthly)} a month</strong>, <strong style={{ color: C.gold }}>{fair.fairDown > 0 ? money(fair.fairDown) + " down" : "$0 down"}</strong> — roughly <strong style={{ color: C.gold }}>{money(fair.fairTotal)}</strong> in total.</>}
          </div>
          {overBy > 500 && (
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.red }}>
              You're about {money(overBy)} over a fair deal{cash ? " in fees" : ""} — that's your room to negotiate.
            </div>
          )}
          {overBy < -500 && (
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.green }}>
              You're actually below the fair benchmark — nicely done.
            </div>
          )}
          {overBy >= -500 && overBy <= 500 && (
            <div style={{ fontSize: 14.5, fontWeight: 700, color: C.green }}>
              You're right around a fair deal — this checks out.
            </div>
          )}
          <MathToggle>
            <p style={{ margin: "0 0 8px" }}>Our ballpark, not a quote. Your state, credit, and the exact car will move it.</p>
            {dealType === "cash" && <p style={{ margin: 0 }}>We start with the sale price, add about 9% for sales tax and title, and add a $150 paperwork fee (the doc fee). That total is the fair drive-away price.</p>}
            {dealType === "lease" && <p style={{ margin: 0 }}>Same lease estimate as Zero In, and not a quote. We add a {money(LEASE.acquisitionFee)} start-up fee to the sale price, assume the car is still worth about {Math.round(LEASE.residualPct * 100)}% at the end, and use a lease interest rate of about {(LEASE.moneyFactor * 2400).toFixed(1)}% over {LEASE.term} months and {LEASE.milesPerYear.toLocaleString("en-US")} miles a year. Monthly ≈ (price plus fee − ending value) ÷ {LEASE.term} + (price plus fee + ending value) × {LEASE.moneyFactor}. Tax is not included.</p>}
            {dealType === "finance" && <p style={{ margin: 0 }}>We start with the sale price, add about 9% for tax and title and a $150 paperwork fee, then subtract your down payment and any trade-in value above what you still owe. On what's left, we estimate a loan at about 7% APR (the yearly interest rate) over {fair.term} months.</p>}
          </MathToggle>
        </div>
      )}

      {/* Flags */}
      {r.flags.map((f, i) => (
        <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start",
          border: `1px solid ${tone[f.level]}44`, background: `${tone[f.level]}0d`,
          borderRadius: 14, padding: "14px 16px", marginBottom: 10 }}>
          <div style={{ width: 9, height: 9, borderRadius: 9, background: tone[f.level], marginTop: 6, flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700, color: tone[f.level], marginBottom: 3 }}>{f.title}</div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: C.dim }}>{f.body}</div>
          </div>
        </div>
      ))}

      <CheatSheet carName={prefill?.carName || (example ? "Honda CR-V" : "This deal")} shopDesc="" pay={dealType === "cash" ? "cash" : dealType === "lease" ? "lease" : "finance"} price={num(price)} lease={dealType === "lease"} extras={feeExtras} />

      <NextSteps title="Before you sign" copyLabel="Copy my questions for the dealer" items={[
        "Ask for the out-the-door price in writing — the total to drive away, with every fee listed.",
        ...r.flags.map((f) => f.ask),
        ...(dealType === "finance" ? ["Get a loan pre-approval from your bank or a credit union — a written offer of the rate they'll lend at — so you can compare it with the dealer's rate."] : []),
        "It's fine to say \"I need to sleep on it.\" A good deal will still be there tomorrow.",
      ]} />

      </>)}

      <div style={{ fontSize: 12.5, color: C.faint, lineHeight: 1.5, marginTop: 20, textAlign: "center" }}>
        Estimates for guidance, not financial advice. Always get the out-the-door price in writing — the total to drive away, with every fee listed.
      </div>
    </div>
  );
}

function Field({ label, v, set, help, dollar = true, placeholder }) {
  const [open, setOpen] = useState(false);
  return (
    <label style={{ display: "block" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 2, marginBottom: 2, minHeight: 28 }}>
        <span style={{ fontSize: 12, color: C.faint }}>{label}</span>
        {help && (
          <button type="button" onClick={(e) => { e.preventDefault(); setOpen((o) => !o); }}
            aria-label={"What is " + label + "?"} aria-expanded={open} style={{
              width: 28, height: 28, flexShrink: 0, cursor: "pointer", padding: 0, background: "none", border: "none",
              display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ width: 16, height: 16, borderRadius: 16, lineHeight: 1, fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center",
              background: open ? "rgba(207,170,90,0.2)" : "transparent", border: `1px solid ${C.gold}`, color: C.gold }}>?</span>
          </button>
        )}
      </div>
      {open && help && (
        <div style={{ fontSize: 12, lineHeight: 1.5, color: C.dim, background: "rgba(207,170,90,0.07)",
          border: "1px solid rgba(207,170,90,0.25)", borderRadius: 10, padding: "9px 11px", marginBottom: 8 }}>
          {help}
        </div>
      )}
      <div style={{ position: "relative" }}>
        {dollar && <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: C.faint, fontSize: 14 }}>$</span>}
        <input type="text" inputMode="decimal" value={v} placeholder={placeholder} onChange={(e) => set(cleanNum(e.target.value))} style={{
          width: "100%", padding: dollar ? "11px 12px 11px 24px" : "11px 12px", borderRadius: 10, background: "rgba(255,255,255,0.04)",
          border: `1.5px solid ${C.line}`, color: C.text, fontSize: 16 }} />
      </div>
    </label>
  );
}

function Stat({ label, value, sub, big, tone: t }) {
  return (
    <div>
      <div style={{ fontSize: 12.5, color: C.faint, marginBottom: 3 }}>{label}</div>
      <div style={{ fontFamily: "'Instrument Serif', serif", fontSize: big ? 32 : 22, lineHeight: 1, color: t || C.text }}>{value}</div>
      {sub && <div style={{ fontSize: 12.5, color: C.faint, marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

