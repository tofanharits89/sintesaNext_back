#!/usr/bin/env node

const fs = require("fs/promises");
const path = require("path");

async function main() {
  const root = process.cwd();
  const srcPath = path.join(root, "src", "data", "wilayah_level_1_2.json");
  const outDir = path.join(root, "src", "data", "indonesia");

  const raw = await fs.readFile(srcPath, "utf-8");
  const data = JSON.parse(raw);

  const provincesMap = new Map();
  const regencies = [];

  for (const item of data) {
    const kode = String(item.kode);
    const nama = String(item.nama);
    const lat = Number(item.lat);
    const lng = Number(item.lng);

    if (kode.includes(".")) {
      // Regency/City: use kode as id, provinceId is part before '.'
      const provCode = kode.split(".")[0];
      regencies.push({
        id: kode,
        provinceId: provCode,
        name: nama,
        centroid: { lat, lng },
      });
    } else {
      // Province: ensure unique by kode
      if (!provincesMap.has(kode)) {
        provincesMap.set(kode, {
          id: kode,
          name: nama,
          centroid: { lat, lng },
        });
      }
    }
  }

  // Sort for consistency (by id)
  const provinces = Array.from(provincesMap.values()).sort((a, b) =>
    a.id.localeCompare(b.id, "en", { numeric: true }),
  );
  regencies.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    path.join(outDir, "provinces.json"),
    JSON.stringify(provinces, null, 2),
    "utf-8",
  );
  await fs.writeFile(
    path.join(outDir, "regencies.json"),
    JSON.stringify(regencies, null, 2),
    "utf-8",
  );

  console.log(`Wrote ${provinces.length} provinces and ${regencies.length} regencies to ${outDir}`);
}

main().catch((err) => {
  console.error("Transform failed:", err);
  process.exit(1);
});
