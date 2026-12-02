-- A NULL SKU identifies the shared product/site record. Legacy SKU rows are retained.
ALTER TABLE amazon_quantity.product_listings
  DROP CONSTRAINT IF EXISTS product_listings_pkey,
  ALTER COLUMN sku_id DROP NOT NULL;
ALTER TABLE amazon_quantity.competitor_analysis
  DROP CONSTRAINT IF EXISTS competitor_analysis_pkey,
  ALTER COLUMN sku_id DROP NOT NULL;
ALTER TABLE amazon_quantity.sku_workflow_reports
  DROP CONSTRAINT IF EXISTS sku_workflow_reports_pkey,
  ALTER COLUMN sku_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS product_listings_scope
  ON amazon_quantity.product_listings (workspace_id, product_id, sku_id, country) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX IF NOT EXISTS competitor_analysis_scope
  ON amazon_quantity.competitor_analysis (workspace_id, product_id, sku_id, country) NULLS NOT DISTINCT;
CREATE UNIQUE INDEX IF NOT EXISTS sku_workflow_reports_scope
  ON amazon_quantity.sku_workflow_reports (workspace_id, product_id, sku_id, country, workflow) NULLS NOT DISTINCT;
