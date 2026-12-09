CREATE TABLE IF NOT EXISTS amazon_quantity.catalog_product_drafts (
  product_id text PRIMARY KEY REFERENCES amazon_quantity.products(id),
  revision integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS amazon_quantity.catalog_source_uploads (
  asset_id text PRIMARY KEY REFERENCES amazon_quantity.assets(id),
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 20971520)
);
