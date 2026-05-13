import logger from "../../../config/logger.js";
import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";

export type ProgramType = "prioritas" | "strategis";

export async function fetchProgramData(programType: ProgramType, year: string, kanwil?: string) {
  const isStrategis = programType === "strategis";

  const whereClause = kanwil && kanwil !== "semua" ? "WHERE a.kdkanwil = :kanwil" : "";

  const query = isStrategis
    ? `
      SELECT
        z.*,
        b.sat,
        b.vol,
        b.realfisik1, b.persen1,
        b.realfisik2, b.persen2,
        b.realfisik3, b.persen3,
        b.realfisik4, b.persen4,
        b.realfisik5, b.persen5,
        b.realfisik6, b.persen6,
        b.realfisik7, b.persen7,
        b.realfisik8, b.persen8,
        b.realfisik9, b.persen9,
        b.realfisik10, b.persen10,
        b.realfisik11, b.persen11,
        b.realfisik12, b.persen12
      FROM (
        SELECT
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdprogis, a.nmprogis,
          SUM(a.pagu) AS pagu,
          SUM(a.real1) AS real1,
          SUM(a.real2) AS real2,
          SUM(a.real3) AS real3,
          SUM(a.real4) AS real4,
          SUM(a.real5) AS real5,
          SUM(a.real6) AS real6,
          SUM(a.real7) AS real7,
          SUM(a.real8) AS real8,
          SUM(a.real9) AS real9,
          SUM(a.real10) AS real10,
          SUM(a.real11) AS real11,
          SUM(a.real12) AS real12,
          SUM(a.blokir) AS blokir
        FROM monev${year}.smry_program_strategis_${year} a
        ${whereClause}
        GROUP BY
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdprogis, a.nmprogis
      ) z
      LEFT JOIN monev${year}.pagu_output_${year}_new b ON z.kdsatker = b.kdsatker
        AND z.kdprogram = b.kdprogram
        AND z.kdgiat = b.kdgiat
        AND z.kdoutput = b.kdoutput
        AND z.kdsoutput = b.kdsoutput
      ORDER BY
        z.kdprogis,
        z.kdprogram,
        z.kdgiat,
        z.kdoutput,
        z.kdsoutput
    `
    : `
      SELECT 
        z.*,
        b.sat,
        b.vol,
        b.realfisik1, b.persen1,
        b.realfisik2, b.persen2,
        b.realfisik3, b.persen3,
        b.realfisik4, b.persen4,
        b.realfisik5, b.persen5,
        b.realfisik6, b.persen6,
        b.realfisik7, b.persen7,
        b.realfisik8, b.persen8,
        b.realfisik9, b.persen9,
        b.realfisik10, b.persen10,
        b.realfisik11, b.persen11,
        b.realfisik12, b.persen12
      FROM (
        SELECT 
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdpriopres, a.nmpriopres,
          SUM(a.pagu) AS pagu,
          SUM(a.real1) AS real1,
          SUM(a.real2) AS real2,
          SUM(a.real3) AS real3,
          SUM(a.real4) AS real4,
          SUM(a.real5) AS real5,
          SUM(a.real6) AS real6,
          SUM(a.real7) AS real7,
          SUM(a.real8) AS real8,
          SUM(a.real9) AS real9,
          SUM(a.real10) AS real10,
          SUM(a.real11) AS real11,
          SUM(a.real12) AS real12,
          SUM(a.blokir) AS blokir
        FROM monev${year}.smry_prioritas_presiden_${year} a
        ${whereClause}
        GROUP BY 
          a.kddept, a.nmdept,
          a.kdunit, a.nmunit,
          a.kdsatker, a.nmsatker,
          a.kddekon, a.nmdekon,
          a.kdprogram, a.nmprogram,
          a.kdgiat, a.nmgiat,
          a.kdoutput, a.nmoutput,
          a.kdsoutput, a.ursoutput,
          a.kdkanwil, a.nmkanwil,
          a.kdkppn, a.nmkppn,
          a.kdlokasi, a.nmlokasi,
          a.kdkabkota, a.nmkabkota,
          a.kdpriopres, a.nmpriopres
      ) z
      LEFT JOIN monev${year}.pagu_output_${year}_new b 
        ON z.kdsatker = b.kdsatker
        AND z.kdprogram = b.kdprogram
        AND z.kdgiat = b.kdgiat
        AND z.kdoutput = b.kdoutput
        AND z.kdsoutput = b.kdsoutput
      ORDER BY 
        z.kdpriopres,
        z.kdprogram,
        z.kdgiat,
        z.kdoutput,
        z.kdsoutput
    `;

  logger.info("Executing program data query...");
  logger.info(`Query will use tables: monev${year}.smry_${isStrategis ? 'program_strategis' : 'prioritas_presiden'}_${year}${kanwil && kanwil !== "semua" ? ` (filtered by kanwil: ${kanwil})` : ""}`);

  let results: any[];
  try {
    results = await sequelizeMonev.query(query, {
      type: QueryTypes.SELECT,
      replacements: { kanwil },
    });
  } catch (queryError: any) {
    logger.error(`Database query failed for program data: ${queryError.message}`);
    logger.error(`Query error details: ${JSON.stringify(queryError)}`);
    logger.error(`Stack trace: ${queryError.stack}`);
    throw queryError;
  }

  logger.info(`Query returned ${results.length} rows`);
  if (results.length > 0) {
    const sampleRow = results[0] as any;
    if (isStrategis) {
      logger.info(`Sample row - kdprogis: "${sampleRow.kdprogis}", nmprogis: "${sampleRow.nmprogis}"`);
    } else {
      logger.info(`Sample row - kdpriopres: "${sampleRow.kdpriopres}", nmpriopres: "${sampleRow.nmpriopres}"`);
    }
    logger.info(`Sample row - kdsoutput: "${sampleRow.kdsoutput}", nmsoutput/ursoutput: "${sampleRow.nmsoutput || sampleRow.ursoutput}"`);
    logger.info(`Sample row - vol: ${sampleRow.vol}, realfisik1: ${sampleRow.realfisik1}`);
    logger.info(`Sample row keys: ${Object.keys(sampleRow).join(', ')}`);
  } else {
    logger.warn('Query returned 0 rows! Check if the table exists and has data.');
  }

  const aggregatedData: Record<string, any> = {};

  results.forEach((row: any) => {
    const programName = isStrategis ? (row.nmprogis || 'Unknown Program') : (row.nmpriopres || 'Unknown Program');
    const programId = isStrategis ? (row.kdprogis || programName) : (row.kdpriopres || programName);

    if (!aggregatedData[programId]) {
      aggregatedData[programId] = {
        id: programId,
        title: programName,
        code: programId,
        pagu: 0,
        realisasi: 0,
        blokir: 0,
        subOutputs: [],
      };
    }

    aggregatedData[programId].pagu += parseFloat(row.pagu) || 0;

    const realisasi = (
      (parseFloat(row.real1) || 0) +
      (parseFloat(row.real2) || 0) +
      (parseFloat(row.real3) || 0) +
      (parseFloat(row.real4) || 0) +
      (parseFloat(row.real5) || 0) +
      (parseFloat(row.real6) || 0) +
      (parseFloat(row.real7) || 0) +
      (parseFloat(row.real8) || 0) +
      (parseFloat(row.real9) || 0) +
      (parseFloat(row.real10) || 0) +
      (parseFloat(row.real11) || 0) +
      (parseFloat(row.real12) || 0)
    );
    aggregatedData[programId].realisasi += realisasi;

    aggregatedData[programId].blokir += parseFloat(row.blokir) || 0;

    const subOutputName = row.nmsoutput ?? row.ursoutput;
    const subOutputKey = row.kdsoutput || subOutputName || 'unknown';

    if (!aggregatedData[programId].subOutputMap) {
      aggregatedData[programId].subOutputMap = new Map<string, any>();
    }

    if (!aggregatedData[programId].subOutputMap.has(subOutputKey)) {
      aggregatedData[programId].subOutputMap.set(subOutputKey, {
        kdsoutput: row.kdsoutput || '-',
        nmsoutput: subOutputName || '-',
        vol: 0,
        realisasiFisik: 0,
      });
    }

    const subOutput = aggregatedData[programId].subOutputMap.get(subOutputKey);

    subOutput.vol += parseFloat(row.vol) || 0;

    const realisasiFisik = (
      (parseFloat(row.realfisik1) || 0) +
      (parseFloat(row.realfisik2) || 0) +
      (parseFloat(row.realfisik3) || 0) +
      (parseFloat(row.realfisik4) || 0) +
      (parseFloat(row.realfisik5) || 0) +
      (parseFloat(row.realfisik6) || 0) +
      (parseFloat(row.realfisik7) || 0) +
      (parseFloat(row.realfisik8) || 0) +
      (parseFloat(row.realfisik9) || 0) +
      (parseFloat(row.realfisik10) || 0) +
      (parseFloat(row.realfisik11) || 0) +
      (parseFloat(row.realfisik12) || 0)
    );
    subOutput.realisasiFisik += realisasiFisik;
  });

  Object.values(aggregatedData).forEach((program: any) => {
    if (program.subOutputMap) {
      program.subOutputs = Array.from(program.subOutputMap.values());
      delete program.subOutputMap;
    }
  });

  const programData = Object.values(aggregatedData).map((program: any) => ({
    ...program,
    sisaPagu: program.pagu - program.realisasi,
    subOutputs: program.subOutputs.map((subOutput: any, idx: number) => ({
      no: idx + 1,
      ...subOutput,
    })),
  }));

  logger.info(`Program data successfully retrieved: ${programData.length} programs`);
  programData.forEach((program: any) => {
    logger.info(`Program ${program.title}: ${program.subOutputs.length} sub-outputs`);
  });

  return programData;
}
