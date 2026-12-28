/** WCAG 2.4.11: a focused control is obscured only when every sampled point is covered by something else. */
export function focusEntirelyObscured(hits) {
  return Array.isArray(hits) && hits.length > 0 && hits.every((hit) => hit?.self !== true);
}
