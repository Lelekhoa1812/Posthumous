-- ADR 0016 §13: a turn may ask the listener which of two or three stories they mean (outcome CLARIFY).
alter table turns drop constraint turns_response_class_check;
alter table turns add constraint turns_response_class_check
  check (response_class in ('ANSWER', 'PARTIAL', 'ABSTAIN', 'BLOCK', 'ORIGINAL_PLAYBACK', 'NEUTRAL', 'CLARIFY'));
