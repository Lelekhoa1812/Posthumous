import { decideStory, listReview } from "../../src/index";

/** Test-only helper. Production review never approves a story without a person. */
export async function approveFromManifest(
  actorAccountId: string,
  input: { workspaceId: string; subjectId: string; assetId: string },
): Promise<void> {
  const review = await listReview(actorAccountId, input.subjectId);
  const story = review.stories.find((item) => item.assetId === input.assetId);
  if (!story) throw new Error("approveFromManifest: story not in review");
  await decideStory(actorAccountId, {
    workspaceId: input.workspaceId,
    subjectId: input.subjectId,
    assetId: input.assetId,
    approveText: true,
    claims: story.claims
      .filter((claim) => claim.reviewState === "PENDING")
      .map((claim) => ({ claimId: claim.claimId, decision: "APPROVE" as const })),
    note: "approveFromManifest",
  });
}
