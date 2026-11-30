CREATE TABLE IF NOT EXISTS amazon_quantity.sku_workflow_reports (
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  sku_id text NOT NULL,
  country text NOT NULL CHECK (country IN ('DE','ES','FR','IT','UK')),
  workflow text NOT NULL CHECK (workflow <> ''),
  report jsonb NOT NULL,
  PRIMARY KEY (workspace_id, product_id, sku_id, country, workflow),
  FOREIGN KEY (workspace_id, product_id) REFERENCES amazon_quantity.products (workspace_id, id),
  FOREIGN KEY (sku_id) REFERENCES amazon_quantity.skus (id)
);
