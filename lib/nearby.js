// Real nearby places from OpenStreetMap (free, no key). No ratings exist in this data.
const FILTERS = {
  doctors: '["amenity"~"^(doctors|clinic)$"]',
  dentists: '["amenity"="dentist"]',
  hospitals: '["amenity"="hospital"]',
  pharmacies: '["amenity"="pharmacy"]',
  schools: '["amenity"="school"]',
  colleges: '["amenity"~"^(college|university)$"]',
};
const HOSTS = ["overpass-api.de/api", "overpass.private.coffee/api", "overpass.kumi.systems/api"];
const cache = new Map();
export const KINDS = Object.keys(FILTERS);

const km = (a, b, c, d) => {
  const r = Math.PI / 180, h = Math.sin(((c - a) * r) / 2) ** 2 +
    Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

const clean = (v) => String(v).replace(/[\r\n|]+/g, " ").slice(0, 80);

export async function nearby(kind, { lat, lon }, speciality) {
  if (!FILTERS[kind]) return "Unknown kind.";
  // speciality is model-supplied: allow letters/spaces only before it goes into the query
  const sp = /^[a-z ]{3,30}$/i.test(speciality || "")
    ? `["healthcare:speciality"~"${speciality.trim().replace(/ /g, "_")}",i]`
    : "";
  const q = `[out:json][timeout:10];nwr${FILTERS[kind]}${sp}["name"](around:5000,${lat},${lon});out center tags 60;`;
  try {
    const key = `${kind}|${lat}|${lon}|${sp}`;
    let elements = cache.get(key)?.v;
    for (let attempt = 0; !elements && attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500));
      // first server to answer wins; the rest are slow or flaky
      elements = await Promise.any(
        HOSTS.map(async (host) => {
          const res = await fetch(`https://${host}/interpreter`, {
            method: "POST",
            body: "data=" + encodeURIComponent(q),
            headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "arogya-vidya-vani-health-education-app" },
            signal: AbortSignal.timeout(9000),
          });
          if (!res.ok) throw new Error(String(res.status));
          return (await res.json()).elements;
        })
      ).catch(() => undefined);
    }
    if (elements) cache.set(key, { v: elements }); // shortcut: per-instance, unbounded-ish; fine at this scale
    if (!elements) throw new Error("overpass unavailable");
    const rows = elements
      .map((e) => {
        const [la, lo] = [e.lat ?? e.center?.lat, e.lon ?? e.center?.lon];
        const t = e.tags;
        return {
          d: km(lat, lon, la, lo),
          line: [
            clean(t.name),
            (t["healthcare:speciality"] || t.speciality || t.operator) && clean(t["healthcare:speciality"] || t.speciality || t.operator),
            t.opening_hours && `hours ${clean(t.opening_hours)}`,
            (t.phone || t["contact:phone"]) && `tel ${clean(t.phone || t["contact:phone"])}`,
            `map https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(t.name)}%20${la},${lo}`,
          ].filter(Boolean),
        };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
      .map((r) => `${r.line[0]} (${r.d.toFixed(1)} km) | ${r.line.slice(1).join(" | ")}`);
    if (!rows.length && sp) {
      const general = await nearby(kind, { lat, lon });
      return `No listing is tagged with that speciality. General ${kind} instead (ask them or check reviews):\n${general}`;
    }
    return rows.length ? rows.join("\n") : "No listings found within 5 km.";
  } catch {
    return "Nearby search is temporarily unavailable.";
  }
}
