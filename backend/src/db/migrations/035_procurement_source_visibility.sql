-- Quotation terms describe the supplier's offer, not a promised site ETA.
ALTER TABLE comparison_suppliers
  ADD COLUMN delivery_days SMALLINT UNSIGNED NULL,
  ADD COLUMN delivery_destination ENUM('SITE','STORE') NULL,
  ADD COLUMN quote_date DATE NULL,
  ADD COLUMN valid_until DATE NULL;

CREATE TABLE sourcing_reviews (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  indent_id INT UNSIGNED NOT NULL,
  item_id INT UNSIGNED NOT NULL,
  note VARCHAR(500) NOT NULL,
  created_by INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_review_item (indent_id, item_id, id),
  CONSTRAINT fk_review_indent FOREIGN KEY (indent_id) REFERENCES indents(id),
  CONSTRAINT fk_review_item FOREIGN KEY (item_id) REFERENCES items(id),
  CONSTRAINT fk_review_user FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB;
