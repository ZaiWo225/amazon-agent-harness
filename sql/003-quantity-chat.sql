CREATE TABLE IF NOT EXISTS amazon_quantity.session_sku_scope (
  session_id text PRIMARY KEY REFERENCES amazon_quantity.session_scope (session_id),
  sku_id text NOT NULL REFERENCES amazon_quantity.skus (id)
);
