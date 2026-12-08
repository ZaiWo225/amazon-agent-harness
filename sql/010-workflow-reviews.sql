CREATE TABLE IF NOT EXISTS amazon_quantity.workflow_reviews (
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  country text NOT NULL CHECK (country IN ('UK','DE','FR','IT','ES')),
  stage text NOT NULL CHECK (stage IN ('keywords','competitors','listing','advertising','images')),
  sku_key text NOT NULL DEFAULT '' CHECK ((stage = 'images') = (sku_key <> '')),
  fingerprint text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','returned')),
  note text NOT NULL DEFAULT '',
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,product_id,country,stage,sku_key,fingerprint),
  FOREIGN KEY (workspace_id,product_id) REFERENCES amazon_quantity.products(workspace_id,id)
);
