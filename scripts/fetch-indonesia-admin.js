#!/usr/bin/env node

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_MAPS_API_KEY =
  process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_MAPS_API_KEY;
let RATE_LIMIT_DELAY = Number(process.env.ADMIN_FETCH_DELAY_MS || 150); // ms between requests
let MAX_RETRIES = Number(process.env.ADMIN_FETCH_MAX_RETRIES || 3);

// Indonesian provinces with their standard codes and names
const PROVINCES_DATA = [
  { code: "ID-AC", name: "Aceh" },
  { code: "ID-SU", name: "Sumatera Utara" },
  { code: "ID-SB", name: "Sumatera Barat" },
  { code: "ID-RI", name: "Riau" },
  { code: "ID-JA", name: "Jambi" },
  { code: "ID-SS", name: "Sumatera Selatan" },
  { code: "ID-BE", name: "Bengkulu" },
  { code: "ID-LA", name: "Lampung" },
  { code: "ID-BB", name: "Kepulauan Bangka Belitung" },
  { code: "ID-KR", name: "Kepulauan Riau" },
  { code: "ID-JK", name: "DKI Jakarta" },
  { code: "ID-JB", name: "Jawa Barat" },
  { code: "ID-JT", name: "Jawa Tengah" },
  { code: "ID-YO", name: "DI Yogyakarta" },
  { code: "ID-JI", name: "Jawa Timur" },
  { code: "ID-BT", name: "Banten" },
  { code: "ID-BA", name: "Bali" },
  { code: "ID-NB", name: "Nusa Tenggara Barat" },
  { code: "ID-NT", name: "Nusa Tenggara Timur" },
  { code: "ID-KB", name: "Kalimantan Barat" },
  { code: "ID-KT", name: "Kalimantan Tengah" },
  { code: "ID-KS", name: "Kalimantan Selatan" },
  { code: "ID-KI", name: "Kalimantan Timur" },
  { code: "ID-KU", name: "Kalimantan Utara" },
  { code: "ID-SA", name: "Sulawesi Utara" },
  { code: "ID-ST", name: "Sulawesi Tengah" },
  { code: "ID-SN", name: "Sulawesi Selatan" },
  { code: "ID-SG", name: "Sulawesi Tenggara" },
  { code: "ID-GO", name: "Gorontalo" },
  { code: "ID-SR", name: "Sulawesi Barat" },
  { code: "ID-MA", name: "Maluku" },
  { code: "ID-MU", name: "Maluku Utara" },
  { code: "ID-PA", name: "Papua" },
  { code: "ID-PB", name: "Papua Barat" },
  { code: "ID-PS", name: "Papua Selatan" },
  { code: "ID-PT", name: "Papua Tengah" },
  { code: "ID-PP", name: "Papua Pegunungan" },
  { code: "ID-PD", name: "Papua Barat Daya" },
];

