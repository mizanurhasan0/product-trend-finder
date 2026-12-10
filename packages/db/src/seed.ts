import { COUNTRIES } from "@gpi/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import argon2 from "argon2";
import pg from "pg";
import * as schema from "./schema/index.js";

/**
 * Reference data only: countries (from @gpi/config) and a top-level category taxonomy.
 * No market statistics, products, prices or observations are seeded. Idempotent.
 * Optional admin: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (min 12 chars).
 */
const CATEGORIES: [slug: string, en: string, bn: string][] = [
  ["electronics", "Electronics", "ইলেকট্রনিক্স"],
  ["mobile-accessories", "Mobile & Accessories", "মোবাইল ও এক্সেসরিজ"],
  ["fashion", "Fashion", "ফ্যাশন"],
  ["home-kitchen", "Home & Kitchen", "বাসা ও রান্নাঘর"],
  ["beauty-personal-care", "Beauty & Personal Care", "সৌন্দর্য ও ব্যক্তিগত যত্ন"],
  ["health-wellness", "Health & Wellness", "স্বাস্থ্য ও সুস্থতা"],
  ["baby-kids", "Baby & Kids", "শিশু ও কিডস"],
  ["toys-games", "Toys & Games", "খেলনা ও গেমস"],
  ["sports-outdoors", "Sports & Outdoors", "খেলাধুলা ও আউটডোর"],
  ["automotive", "Automotive", "অটোমোটিভ"],
  ["groceries", "Groceries", "মুদি পণ্য"],
  ["office-stationery", "Office & Stationery", "অফিস ও স্টেশনারি"],
  ["tools-hardware", "Tools & Hardware", "টুলস ও হার্ডওয়্যার"],
];

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const pool = new pg.Pool({ connectionString: url, max: 1 });
const db = drizzle(pool, { schema });

try {
  for (const c of COUNTRIES) {
    await db
      .insert(schema.countries)
      .values({
        code: c.code,
        name: c.name,
        currencyCode: c.currency.code,
        currencySymbol: c.currency.symbol,
        defaultLocale: c.defaultLocale,
        timezone: c.timezone,
        enabled: c.enabled,
      })
      .onConflictDoNothing({ target: schema.countries.code });
  }
  for (const [i, [slug, nameEn, nameBn]] of CATEGORIES.entries()) {
    await db
      .insert(schema.categories)
      .values({ slug, nameEn, nameBn, sortOrder: i })
      .onConflictDoNothing({ target: schema.categories.slug });
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters");
    const [existing] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email));
    if (!existing) {
      const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
      const [u] = await db
        .insert(schema.users)
        .values({ email, passwordHash, name: "Administrator" })
        .returning({ id: schema.users.id });
      const [admin] = await db
        .select({ id: schema.roles.id })
        .from(schema.roles)
        .where(eq(schema.roles.name, "admin"));
      if (!admin) throw new Error("admin role missing; run migrations first");
      await db.insert(schema.userRoles).values({ userId: u!.id, roleId: admin.id });
      console.warn(`Created admin user ${email}`);
    } else {
      console.warn(`Admin ${email} already exists; left unchanged`);
    }
  }
  console.warn("Seed complete.");
} finally {
  await pool.end();
}
