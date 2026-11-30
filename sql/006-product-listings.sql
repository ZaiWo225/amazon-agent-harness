CREATE TABLE IF NOT EXISTS amazon_quantity.product_listings (
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  sku_id text NOT NULL,
  country text NOT NULL CHECK (country IN ('DE','ES','FR','IT','UK')),
  candidate jsonb,
  current_version jsonb,
  previous_version jsonb,
  PRIMARY KEY (workspace_id, product_id, sku_id, country),
  FOREIGN KEY (workspace_id, product_id) REFERENCES amazon_quantity.products (workspace_id, id),
  FOREIGN KEY (sku_id) REFERENCES amazon_quantity.skus (id)
);
