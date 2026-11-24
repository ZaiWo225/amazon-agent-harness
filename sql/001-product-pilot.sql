CREATE SCHEMA IF NOT EXISTS amazon_p1;

CREATE TABLE IF NOT EXISTS amazon_p1.workspaces (
  id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS amazon_p1.products (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES amazon_p1.workspaces (id),
  name text NOT NULL,
  UNIQUE (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS amazon_p1.skus (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES amazon_p1.products (id),
  code text NOT NULL,
  quantity integer CHECK (quantity BETWEEN 1 AND 1000),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  UNIQUE (product_id, code),
  UNIQUE (product_id, id)
);

CREATE TABLE IF NOT EXISTS amazon_p1.receipts (
  workspace_id text NOT NULL,
  operation_id text NOT NULL,
  product_id text NOT NULL,
  sku_id text NOT NULL,
  request jsonb NOT NULL,
  result jsonb NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, operation_id),
  FOREIGN KEY (workspace_id, product_id) REFERENCES amazon_p1.products (workspace_id, id),
  FOREIGN KEY (product_id, sku_id) REFERENCES amazon_p1.skus (product_id, id)
);

CREATE TABLE IF NOT EXISTS amazon_p1.outbox (
  workspace_id text NOT NULL,
  operation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, operation_id),
  FOREIGN KEY (workspace_id, operation_id) REFERENCES amazon_p1.receipts (workspace_id, operation_id)
);
