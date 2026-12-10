#!/usr/bin/env node
/**
 * Loads a SYNTHETIC demo dataset through the real admin API (development and demos only).
 *
 *   pnpm demo:load          # needs the API + worker running, and an admin account
 *   pnpm demo:clear         # removes everything the demo created
 *
 * What it does:
 *  - creates a small catalog of everyday products sold in Bangladesh (with English and Bengali keywords),
 *  - enables the two demo sources ("Demo marketplace (synthetic)", "Demo search interest (synthetic)"),
 *  - imports generated weekly search-interest series and monthly listing snapshots,
 *  - queues trend detection and scoring, so every score is computed by the real pipeline.
 *
 * Every number here is GENERATED from a fixed seed. Nothing is collected from, or attributed to, a real
 * platform; seller names start with "Demo Seller" and listings have no URLs. The web app shows a
 * "Demo data" banner while any of it exists. The API refuses the demo sources in production.
 *
 * Environment: API_URL (default http://localhost:4000/api/v1), DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD.
 */

const API = process.env.API_URL ?? "http://localhost:4000/api/v1";
const EMAIL = process.env.DEMO_ADMIN_EMAIL;
const PASSWORD = process.env.DEMO_ADMIN_PASSWORD;
const COUNTRY = "BD";
export const DEMO_DESCRIPTION =
  "Demo catalog entry for the synthetic demo dataset (not real market data).";

// ---------- deterministic random numbers ----------
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261210);
const between = (a, b) => a + (b - a) * rand();
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

// ---------- catalog ----------
// shape drives the generated search-interest curve; sellers drives listing competition; price in BDT.
const PRODUCTS = [
  {
    name: "Power bank 10000mAh",
    bn: "পাওয়ার ব্যাংক ১০০০০mAh",
    kw: "power bank",
    kwBn: "পাওয়ার ব্যাংক",
    cat: "mobile-accessories",
    shape: "rising",
    sellers: 7,
    price: 1450,
  },
  {
    name: "Wireless earbuds",
    bn: "ওয়্যারলেস ইয়ারবাড",
    kw: "wireless earbuds",
    kwBn: "ওয়্যারলেস ইয়ারবাড",
    cat: "electronics",
    shape: "viral",
    sellers: 8,
    price: 1850,
  },
  {
    name: "Rechargeable table fan",
    bn: "রিচার্জেবল টেবিল ফ্যান",
    kw: "rechargeable fan",
    kwBn: "চার্জার ফ্যান",
    cat: "home-kitchen",
    shape: "summer",
    sellers: 5,
    price: 2600,
  },
  {
    name: "Solar lamp",
    bn: "সোলার ল্যাম্প",
    kw: "solar lamp",
    kwBn: "সোলার ল্যাম্প",
    cat: "home-kitchen",
    shape: "stable",
    sellers: 3,
    price: 950,
  },
  {
    name: "Electric kettle 1.8L",
    bn: "ইলেকট্রিক কেটলি ১.৮ লিটার",
    kw: "electric kettle",
    kwBn: "ইলেকট্রিক কেটলি",
    cat: "home-kitchen",
    shape: "stable",
    sellers: 6,
    price: 1250,
  },
  {
    name: "Smart watch",
    bn: "স্মার্ট ওয়াচ",
    kw: "smart watch",
    kwBn: "স্মার্ট ওয়াচ",
    cat: "electronics",
    shape: "rising",
    sellers: 8,
    price: 2400,
  },
  {
    name: "Hijab pin set",
    bn: "হিজাব পিন সেট",
    kw: "hijab pin",
    kwBn: "হিজাব পিন",
    cat: "fashion",
    shape: "eid",
    sellers: 4,
    price: 220,
  },
  {
    name: "Sunscreen SPF 50",
    bn: "সানস্ক্রিন SPF ৫০",
    kw: "sunscreen",
    kwBn: "সানস্ক্রিন",
    cat: "beauty-personal-care",
    shape: "rising",
    sellers: 5,
    price: 650,
  },
  {
    name: "Baby diaper pack",
    bn: "বেবি ডায়াপার প্যাক",
    kw: "baby diaper",
    kwBn: "বেবি ডায়াপার",
    cat: "baby-kids",
    shape: "stable",
    sellers: 6,
    price: 1150,
  },
  {
    name: "Electric mosquito bat",
    bn: "মশা মারার ব্যাট",
    kw: "mosquito bat",
    kwBn: "মশা মারার ব্যাট",
    cat: "home-kitchen",
    shape: "monsoon",
    sellers: 5,
    price: 480,
  },
  {
    name: "Bike phone holder",
    bn: "বাইক ফোন হোল্ডার",
    kw: "bike phone holder",
    kwBn: "বাইক ফোন হোল্ডার",
    cat: "automotive",
    shape: "emerging",
    sellers: 2,
    price: 550,
  },
  {
    name: "Wired earphones",
    bn: "তারযুক্ত ইয়ারফোন",
    kw: "wired earphones",
    kwBn: "তারযুক্ত ইয়ারফোন",
    cat: "mobile-accessories",
    shape: "declining",
    sellers: 6,
    price: 280,
  },
  {
    name: "Yoga mat",
    bn: "ইয়োগা ম্যাট",
    kw: "yoga mat",
    kwBn: "ইয়োগা ম্যাট",
    cat: "sports-outdoors",
    shape: "stable",
    sellers: 3,
    price: 900,
  },
  {
    name: "LCD writing tablet",
    bn: "এলসিডি রাইটিং ট্যাবলেট",
    kw: "lcd writing tablet",
    kwBn: "এলসিডি রাইটিং ট্যাবলেট",
    cat: "toys-games",
    shape: "emerging",
    sellers: 2,
    price: 420,
  },
];

