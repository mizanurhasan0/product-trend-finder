-- Database foundation: extensions required by later phases.
CREATE EXTENSION IF NOT EXISTS vector;     -- pgvector: semantic product matching, RAG embeddings
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- fuzzy keyword search (English + Bengali)
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive emails
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid() and hashing helpers
