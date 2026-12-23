-- Erasure deletes a memorial's turns (0046). A rating of a turn (0054) has to go with it, or the purge fails and the
-- memorial stays in DELETION_PENDING. Found by audit on 2026-12-23 and reproduced by erasure.test.ts.
alter table turn_feedback drop constraint turn_feedback_turn_id_fkey;
alter table turn_feedback add constraint turn_feedback_turn_id_fkey
  foreign key (turn_id) references turns(id) on delete cascade;
