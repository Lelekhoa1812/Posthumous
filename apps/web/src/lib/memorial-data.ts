import { ServiceError, getMemorial, getVoiceOverview } from "@posthumous/services";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireActor } from "./auth/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Memorial summary for the signed-in account. Missing or hidden memorials render the 404 page. */
export const loadMemorial = cache(async (subjectId: string) => {
  if (!UUID.test(subjectId)) notFound();
  const actor = await requireActor();
  try {
    return await getMemorial({ accountId: actor.accountId }, { subjectId });
  } catch (err) {
    if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) notFound();
    throw err;
  }
});

/** Voice overview, or null when this account may not see voice details. */
export const loadVoice = cache(async (subjectId: string) => {
  const actor = await requireActor();
  try {
    return await getVoiceOverview({ accountId: actor.accountId }, { subjectId });
  } catch (err) {
    if (err instanceof ServiceError && (err.code === "not_found" || err.code === "forbidden")) return null;
    throw err;
  }
});
