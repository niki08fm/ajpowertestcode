-- Photos of the bill behind an expense claim (design: Expenses).
-- A claim cannot be sent for approval without one; a draft can wait.
-- Kept as the data URL the screen made: photos are shrunk to about
-- 1100 px before they are sent, PDFs are held to 1.5 MB.
CREATE TABLE IF NOT EXISTS site_expense_photos (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  expense_id  INT UNSIGNED  NOT NULL,
  sort_no     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  name        VARCHAR(160)  NOT NULL,
  mime        VARCHAR(60)   NOT NULL,
  data        MEDIUMTEXT    NOT NULL,
  added_on    DATE          NOT NULL,
  added_by    INT UNSIGNED  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_exp_photo (expense_id, sort_no),
  CONSTRAINT fk_exp_photo FOREIGN KEY (expense_id) REFERENCES site_expenses (id) ON DELETE CASCADE
);
