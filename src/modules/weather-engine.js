// ── weather-engine.js ──────────────────────────────────────────────────────────
// Fetches weather data from Open-Meteo and normalizes it into a WeatherSignals
// object consumed by the care-rules-engine.
//
// Extensibility contract:
//   - WeatherSignals is an open object — new keys can be added without breaking
//     any existing consumer. The care-rules-engine reads only the keys it knows.
//   - To add a new signal (e.g. humidity, frost): add it to fetchWeatherSignals
//     and update the relevant rule in care-rules-engine.js. No other changes needed.
// ─────────────────────────────────────────────────────────────────────────────

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

let _cache = null; // { signals: WeatherSignals, fetchedAt: number, lat, lon }

/**
 * WeatherSignals shape (all values may be null if unavailable):
 * {
 *   forecast24hrRainMM:  number | null,  // total rain forecast over next 24h
 *   last24hrRainMM:      number | null,  // total rain fallen in past 24h
 *   todayHighF:          number | null,  // today's expected high temp in °F
 *   todayLowF:           number | null,  // today's expected low temp in °F
 *   currentTempF:        number | null,  // current temperature in °F
 *   // Future signals:
 *   // humidityPct:      number | null,
 *   // frostWarning:     boolean | null,
 * }
 */

/**
 * Returns a WeatherSignals object for the given lat/lon.
 * Caches results for 30 minutes to avoid hammering the API.
 *
 * @param {number} lat
 * @param {number} lon
 * @returns {Promise<WeatherSignals>}
 */
export async function fetchWeatherSignals(lat, lon) {
  if (_cache && isCacheValid(_cache, lat, lon)) {
    return _cache.signals;
  }

  try {
    const signals = await callOpenMeteo(lat, lon);
    _cache = { signals, fetchedAt: Date.now(), lat, lon };
    return signals;
  } catch (err) {
    console.warn('[weather-engine] Fetch failed, returning null signals:', err.message);
    return nullSignals();
  }
}

/**
 * Forces a fresh fetch, bypassing cache.
 */
export async function refreshWeatherSignals(lat, lon) {
  _cache = null;
  return fetchWeatherSignals(lat, lon);
}

/**
 * Returns cached signals if available, or null signals without fetching.
 * Useful for synchronous rendering before fetch completes.
 */
export function getCachedSignals() {
  return _cache?.signals || null;
}

// ── Internal ──────────────────────────────────────────────────────────────────

