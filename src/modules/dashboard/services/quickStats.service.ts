import logger from "../../../config/logger.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import { getKanwilFilter } from "./helpers/kanwilWhere.js";

const DEFAULT_YEAR = "2026";

export async function fetchQuickStats(kanwil?: string | null, year: string = DEFAULT_YEAR) {
  // Build WHERE clause for kanwil filtering
  let whereClause = "WHERE kddept <> '999'";
  whereClause += getKanwilFilter(kanwil);

  const jumlahDipaQuery = `
    SELECT COUNT(DISTINCT kdsatker) as count
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
  `;

  const paguApbnQuery = `
    SELECT COALESCE(SUM(pagu_apbn), 0) as total
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
  `;

  const paguDipaQuery = `
    SELECT COALESCE(SUM(pagu_dipa), 0) as total
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
  `;

  const realisasiQuery = `
    SELECT COALESCE(SUM(real1 + real2 + real3 + real4 + real5 + real6 + real7 + real8 + real9 + real10 + real11 + real12), 0) as total
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
  `;

  const blokirQuery = `
    SELECT COALESCE(SUM(blokir), 0) as total
    FROM monev${year}.pagu_real_detail_harian_dipa_apbn_${year}
    ${whereClause}
  `;

  logger.info(`Executing monev${year} database queries...`);

  const [jumlahDipaResult]: any = await sequelizeMonev.query(jumlahDipaQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Jumlah DIPA query result: ${JSON.stringify(jumlahDipaResult)}`);

  const [paguApbnResult]: any = await sequelizeMonev.query(paguApbnQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Pagu APBN query result: ${JSON.stringify(paguApbnResult)}`);

  const [paguDipaResult]: any = await sequelizeMonev.query(paguDipaQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Pagu DIPA query result: ${JSON.stringify(paguDipaResult)}`);

  const [realisasiResult]: any = await sequelizeMonev.query(realisasiQuery, {
    type: QueryTypes.SELECT,
  });
  logger.info(`Realisasi query result: ${JSON.stringify(realisasiResult)}`);

  const [blokirResult]: any = await sequelizeMonev.query(blokirQuery, { type: QueryTypes.SELECT });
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