async function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function geocodeLocation(query, retries = 0) {
  if (!GOOGLE_MAPS_API_KEY) {
    throw new Error(
      "Google Maps API key not found. Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY or GOOGLE_MAPS_API_KEY in .env"
    );
  }

  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
    query
  )}&region=ID&key=${GOOGLE_MAPS_API_KEY}`;

  try {
    console.log(`Geocoding: ${query}`);
    const response = await fetch(url);
    const data = await response.json();

    if (data.status === "OVER_QUERY_LIMIT" && retries < MAX_RETRIES) {
      console.log(`Rate limited, retrying in ${(retries + 1) * 1000}ms...`);
      await delay((retries + 1) * 1000);
      return geocodeLocation(query, retries + 1);
    }

    if (data.status !== "OK" || !data.results || data.results.length === 0) {
      console.warn(`Geocoding failed for "${query}": ${data.status}`);
      return null;
    }

    const result = data.results[0];
    const location = result.geometry.location;

    return {
      lat: location.lat,
      lng: location.lng,
      formatted_address: result.formatted_address,
    };
  } catch (error) {
    console.error(`Error geocoding "${query}":`, error.message);
    if (retries < MAX_RETRIES) {
      await delay((retries + 1) * 1000);
      return geocodeLocation(query, retries + 1);
    }
    return null;
  }
}

async function fetchProvinceData() {
  console.log("Fetching province data...");
  const provinces = [];

  for (const province of PROVINCES_DATA) {
    const query = `${province.name}, Indonesia`;
    const geocode = await geocodeLocation(query);

    if (geocode) {
      provinces.push({
        id: province.code,
        name: province.name,
        centroid: {
          lat: geocode.lat,
          lng: geocode.lng,
        },
      });
      console.log(`✓ ${province.name}: ${geocode.lat}, ${geocode.lng}`);
    } else {
      console.error(`✗ Failed to geocode ${province.name}`);
      // Add fallback coordinates for critical provinces
      const fallbacks = {
        "ID-JK": { lat: -6.2, lng: 106.816666 },
        "ID-JB": { lat: -6.889836, lng: 107.640471 },
        "ID-JT": { lat: -7.150975, lng: 110.140259 },
        "ID-JI": { lat: -7.536063, lng: 112.238402 },
        "ID-SU": { lat: 2.115355, lng: 99.545097 },
      };

      if (fallbacks[province.code]) {
        provinces.push({
          id: province.code,
          name: province.name,
          centroid: fallbacks[province.code],
        });
        console.log(`✓ ${province.name}: Using fallback coordinates`);
      }
    }

    await delay(RATE_LIMIT_DELAY);
  }

  return provinces;
}

// Map Kemendagri province_id (numeric string) to ISO codes and official names
const KEMENDAGRI_TO_ISO = {
  11: { iso: "ID-AC", name: "Aceh" },
  12: { iso: "ID-SU", name: "Sumatera Utara" },
  13: { iso: "ID-SB", name: "Sumatera Barat" },
  14: { iso: "ID-RI", name: "Riau" },
  15: { iso: "ID-JA", name: "Jambi" },
  16: { iso: "ID-SS", name: "Sumatera Selatan" },
  17: { iso: "ID-BE", name: "Bengkulu" },
  18: { iso: "ID-LA", name: "Lampung" },
  19: { iso: "ID-BB", name: "Kepulauan Bangka Belitung" },
  21: { iso: "ID-KR", name: "Kepulauan Riau" },
  31: { iso: "ID-JK", name: "DKI Jakarta" },
  32: { iso: "ID-JB", name: "Jawa Barat" },
  33: { iso: "ID-JT", name: "Jawa Tengah" },
  34: { iso: "ID-YO", name: "DI Yogyakarta" },
  35: { iso: "ID-JI", name: "Jawa Timur" },
  36: { iso: "ID-BT", name: "Banten" },
  51: { iso: "ID-BA", name: "Bali" },
  52: { iso: "ID-NB", name: "Nusa Tenggara Barat" },
  53: { iso: "ID-NT", name: "Nusa Tenggara Timur" },
  61: { iso: "ID-KB", name: "Kalimantan Barat" },
  62: { iso: "ID-KT", name: "Kalimantan Tengah" },
  63: { iso: "ID-KS", name: "Kalimantan Selatan" },
  64: { iso: "ID-KI", name: "Kalimantan Timur" },
  65: { iso: "ID-KU", name: "Kalimantan Utara" },
  71: { iso: "ID-SA", name: "Sulawesi Utara" },
  72: { iso: "ID-ST", name: "Sulawesi Tengah" },
  73: { iso: "ID-SN", name: "Sulawesi Selatan" },
  74: { iso: "ID-SG", name: "Sulawesi Tenggara" },
  75: { iso: "ID-GO", name: "Gorontalo" },
  76: { iso: "ID-SR", name: "Sulawesi Barat" },
  81: { iso: "ID-MA", name: "Maluku" },
  82: { iso: "ID-MU", name: "Maluku Utara" },
  91: { iso: "ID-PA", name: "Papua" },
  92: { iso: "ID-PB", name: "Papua Barat" },
  93: { iso: "ID-PS", name: "Papua Selatan" },
  94: { iso: "ID-PT", name: "Papua Tengah" },
  95: { iso: "ID-PP", name: "Papua Pegunungan" },
  96: { iso: "ID-PD", name: "Papua Barat Daya" },
};
// Build quick lookup of ISO by normalized province name
function normalizeProvinceName(s) {
  return String(s || "")
    .toUpperCase()
    .replace(/\./g, "")
    .replace(/DAERAH ISTIMEWA\s+YOGYAKARTA/, "DI YOGYAKARTA")
    .replace(/\s+/g, " ")
    .trim();
}
const ISO_BY_NAME = Object.fromEntries(
  PROVINCES_DATA.map((p) => [normalizeProvinceName(p.name), p.code])
);

async function fetchRegenciesListFromEmsifa() {
  const provUrl =
    "https://www.emsifa.com/api-wilayah-indonesia/api/provinces.json";
  console.log("Fetching provinces (emsifa)...", provUrl);
  const provRes = await fetch(provUrl, {
    headers: { "User-Agent": "sintesa-admin-fetch/1.0" },
  });
  if (!provRes.ok) throw new Error(`${provRes.status} ${provRes.statusText}`);
  const provinces = await provRes.json(); // [{id,name}]

  const out = [];
  for (const p of provinces) {
    const regUrl = `https://www.emsifa.com/api-wilayah-indonesia/api/regencies/${p.id}.json`;
    console.log("Fetching regencies (emsifa)...", regUrl);
    const regRes = await fetch(regUrl, {
      headers: { "User-Agent": "sintesa-admin-fetch/1.0" },
    });
    if (!regRes.ok) {
      console.warn(
        "Failed regencies for",
        p.name,
        regRes.status,
        regRes.statusText
      );
      continue;
    }
    const regs = await regRes.json(); // [{id, province_id, name}]
    for (const r of regs) {
      out.push({
        id: String(r.id),
        province_id: String(r.province_id),
        name: String(r.name),
        province_name: String(p.name),
      });
    }
    await delay(100);
  }
  return out;
}

