export function randomCard(pool, previousId, random = Math.random) {
  if (pool.length < 2) return pool[0];
  const skip = pool.findIndex(card => card.id === previousId);
  const count = skip < 0 ? pool.length : pool.length - 1;
  const index = Math.floor(random() * count);
  return pool[skip >= 0 && index >= skip ? index + 1 : index];
}
