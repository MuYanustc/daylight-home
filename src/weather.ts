import type { City } from "./model.ts";
export interface Forecast {
  location: string;
  at: number;
  current: number;
  low: number;
  high: number;
  code: number;
  night: boolean;
}
export const locationKey = (c: City) => c.lat + "," + c.lon;
type GetJson = (url: string) => Promise<any>;
export async function searchCities(q: string, get: GetJson): Promise<City[]> {
  const json = await get(
    "https://geocoding-api.open-meteo.com/v1/search?language=zh&count=6&name=" +
      encodeURIComponent(q.trim()),
  );
  if (!Array.isArray(json.results)) return [];
  return json.results
    .filter((r: any) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r: any) => ({
      name: [...new Set([r.name, r.admin1, r.country].filter(Boolean))].join(" · "),
      lat: r.latitude,
      lon: r.longitude,
    }));
}
export async function forecast(city: City, get: GetJson): Promise<Forecast> {
  const json = await get(
    "https://api.open-meteo.com/v1/forecast?latitude=" +
      city.lat +
      "&longitude=" +
      city.lon +
      "&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto",
  );
  const { temperature_2m: temp, weather_code: code, is_day } = json.current;
  const low = json.daily.temperature_2m_min[0],
    high = json.daily.temperature_2m_max[0];
  if (![temp, low, high, code].every(Number.isFinite)) throw Error("天气数据不完整");
  return {
    location: locationKey(city),
    at: Date.now(),
    current: Math.round(temp),
    low: Math.round(low),
    high: Math.round(high),
    code,
    night: is_day === 0,
  };
}
export function condition(w: Forecast) {
  const c = w.code;
  if (c === 0) return [w.night ? "moon" : "sun", "晴"];
  if (c === 1 || c === 2) return [w.night ? "cloud-moon" : "cloud-sun", "多云"];
  if (c === 3) return ["cloud", "阴"];
  if (c === 45 || c === 48) return ["cloud-fog", "雾"];
  if (c >= 95) return ["cloud-lightning", "雷雨"];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ["cloud-snow", "雪"];
  return ["cloud-rain", "雨"];
}