async function fetchRegenciesList() {
  // Try multiple sources for resiliency
  const sources = [
    {
      url: "https://raw.githubusercontent.com/cahyadsn/wilayah-indonesia/master/lib/regencies.json",
      normalize: (data) => data, // already {id, province_id, name}
    },
    {
      url: "https://raw.githubusercontent.com/ibnux/data-indonesia/master/kabupaten.json",
      normalize: (data) =>
        data.map((x) => ({
          id: String(
            x.id || x.id_kabupaten || x.kode || x.kode_kabupaten || x.kabid
          ),
          province_id: String(
            x.id_provinsi || x.provinsi_id || x.id_prov || x.kode_provinsi
          ),
          name: String(x.name || x.kabupaten || x.nama || x.namakabupaten),
        })),
    },
  ];

  let lastError = null;
  for (const src of sources) {
    try {
      console.log("Fetching regencies list...", src.url);
      const res = await fetch(src.url, {
        headers: { "User-Agent": "sintesa-admin-fetch/1.0" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const raw = await res.json();
      const normalized = src.normalize(raw);
      if (Array.isArray(normalized) && normalized.length > 0) return normalized;
    } catch (e) {
      console.warn("Regencies source failed:", e.message);
      lastError = e;
    }
  }
  // Fallback to emsifa API if both sources fail
  try {
    const emsifa = await fetchRegenciesListFromEmsifa();
    if (Array.isArray(emsifa) && emsifa.length > 0) return emsifa;
  } catch (e) {
    console.warn("Emsifa fallback failed:", e.message);
    lastError = e;
  }
  throw new Error(
    `Failed to fetch regencies list from all sources: ${
      lastError?.message || "unknown"
    }`
  );
}

function normalizeRegencyName(raw) {
  // Convert dataset names like 'KAB. BOGOR' or 'KOTA BANDUNG' to 'Kabupaten Bogor' / 'Kota Bandung'
  const s = raw.trim().toUpperCase();
  if (s.startsWith("KAB. "))
    return (
      "Kabupaten " +
      s
        .slice(5)
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    );
  if (s.startsWith("KOTA "))
    return (
      "Kota " +
      s
        .slice(5)
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    );
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

async function fetchRegencyCentroid(name, provinceName) {
  const query = `${name}, ${provinceName}, Indonesia`;
  const geo = await geocodeLocation(query);
  if (!geo) return null;
  return { lat: geo.lat, lng: geo.lng };
}

async function fetchAllRegencies() {
  console.log("Resolving regency centroids via Geocoding...");
  const regenciesSource = await fetchRegenciesList();

  const results = [];
  for (const item of regenciesSource) {
    const provMap = KEMENDAGRI_TO_ISO[item.province_id];
    if (!provMap) {
      console.warn(
        `Unknown province_id ${item.province_id} for regency ${item.name}, skipping`
      );
      continue;
    }
    const niceName = normalizeRegencyName(item.name);
    const centroid = await fetchRegencyCentroid(niceName, provMap.name);
    if (centroid) {
      results.push({
        id: item.id,
        provinceId: provMap.iso,
        name: niceName,
        centroid,
      });
      console.log(`✓ ${niceName} (${provMap.iso})`);
    } else {
      console.warn(`✗ Failed centroid for ${niceName}`);
    }
    await delay(RATE_LIMIT_DELAY);
  }
  return results;
}

async function writeOutput(provinces, regencies, outDir) {
  const provincesPath = path.join(outDir, "provinces.json");
  const regenciesPath = path.join(outDir, "regencies.json");
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    provincesPath,
    JSON.stringify(provinces, null, 2),
    "utf-8"
  );
  await fs.writeFile(
    regenciesPath,
    JSON.stringify(regencies, null, 2),
    "utf-8"
  );
  console.log(`Wrote ${provinces.length} provinces -> ${provincesPath}`);
  console.log(`Wrote ${regencies.length} regencies -> ${regenciesPath}`);
}

function parseArgs(argv) {
  const args = {
    outDir: path.join(process.cwd(), "src", "data", "indonesia"),
    provincesOnly: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) {
      args.outDir = path.resolve(argv[++i]);
    } else if (a === "--delay" && argv[i + 1]) {
      RATE_LIMIT_DELAY = Number(argv[++i]) || RATE_LIMIT_DELAY;
    } else if (a === "--retries" && argv[i + 1]) {
      MAX_RETRIES = Number(argv[++i]) || MAX_RETRIES;
    } else if (a === "--provinces-only") {
      args.provincesOnly = true;
    }
  }
  return args;
}

async function writeProvinces(provinces, outDir) {
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    path.join(outDir, "provinces.json"),
    JSON.stringify(provinces, null, 2),
    "utf-8"
  );
  console.log(`Wrote ${provinces.length} provinces to ${outDir}`);
}

async function main() {
  try {
    const { outDir, provincesOnly } = parseArgs(process.argv);
    console.log("[AdminFetch] Starting…");
    console.log(`[AdminFetch] Output directory: ${outDir}`);
    console.log(
      `[AdminFetch] Rate delay: ${RATE_LIMIT_DELAY}ms, Max retries: ${MAX_RETRIES}`
    );
    const provinces = await fetchProvinceData();
    await writeProvinces(provinces, outDir);
    if (provincesOnly) {
      console.log("[AdminFetch] Provinces-only flag set; skipping regencies.");
      console.log("[AdminFetch] Done.");
      return;
    }
    const regencies = await fetchAllRegencies();
    await writeOutput(provinces, regencies, outDir);
    console.log("[AdminFetch] Done.");
  } catch (err) {
    console.error("[AdminFetch] Fetch failed:", err.message);
    process.exit(1);
  }
}

// Always run when invoked as a script
main();
