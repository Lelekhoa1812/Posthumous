-- The Fish model a voice replica speaks with, chosen at activation (ADR 0011 amendment 2026-12-02).
-- Null means the paid default s2.1-pro, so existing rows keep their current behaviour. Additive; no policy change.
alter table replicas add column fish_model text check (fish_model is null or fish_model in ('s2.1-pro', 's3-pro'));
