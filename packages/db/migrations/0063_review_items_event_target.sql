-- A9: extraction now opens review items for PENDING events (events and event_claims from 0004).
-- Adds 'EVENT' to the target types of review_items. Writes to events and event_claims already have
-- worker_scope (0006) and app insert/update policies (0006, 0046); no policy change is needed.
alter table review_items drop constraint review_items_target_type_check;
alter table review_items add constraint review_items_target_type_check
  check (target_type in ('ASSET', 'SEGMENT', 'CLAIM', 'ENTITY_MERGE', 'SPEAKER', 'CONFLICT', 'STYLE', 'EVENT'));
