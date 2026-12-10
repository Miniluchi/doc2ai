-- Before 0.2.1, the sanitizeInput middleware turned every array of a request body
-- into an object, so sources stored their filter lists as {"0": ".docx", "1": ".pdf"}
-- instead of [".docx", ".pdf"]. Rewrite those lists as arrays, keeping their order.
UPDATE `sources`
SET `config` = json_set(
  `config`,
  '$.filters.extensions',
  json((SELECT json_group_array(`value`) FROM json_each(`sources`.`config`, '$.filters.extensions')))
)
WHERE json_valid(`config`) AND json_type(`config`, '$.filters.extensions') = 'object';
--> statement-breakpoint
UPDATE `sources`
SET `config` = json_set(
  `config`,
  '$.filters.excludePatterns',
  json((SELECT json_group_array(`value`) FROM json_each(`sources`.`config`, '$.filters.excludePatterns')))
)
WHERE json_valid(`config`) AND json_type(`config`, '$.filters.excludePatterns') = 'object';
