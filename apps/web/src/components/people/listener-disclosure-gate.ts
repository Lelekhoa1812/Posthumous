import { getListenerGate } from "@posthumous/services";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth/server";

/** Redirect listeners who have not accepted the memorial AI disclosure. Talk and overview pages may call this. */
export async function ensureListenerDisclosure(subjectId: string, disclosurePath: string) {
  const actor = await requireActor();
  const gate = await getListenerGate({ accountId: actor.accountId }, { subjectId });
  if (gate.needsDisclosure) redirect(disclosurePath);
  return gate;
}