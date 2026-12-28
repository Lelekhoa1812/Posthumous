/** True when this reply was already rated, so the room can keep the thanks after a reload. */
export function feedbackAlreadyNoted(rating: string | undefined): boolean {
  return rating === "HELPFUL" || rating === "NOT_RIGHT";
}
