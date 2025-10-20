import logger from "../../../config/logger.js";
import sequelizeMonev2025 from "../../../config/sequelizeMonev2025.js";
import { QueryTypes } from "sequelize";
import { getKanwilFilter } from "./helpers/kanwilWhere.js";

export async function fetchQuickStats(kanwil?: string | null) {
  // Build WHERE clause for kanwil filtering
  let whereClause = "WHERE kddept <> '999'";
  whereClause += getKanwilFilter(kanwil);

  const jumlahDipaQuery = `
    SELECT COUNT(DISTINCT kdsatker) as count
    FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
    ${whereClause}
  `;

  const paguApbnQuery = `
    SELECT COALESCE(SUM(pagu_apbn), 0) as total
    FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
    ${whereClause}
  `;

  const paguDipaQuery = `
    SELECT COALESCE(SUM(pagu_dipa), 0) as total
    FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
    ${whereClause}
  `;

  const realisasiQuery = `
    SELECT COALESCE(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12), 0) as total
    FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
    ${whereClause}
  `;

  const blokirQuery = `
    SELECT COALESCE(SUM(blokir), 0) as total
    FROM monev2025.pagu_real_detail_harian_dipa_apbn_2025
    ${whereClause}
  `;

  logger.info("Executing monev2025 database queries...");

  const [jumlahDipaResult]: any = await sequelizeMonev2025.query(jumlahDipaQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Jumlah DIPA query result: ${JSON.stringify(jumlahDipaResult)}`);

  const [paguApbnResult]: any = await sequelizeMonev2025.query(paguApbnQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Pagu APBN query result: ${JSON.stringify(paguApbnResult)}`);

  const [paguDipaResult]: any = await sequelizeMonev2025.query(paguDipaQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Pagu DIPA query result: ${JSON.stringify(paguDipaResult)}`);

  const [realisasiResult]: any = await sequelizeMonev2025.query(realisasiQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Realisasi query result: ${JSON.stringify(realisasiResult)}`);

  const [blokirResult]: any = await sequelizeMonev2025.query(blokirQuery, { type: QueryTypes.SELECT });
  logger.info(`Blokir query result: ${JSON.stringify(blokirResult)}`);

  const paguDipa = parseInt(paguDipaResult.total) || 0;
  const realisasi = parseInt(realisasiResult.total) || 0;
  const blokir = parseInt(blokirResult.total) || 0;
  const sisaPaguDipa = paguDipa - realisasi - blokir;

  const quickStats = {
    jumlahDipa: parseInt(jumlahDipaResult.count) || 0,
    paguApbn: parseInt(paguApbnResult.total) || 0,
    paguDipa: paguDipa,
    realisasi: realisasi,
    blokir: blokir,
    sisaPaguDipa: sisaPaguDipa,
  };

  logger.info(`Dashboard quick stats result: ${JSON.stringify(quickStats)}`);

  return quickStats;
}
