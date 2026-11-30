ALTER TABLE amazon_quantity.products
  ADD FOREIGN KEY (workspace_id) REFERENCES amazon_quantity.workspaces (id),
  ADD UNIQUE (workspace_id, id);

ALTER TABLE amazon_quantity.skus
  ADD FOREIGN KEY (product_id) REFERENCES amazon_quantity.products (id);

ALTER TABLE amazon_quantity.agent_facts
  ADD FOREIGN KEY (sku_id) REFERENCES amazon_quantity.skus (id),
  ADD CHECK (pack_quantity BETWEEN 1 AND 1000 AND revision > 0);

ALTER TABLE amazon_quantity.artifacts
  ADD FOREIGN KEY (workspace_id) REFERENCES amazon_quantity.workspaces (id);

ALTER TABLE amazon_quantity.tasks
  ADD FOREIGN KEY (workspace_id) REFERENCES amazon_quantity.workspaces (id);

ALTER TABLE amazon_quantity.artifact_versions
  ADD FOREIGN KEY (artifact_id) REFERENCES amazon_quantity.artifacts (id),
  ADD FOREIGN KEY (task_id) REFERENCES amazon_quantity.tasks (id);

ALTER TABLE amazon_quantity.archive_edit_receipts
  ADD FOREIGN KEY (task_id) REFERENCES amazon_quantity.tasks (id);

CREATE TABLE amazon_quantity.session_scope (
  session_id text PRIMARY KEY,
  workspace_id text NOT NULL,
  product_id text NOT NULL,
  FOREIGN KEY (workspace_id, product_id) REFERENCES amazon_quantity.products (workspace_id, id)
);

CREATE TABLE amazon_quantity.quantity_receipts (
  operation_id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES amazon_quantity.session_scope (session_id),
  task_id text NOT NULL UNIQUE REFERENCES amazon_quantity.tasks (id),
  result jsonb NOT NULL
);
