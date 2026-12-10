/** Worker integration tests use `<TEST_DATABASE_URL db name>_worker` so they can run alongside the API tests. */
export function workerTestUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const base = env.TEST_DATABASE_URL;
  return base?.replace(/\/([^/?]+)(\?|$)/, "/$1_worker$2");
}