async function callOpenMeteo(lat, lon) {
  // Open-Meteo: free, no API key, provides hourly data
  // We fetch:
  //   - hourly precipitation (past + forecast)
  //   - hourly temperature_2m
  // Using timezone=auto so hours align with local time.
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lat);
  url.searchParams.set('longitude', lon);
  url.searchParams.set('hourly', 'precipitation,temperature_2m');
  url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_sum');
  url.searchParams.set('past_days', '1');
  url.searchParams.set('forecast_days', '2');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('temperature_unit', 'fahrenheit');
  url.searchParams.set('precipitation_unit', 'mm');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Open-Meteo responded ${res.status}`);
  const data = await res.json();

  return parseOpenMeteoResponse(data);
}

function parseOpenMeteoResponse(data) {
  const now = new Date();
  const nowHour = now.toISOString().slice(0, 13); // "2024-06-15T14"
  const todayStr = now.toISOString().slice(0, 10); // "2024-06-15"

  const hourlyTimes = data.hourly?.time || [];
  const hourlyPrecip = data.hourly?.precipitation || [];
  const hourlyTemp = data.hourly?.temperature_2m || [];

  // Last 24h rain: sum precipitation for the 24 hours before now
  const cutoff24hAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  let last24hrRainMM = 0;
  let forecast24hrRainMM = 0;
  let currentTempF = null;

  for (let i = 0; i < hourlyTimes.length; i++) {
    const t = new Date(hourlyTimes[i]);
    if (t >= cutoff24hAgo && t <= now) {
      last24hrRainMM += hourlyPrecip[i] || 0;
    }
    if (t > now && t <= new Date(now.getTime() + 24 * 60 * 60 * 1000)) {
      forecast24hrRainMM += hourlyPrecip[i] || 0;
    }
    // Current temp: closest hour to now
    const hourStr = hourlyTimes[i].slice(0, 13);
    if (hourStr === nowHour) {
      currentTempF = hourlyTemp[i] ?? null;
    }
  }

  // Today's high/low from daily summary
  const dailyTimes = data.daily?.time || [];
  const dailyHighs = data.daily?.temperature_2m_max || [];
  const dailyLows = data.daily?.temperature_2m_min || [];

  let todayHighF = null;
  let todayLowF = null;
  const todayIdx = dailyTimes.indexOf(todayStr);
  if (todayIdx !== -1) {
    todayHighF = dailyHighs[todayIdx] ?? null;
    todayLowF = dailyLows[todayIdx] ?? null;
  }

  return {
    forecast24hrRainMM: round1(forecast24hrRainMM),
    last24hrRainMM: round1(last24hrRainMM),
    todayHighF: todayHighF !== null ? round1(todayHighF) : null,
    todayLowF: todayLowF !== null ? round1(todayLowF) : null,
    currentTempF: currentTempF !== null ? round1(currentTempF) : null,
  };
}

function nullSignals() {
  return {
    forecast24hrRainMM: null,
    last24hrRainMM: null,
    todayHighF: null,
    todayLowF: null,
    currentTempF: null,
  };
}

function isCacheValid(cache, lat, lon) {
  if (!cache) return false;
  if (Date.now() - cache.fetchedAt > CACHE_TTL_MS) return false;
  if (Math.abs(cache.lat - lat) > 0.01 || Math.abs(cache.lon - lon) > 0.01) return false;
  return true;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

// ── Geocoding helpers ─────────────────────────────────────────────────────────

/**
 * Converts a US zip code to { lat, lon } using zippopotam.us (free, no key).
 * @param {string} zip
 * @returns {Promise<{ lat: number, lon: number }>}
 */
export async function zipToLatLon(zip) {
  const res = await fetch(`https://api.zippopotam.us/us/${zip}`);
  if (!res.ok) throw new Error(`Zip lookup failed: ${res.status}`);
  const data = await res.json();
  const place = data.places?.[0];
  if (!place) throw new Error('No location found for zip code');
  return {
    lat: parseFloat(place.latitude),
    lon: parseFloat(place.longitude),
    city: place['place name'],
    state: place['state abbreviation'],
  };
}

/**
 * Looks up USDA Plant Hardiness Zone for a US zip code.
 * Uses phzmapi.org (free, no key required).
 * @param {string} zip
 * @returns {Promise<{ zone: string, zoneName: string }>}
 */
export async function zipToHardinessZone(zip) {
  const res = await fetch(`https://phzmapi.org/${zip}.json`);
  if (!res.ok) throw new Error(`Zone lookup failed: ${res.status}`);
  const data = await res.json();
  const zone = data.zone; // e.g. "7b"
  return {
    zone,
    zoneName: `Zone ${zone}`,
  };
}

/**
 * Formats a WeatherSignals object for display (returns display strings).
 */
export function formatSignals(signals) {
  if (!signals) return null;
  return {
    todayHigh: signals.todayHighF !== null ? `${Math.round(signals.todayHighF)}°F` : '—',
    last24hrRain: signals.last24hrRainMM !== null ? `${signals.last24hrRainMM}mm` : '—',
    forecast24hrRain: signals.forecast24hrRainMM !== null ? `${signals.forecast24hrRainMM}mm` : '—',
    currentTemp: signals.currentTempF !== null ? `${Math.round(signals.currentTempF)}°F` : '—',
  };
}
