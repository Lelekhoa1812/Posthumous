import type { MemorialSummary } from "@posthumous/contracts";
import { storyAccess } from "@posthumous/contracts/stories";
import { notFound } from "next/navigation";
import { loadMemorial } from "@/lib/memorial-data";

export async function loadStoryPage(subjectId: string, need: "enter" | "add" | "review" | "publish") {
  const memorial = await loadMemorial(subjectId);
  const access = storyAccess(memorial.roles);
  if (!access.enter || (need !== "enter" && !access[need])) notFound();
  return { memorial, access } satisfies { memorial: MemorialSummary; access: ReturnType<typeof storyAccess> };
}
