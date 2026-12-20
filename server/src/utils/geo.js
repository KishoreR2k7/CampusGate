const EARTH_RADIUS_KM = 6371;

/**
 * Great-circle haversine distance in kilometers between two lat/lng coordinates.
 */
export function haversine(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (Number(deg) * Math.PI) / 180;
  const dLat = toRad(Number(lat2) - Number(lat1));
  const dLng = toRad(Number(lng2) - Number(lng1));
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

/**
 * Groups restaurants into clusters where every pair in a cluster is within maxKm (default 1.5 km).
 * Uses complete-linkage greedy grouping so any restaurants sharing a clusterId are combo-compatible.
 */
export function clusterByDistance(restaurants, maxKm = 1.5) {
  const clusters = [];

  for (const r of restaurants) {
    const lat = Number(r.lat ?? r.latitude);
    const lng = Number(r.lng ?? r.longitude);

    let placedCluster = null;
    let bestAvgDist = Infinity;

    for (const cluster of clusters) {
      let allWithin = true;
      let distSum = 0;
      for (const member of cluster.restaurants) {
        const d = haversine(lat, lng, member.lat, member.lng);
        if (d > maxKm) {
          allWithin = false;
          break;
        }
        distSum += d;
      }
      if (allWithin) {
        const avg = distSum / cluster.restaurants.length;
        if (avg < bestAvgDist) {
          bestAvgDist = avg;
          placedCluster = cluster;
        }
      }
    }

    if (placedCluster) {
      placedCluster.restaurants.push({ ...r, lat, lng });
    } else {
      clusters.push({
        clusterId: `cluster-${clusters.length + 1}`,
        restaurants: [{ ...r, lat, lng }],
      });
    }
  }

  return clusters.map((c) => ({
    ...c,
    restaurants: c.restaurants.map((item) => ({
      ...item,
      clusterId: c.clusterId,
    })),
  }));
}
