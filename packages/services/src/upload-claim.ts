import { sql, type Tx } from "@posthumous/db";

/**
 * Takes the right to read and hash an open upload. False when another request holds it. The claim lapses after
 * ten minutes, which is longer than the completion route may run.
 */
export async function claimCompletion(tx: Tx, uploadId: string): Promise<boolean> {
  const claimed = await sql<{ id: string }>`
    update uploads set completing_at = now()
    where id = ${uploadId}::uuid and state = 'OPEN'
      and (completing_at is null or completing_at < now() - interval '10 minutes')
    returning id
  `.execute(tx);
  return claimed.rows.length === 1;
}

export async function releaseCompletion(tx: Tx, uploadId: string): Promise<void> {
  await sql`update uploads set completing_at = null where id = ${uploadId}::uuid and state = 'OPEN'`.execute(tx);
}
