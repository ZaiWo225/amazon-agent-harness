CREATE TABLE IF NOT EXISTS amazon_quantity.catalog_intake_receipts (
  approval_id uuid PRIMARY KEY,
  session_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('manual', 'bundle')),
  payload_hash text NOT NULL,
  token_hash text NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
