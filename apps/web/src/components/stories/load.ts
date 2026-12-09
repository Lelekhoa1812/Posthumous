import type { MemorialSummary } from "@posthumous/contracts";
import { storyAccess } from "@posthumous/contracts/stories";
import { ServiceError } from "@posthumous/services";
import { notFound } from "next/navigation";
import { loadMemorial } from "@/lib/memorial-data";

export async function loadStoryPage(subjectId: string, need: "enter" | "add" | "review" | "publish") {
  const memorial = await loadMemorial(subjectId);
  const access = storyAccess(memorial.roles);
  if (!access.enter || (need !== "enter" && !access[need])) notFound();
  return { memorial, access } satisfies { memorial: MemorialSummary; access: ReturnType<typeof storyAccess> };
}

/**
 * Runs a stories read. A refusal from policy (consent not on record, a withdrawn wish) comes back as `null`, so the page
 * can say so in words instead of ending on the generic error screen. Anything else still throws.
 */
export async function readOrBlocked<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    if (err instanceof ServiceError && err.code === "forbidden") return null;
    throw err;
  }
}
