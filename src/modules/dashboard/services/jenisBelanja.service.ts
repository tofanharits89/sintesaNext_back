import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import { getKanwilFilter } from "./helpers/kanwilWhere.js";

const DEFAULT_YEAR = "2026";

export async function fetchRealisasiPerJenisBelanja(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  let whereClause = "WHERE kddept <> '999' and (LEFT(kdakun, 2)) IN ('51','52','53','57')";
  whereClause += getKanwilFilter(kanwil);

  const realisasiPerJenisBelanjaQuery = `
    SELECT
      (LEFT(kdakun, 2)) AS jenis_belanja,
      sum(pagu_dipa) AS pagu_dipa,
      sum(real1+real2+real3+real4+real5+real6+real7+real8+real9+real10+real11+real12) AS realisasi
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
    GROUP BY (LEFT(kdakun, 2))
    ORDER BY (LEFT(kdakun, 2)) ASC
  `;

  const results: any[] = await sequelizeMonev.query(realisasiPerJenisBelanjaQuery, {
    type: QueryTypes.SELECT,
  });

  const jenisBelanjaLabels: Record<string | number, string> = {
    51: "51 - Pegawai",
    52: "52 - Barang",
    53: "53 - Modal",
    57: "57 - Bansos",
  };

  const chartData = results.map((item: any) => ({
    jenis_belanja: (item as any).jenis_belanja,
    label: jenisBelanjaLabels[(item as any).jenis_belanja] || `Jenis ${(item as any).jenis_belanja}`,
    pagu_dipa: parseFloat((item as any).pagu_dipa) || 0,
    realisasi: parseFloat((item as any).realisasi) || 0,
  }));

  const formattedData = {
    categories: chartData.map((item) => item.label),
    series: [
      { name: "Pagu DIPA", data: chartData.map((item) => item.pagu_dipa) },
      { name: "Realisasi", data: chartData.map((item) => item.realisasi) },
    ],
    raw: chartData,
  };

  return formattedData;
}

export async function fetchTrenRealisasiBulananPerJenisBelanja(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  let whereClause = "WHERE a.kddept <> '999' AND LEFT(kdakun, 2) IN ('51', '52', '53', '57')";
  whereClause += getKanwilFilter(kanwil, 'a');

  const trenRealisasiBulananQuery = `
    SELECT
      LEFT(kdakun, 2) as jenis_belanja,
      sum(real1) AS jan,
      sum(real2) AS feb,
      sum(real3) AS mar,
      sum(real4) AS apr,
      sum(real5) AS mei,
      sum(real6) AS jun,
      sum(real7) AS jul,
      sum(real8) AS agt,
      sum(real9) AS sep,
      sum(real10) AS okt,
      sum(real11) AS nov,
      sum(real12) AS des
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year} a
    ${whereClause}
    GROUP BY LEFT(kdakun, 2)
    ORDER BY LEFT(kdakun, 2) ASC
  `;

  const results: any[] = await sequelizeMonev.query(trenRealisasiBulananQuery, {
    type: QueryTypes.SELECT,
  });

  const jenisBelanjaLabels: Record<string | number, string> = {
    51: "51 - Pegawai",
    52: "52 - Barang",
    53: "53 - Modal",
    57: "57 - Bansos",
  };

  const chartData = results.map((item: any) => ({
    jenis_belanja: (item as any).jenis_belanja,
    label: jenisBelanjaLabels[(item as any).jenis_belanja] || `Jenis ${(item as any).jenis_belanja}`,
    jan: parseFloat((item as any).jan) || 0,
    feb: parseFloat((item as any).feb) || 0,
    mar: parseFloat((item as any).mar) || 0,
    apr: parseFloat((item as any).apr) || 0,
    mei: parseFloat((item as any).mei) || 0,
    jun: parseFloat((item as any).jun) || 0,
    jul: parseFloat((item as any).jul) || 0,
    agt: parseFloat((item as any).agt) || 0,
    sep: parseFloat((item as any).sep) || 0,
    okt: parseFloat((item as any).okt) || 0,
    nov: parseFloat((item as any).nov) || 0,
    des: parseFloat((item as any).des) || 0,
  }));

  const formattedData = {
    categories: [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "Mei",
      "Jun",
      "Jul",
      "Agt",
      "Sep",
      "Okt",
      "Nov",
      "Des",
    ],
    series: chartData.map((item) => ({
      name: item.label,
      data: [
        item.jan,
        item.feb,
        item.mar,
        item.apr,
        item.mei,
        item.jun,
        item.jul,
        item.agt,
        item.sep,
        item.okt,
        item.nov,
        item.des,
      ],
    })),
    raw: chartData,
  };

  return formattedData;
}