// ---------- generated series ----------
const WEEKS = 104;
const lastSunday = (() => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d;
})();
const weekDate = (i) => new Date(lastSunday.getTime() - (WEEKS - 1 - i) * 7 * 86400_000);

function curve(shape, i, date) {
  const t = i / (WEEKS - 1);
  const m = date.getUTCMonth(); // 0 = Jan
  switch (shape) {
    case "rising":
      return 25 + 45 * t;
    case "viral":
      return i > WEEKS - 7 ? 35 + 60 * ((i - (WEEKS - 7)) / 6) : 30 + 6 * t;
    case "emerging":
      return i > WEEKS - 16 ? 8 + 50 * ((i - (WEEKS - 16)) / 15) ** 1.4 : 6 + 2 * rand();
    case "declining":
      return 75 - 45 * t;
    case "summer":
      return m >= 2 && m <= 5 ? 70 + 20 * Math.sin(((m - 2) / 3) * Math.PI) : 22;
    case "monsoon":
      return m >= 5 && m <= 8 ? 65 + 25 * Math.sin(((m - 5) / 3) * Math.PI) : 25;
    case "eid":
      return m === 2 || m === 5 ? 80 : 30;
    default:
      return 45;
  }
}

function trendRows() {
  const rows = [];
  for (const p of PRODUCTS)
    for (let i = 0; i < WEEKS; i++) {
      const date = weekDate(i);
      const v = Math.round(Math.min(100, Math.max(0, curve(p.shape, i, date) + between(-5, 5))));
      rows.push({ keyword: p.kw, date: date.toISOString().slice(0, 10), value: v });
    }
  return rows;
}

const MONTHS = 6;
function listingRows() {
  const rows = [];
  const firstOfMonth = (k) => {
    const d = new Date(
      Date.UTC(lastSunday.getUTCFullYear(), lastSunday.getUTCMonth() - (MONTHS - 1 - k), 1),
    );
    return d.toISOString().slice(0, 10);
  };
  const categoryName = Object.fromEntries(CATEGORY_NAMES);
  for (const [pi, p] of PRODUCTS.entries()) {
    for (let s = 0; s < p.sellers; s++) {
      const listings = rand() < 0.3 ? 2 : 1;
      for (let l = 0; l < listings; l++) {
        const base = p.price * between(0.8, 1.3);
        const drift = between(-0.12, 0.06); // most demo prices drift down over six months
        const rating = rand() < 0.85 ? Math.round(between(3.4, 4.9) * 10) / 10 : undefined;
        const reviews = rating === undefined ? undefined : Math.round(between(3, 450));
        const variant = pick(["", " (new model)", " – original", " combo", " premium"]);
        for (let k = 0; k < MONTHS; k++) {
          rows.push({
            listing_id: `demo-${pi + 1}-${s + 1}-${l + 1}`,
            title: `${p.kw.replace(/\b\w/g, (c) => c.toUpperCase())}${variant}`,
            price: Math.round((base * (1 + (drift * k) / (MONTHS - 1))) / 10) * 10,
            observed_at: firstOfMonth(k),
            currency: "BDT",
            seller_id: `demo-seller-${pi + 1}-${s + 1}`,
            seller_name: `Demo Seller ${String.fromCharCode(65 + s)}${pi + 1}`,
            category: categoryName[p.cat],
            ...(rating !== undefined
              ? { rating, review_count: reviews + k * Math.round(between(0, 12)) }
              : {}),
          });
        }
      }
    }
  }
  return rows;
}
const CATEGORY_NAMES = [
  ["electronics", "Electronics"],
  ["mobile-accessories", "Mobile & Accessories"],
  ["fashion", "Fashion"],
  ["home-kitchen", "Home & Kitchen"],
  ["beauty-personal-care", "Beauty & Personal Care"],
  ["baby-kids", "Baby & Kids"],
  ["toys-games", "Toys & Games"],
  ["sports-outdoors", "Sports & Outdoors"],
  ["automotive", "Automotive"],
];

