import { test } from "node:test";
import assert from "node:assert/strict";
import { searchCities, forecast, condition } from "../src/weather.ts";

test("city search encodes input and weather requests use coordinates only", async () => {
  const [city] = await searchCities("合肥 &x", async (url) => {
    assert.equal(new URL(url).searchParams.get("name"), "合肥 &x");
    return { results: [{ name: "合肥", admin1: "安徽", latitude: 31.8, longitude: 117.2 }] };
  });
  const w = await forecast(city, async (url) => {
    assert.equal(new URL(url).searchParams.get("latitude"), "31.8");
    return {
      current: { temperature_2m: 0, weather_code: 0, is_day: 0 },
      daily: { temperature_2m_max: [3.6], temperature_2m_min: [-4] },
    };
  });
  assert.equal(w.high, 4);
  assert.deepEqual(condition(w), ["moon", "晴"]);
  await assert.rejects(() =>
    forecast(city, async () => ({
      current: {},
      daily: { temperature_2m_max: [], temperature_2m_min: [] },
    })),
  );
});
