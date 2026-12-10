-- Runs once on first container start. Integration tests use a separate database.
CREATE DATABASE gpi_test OWNER gpi;
-- Worker integration tests use their own database (derived as <TEST_DATABASE_URL db name>_worker) so they can run
-- in parallel with the API tests without truncating each other's tables.
CREATE DATABASE gpi_test_worker OWNER gpi;