// ---------- API ----------
let token = "";
async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new Error(
      `${method} ${path} → ${res.status}: ${json?.error?.message ?? json?.message ?? text}`,
    );
  return json?.data ?? json;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Imports are normalized asynchronously by the data worker: wait until its queues are empty. */
async function waitForNormalization() {
  for (let i = 0; i < 180; i++) {
    const h = await call("GET", "/admin/system-health");
    const busy = h.queues
      .filter((q) => q.name.includes("normalization"))
      .reduce((n, q) => n + q.waiting + q.active + q.delayed, 0);
    const workers = h.queues
      .filter((q) => q.name.includes("normalization"))
      .some((q) => q.workers > 0);
    if (!workers)
      throw new Error(
        "No data worker is running: start it with `pnpm --filter @gpi/data-worker dev`",
      );
    if (busy === 0) return;
    await sleep(1000);
  }
  throw new Error("Timed out waiting for normalization");
}

async function load() {
  if (!EMAIL || !PASSWORD)
    throw new Error("Set DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD (an admin account)");
  const login = await call("POST", "/auth/login", { email: EMAIL, password: PASSWORD });
  token = login.accessToken;
  if (!login.user.roles.includes("admin")) throw new Error(`${EMAIL} is not an admin`);

  const cats = await call("GET", "/categories");
  const catId = Object.fromEntries(
    (Array.isArray(cats) ? cats : cats.items).map((c) => [c.slug, c.id]),
  );

  let created = 0;
  for (const p of PRODUCTS) {
    const found = await call("GET", `/products?q=${encodeURIComponent(p.name)}&pageSize=5`);
    if (found.items.some((x) => x.canonicalName === p.name)) continue;
    await call("POST", "/products", {
      canonicalName: p.name,
      nameBn: p.bn,
      description: DEMO_DESCRIPTION,
      categoryId: catId[p.cat] ?? null,
      countryCode: COUNTRY,
      keywords: [
        { text: p.kw, language: "en" },
        { text: p.kwBn, language: "bn" },
      ],
    });
    created++;
  }
  console.log(
    `catalog: ${created} demo products created (${PRODUCTS.length - created} already present)`,
  );

  for (const key of ["demo_trends", "demo_marketplace"])
    await call("POST", "/admin/sources", { key, status: "enabled" });

  const t = await call("POST", "/admin/sources/demo_trends/import", {
    country: COUNTRY,
    format: "json",
    fileName: "demo-search-interest.json",
    content: JSON.stringify(trendRows()),
  });
  const l = await call("POST", "/admin/sources/demo_marketplace/import", {
    country: COUNTRY,
    format: "json",
    fileName: "demo-listings.json",
    content: JSON.stringify(listingRows()),
  });
  console.log(
    `imported: ${t.accepted} search-interest points, ${l.accepted} listing snapshots (rejected: ${t.rejected ?? 0} / ${l.rejected ?? 0})`,
  );

  await waitForNormalization();
  await call("POST", "/analysis/run", { country: COUNTRY, thenScore: true });
  console.log(
    "queued trend detection and scoring for BD. Scores appear once the worker finishes (about a minute).",
  );
}

if (process.argv[2] === "load") {
  load().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
} else if (process.argv[2] !== undefined) {
  console.error("usage: demo-data.mjs load");
  process.exit(2);
}
