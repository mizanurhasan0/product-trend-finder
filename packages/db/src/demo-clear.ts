import pg from "pg";

/**
 * Removes the synthetic demo dataset loaded by `pnpm demo:load` (development only):
 * demo products (and their keywords, scores, trends, listings links, alerts and saved entries),
 * every observation, listing, seller and job from the demo sources, and disables those sources.
 * Real data is untouched: demo rows are found by source key and by the demo catalog marker.
 */
const DEMO_SOURCES = ["demo_marketplace", "demo_trends"];
const DEMO_DESCRIPTION =
  "Demo catalog entry for the synthetic demo dataset (not real market data).";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (process.env.NODE_ENV === "production") throw new Error("demo:clear is for development only");

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("BEGIN");
  const products = await client.query<{ id: string }>(
    "SELECT id FROM products WHERE description = $1",
    [DEMO_DESCRIPTION],
  );
  const ids = products.rows.map((r) => r.id);
  const kws = await client.query<{ keyword_id: string }>(
    "SELECT DISTINCT keyword_id FROM product_keywords WHERE product_id = ANY($1::uuid[])",
    [ids],
  );
  await client.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [ids]);
  // Keywords no other product uses (their trend events and forecasts cascade).
  const kw = await client.query(
    `DELETE FROM keywords k WHERE k.id = ANY($1::uuid[])
       AND NOT EXISTS (SELECT 1 FROM product_keywords pk WHERE pk.keyword_id = k.id)`,
    [kws.rows.map((r) => r.keyword_id)],
  );
  const src = `(SELECT id FROM data_sources WHERE key = ANY($1::text[]))`;
  const listings = await client.query(
    `DELETE FROM marketplace_listings WHERE data_source_id IN ${src}`,
    [DEMO_SOURCES],
  );
  await client.query(`DELETE FROM seller_profiles WHERE data_source_id IN ${src}`, [DEMO_SOURCES]);
  await client.query(`DELETE FROM normalized_observations WHERE data_source_id IN ${src}`, [
    DEMO_SOURCES,
  ]);
  const raw = await client.query(`DELETE FROM raw_observations WHERE data_source_id IN ${src}`, [
    DEMO_SOURCES,
  ]);
  await client.query(`DELETE FROM collection_jobs WHERE data_source_id IN ${src}`, [DEMO_SOURCES]);
  await client.query(`UPDATE data_sources SET status = 'disabled' WHERE key = ANY($1::text[])`, [
    DEMO_SOURCES,
  ]);
  await client.query("COMMIT");
  console.warn(
    `demo data removed: ${ids.length} products, ${kw.rowCount} keywords, ${listings.rowCount} listings, ${raw.rowCount} raw observations`,
  );
} catch (err) {
  await client.query("ROLLBACK");
  throw err;
} finally {
  await client.end();
}
