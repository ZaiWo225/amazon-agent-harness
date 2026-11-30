CREATE TABLE IF NOT EXISTS amazon_quantity.keyword_libraries (
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  country text NOT NULL CHECK (country IN ('DE','ES','FR','IT','UK')),
  revision integer NOT NULL CHECK (revision > 0),
  entries jsonb NOT NULL CHECK (jsonb_typeof(entries) = 'array'),
  PRIMARY KEY (workspace_id, product_id, country),
  FOREIGN KEY (workspace_id, product_id) REFERENCES amazon_quantity.products (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS amazon_quantity.keyword_receipts (
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  country text NOT NULL,
  operation_id uuid NOT NULL,
  request_hash text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (workspace_id, product_id, country, operation_id),
  FOREIGN KEY (workspace_id, product_id, country)
    REFERENCES amazon_quantity.keyword_libraries (workspace_id, product_id, country)
);
