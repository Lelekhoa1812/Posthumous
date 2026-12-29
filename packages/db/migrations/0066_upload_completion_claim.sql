-- 0066 one completion per upload at a time. Completing an upload reads the whole stored object (up to 2 GiB) before
-- it writes anything, so parallel requests for one upload could each read it. The claim is taken first and lapses
-- after ten minutes, longer than a request may run, so a crashed attempt does not block the upload for good.
-- Forward-only. Existing rows keep null.
alter table uploads add column if not exists completing_at timestamptz;
