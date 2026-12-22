/**
 * Maps restaurants cleanly onto the 4 quadrants of /food.png:
 * Top-Left (0% 15%): Biryani copper handi
 * Top-Right (100% 15%): Ghee roast dosa on banana leaf
 * Bottom-Left (0% 85%): Fresh mango & watermelon juices
 * Bottom-Right (100% 85%): Pizza / fast food / Chinese
 */
export function getFoodSpritePosition(restaurant) {
  const name = String(restaurant?.name || '').toLowerCase();
  const cuisine = String(restaurant?.cuisine || '').toLowerCase();
  const haystack = `${name} ${cuisine}`;

  if (/biryani|chicken|mutton|grill|tandoor|non-veg|cheen/.test(haystack)) {
    return '0% 15%';
  }
  if (/dosa|tiffin|idli|parotta|mess|bhavan|annapoorna|gowri/.test(haystack)) {
    return '100% 15%';
  }
  if (/juice|shake|lassi|falooda|smoothie|pazhamudir|dessert|ice|cake/.test(haystack)) {
    return '0% 85%';
  }
  if (/pizza|chinese|noodle|fried rice|burger|fast food|cafe|bakery/.test(haystack)) {
    return '100% 85%';
  }
  const idx = Math.abs(Number(restaurant?.id || 0)) % 4;
  return ['0% 15%', '100% 15%', '0% 85%', '100% 85%'][idx];
}

const FAV_STORAGE_KEY = 'cg_fav_restaurants_v1';

export function readFavoriteIds() {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(Number) : [];
  } catch {
    return [];
  }
}

export function writeFavoriteIds(ids) {
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...new Set(ids.map(Number))]));
  } catch {
    // ignore storage failures
  }
}
