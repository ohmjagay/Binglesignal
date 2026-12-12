// Picks the homepage "top story" for one reader. Pure functions (no page access) so they can be tested.
// The reader's own interests decide first (their first interest counts most); quality and the number of confirming outlets
// only separate stories of similar relevance. Before this, one hot global story outscored everyone's interests.
// `list` = [{a: story}], `ids` = the reader's interests in order, `fits(story, id)` = does the story belong to that interest.
export function interestRank(a, ids, fits) {
  const i = ids.findIndex((id) => fits(a, id));
  return i < 0 ? ids.length : i;
}
export function topStoryScore(a, ids, fits) {
  const relevance = 1 / (1 + interestRank(a, ids, fits));      // first interest 1, second .5, third .33 ...
  const proof = 1 + 0.15 * Math.min(a.n || 1, 6);              // confirmed by several outlets
  return relevance * (Number(a.q) || 0.01) * proof * (a.y ? 1 : 0.7);   // a ready AI summary is preferred, never required
}
export function pickTopStory(list, ids, fits) {
  let best = null, top = -1;
  for (const e of list) { const s = topStoryScore(e.a, ids, fits); if (s > top) { best = e; top = s; } }
  return best;
}
