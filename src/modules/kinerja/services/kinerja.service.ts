import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import type { Transaction } from "sequelize";
import { v4 as uuidv4 } from "uuid";
import type { IsuRow, TrenRow, OutputRow, TemuanRow, IkpaRow } from "../types/kinerja.types.js";

const SAFE_CODE = /^[0-9A-Za-z]{1,10}$/;
const SAFE_YEAR = /^[0-9]{4}$/;
const SAFE_PERIOD = /^[0-9]{1,2}$/;
const SAFE_TABLE = /^[0-9A-Za-z_]+$/;

function safe(val: string): string {
  return val.replace(/'/g, "''");
}

function validateParams(thang: string, dept: string, periode: string): void {
  if (!SAFE_YEAR.test(thang)) throw new Error("Invalid thang");
  if (!SAFE_CODE.test(dept)) throw new Error("Invalid dept");
  if (!SAFE_PERIOD.test(periode)) throw new Error("Invalid periode");
}

async function nextId(table: string, transaction?: Transaction): Promise<number> {
  if (!SAFE_TABLE.test(table)) throw new Error("Invalid table");
  const [row] = await sequelizeMonev.query<{ id: number }>(
    `SELECT COALESCE(MAX(id), 0) + 1 AS id FROM laporan_2023.${table}`,
    { transaction, type: QueryTypes.SELECT },
  );
  return row!.id;
}

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function getIsu(thang: string, dept: string, periode: string): Promise<IsuRow[]> {
  validateParams(thang, dept, periode);
  const rows = await sequelizeMonev.query<IsuRow>(
    `SELECT id, thang, kddept, periode, username, isu, createdat AS "createdAt"
     FROM laporan_2023.isu
     WHERE thang = '${safe(thang)}' AND kddept = '${safe(dept)}' AND periode = '${safe(periode)}'
     ORDER BY id ASC`,
    { type: QueryTypes.SELECT },
  );
  return rows;
}

export async function getTren(thang: string, dept: string, periode: string): Promise<TrenRow[]> {
  validateParams(thang, dept, periode);
  const tables = ["tren_dukman", "tren_jenbel", "tren_bulanan", "tren_sdana", "tren_uptup"];
  const parts = tables.map(
    (t) =>
      `SELECT '${t}' AS tabel, thang, kddept, periode, username, isu, createdat AS "createdAt"
       FROM laporan_2023.${t}
       WHERE thang = '${safe(thang)}' AND kddept = '${safe(dept)}' AND periode = '${safe(periode)}'`,
  );
  return sequelizeMonev.query<TrenRow>(parts.join(" UNION ALL "), { type: QueryTypes.SELECT });
}

export async function getOutput(
  thang: string,
  dept: string,
  periode: string,
): Promise<OutputRow[]> {
  validateParams(thang, dept, periode);
  return sequelizeMonev.query<OutputRow>(
    `SELECT o.id AS id_output, o.namaoutput, o.catatan, o.username, o.createdat AS "createdAt",
            d.id AS idedit, d.tahun, d.pagu, d.realisasi, d.persen
     FROM laporan_2023.output o
     LEFT JOIN laporan_2023.output_detail d ON d.id_output = o.id_output
     WHERE o.thang = '${safe(thang)}' AND o.kddept = '${safe(dept)}' AND o.periode = '${safe(periode)}'
     ORDER BY o.id ASC, d.tahun ASC`,
    { type: QueryTypes.SELECT },
  );
}

export async function getTemuan(
  thang: string,
  dept: string,
  periode: string,
): Promise<TemuanRow[]> {
  validateParams(thang, dept, periode);
  return sequelizeMonev.query<TemuanRow>(
    `SELECT t.id AS id_temuan, t.isu AS temuan, t.nilai, t.username, t.createdat AS "createdAt",
            d.id AS iddetailtemuan, d.isu
     FROM laporan_2023.temuan_bpk t
     LEFT JOIN laporan_2023.temuan_bpk_detail d ON d.id_temuan = t.id_temuan
     WHERE t.thang = '${safe(thang)}' AND t.kddept = '${safe(dept)}' AND t.periode = '${safe(periode)}'
     ORDER BY t.id ASC`,
    { type: QueryTypes.SELECT },
  );
}

export async function getIkpa(dept: string, periode: string): Promise<IkpaRow[]> {
  if (!SAFE_CODE.test(dept)) throw new Error("Invalid dept");
  if (!SAFE_PERIOD.test(periode)) throw new Error("Invalid periode");
  return sequelizeMonev.query<IkpaRow>(
    `SELECT id, thang, kddept, periode, username, nilaiikpa, createdat AS "createdAt"
     FROM laporan_2023.tren_ikpa
     WHERE kddept = '${safe(dept)}' AND periode = '${safe(periode)}'
     ORDER BY thang ASC`,
    { type: QueryTypes.SELECT },
  );
}

// ─── SAVE ─────────────────────────────────────────────────────────────────────

export async function saveIsu(body: Record<string, string>): Promise<void> {
  const { data, input1, input2, input3, input4, username } = body as Record<string, string>;
  const d = data as unknown as { thang: string; dept: string; periode: string };
  validateParams(d.thang, d.dept, d.periode);
  const t = await sequelizeMonev.transaction();
  try {
    await sequelizeMonev.query(
      `DELETE FROM laporan_2023.isu WHERE thang='${safe(d.thang)}' AND kddept='${safe(d.dept)}' AND periode='${safe(d.periode)}'`,
      { transaction: t, type: QueryTypes.DELETE },
    );
    const inputs = [input1, input2, input3, input4].filter(Boolean);
    for (const isu of inputs) {
      const id = await nextId("isu", t);
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.isu (id, thang, kddept, periode, isu, username, createdat, updatedat)
         VALUES (${id},'${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(isu)}','${safe(username ?? "")}',NOW(),NOW())`,
        { transaction: t, type: QueryTypes.INSERT },
      );
    }
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function saveTren(body: Record<string, string>): Promise<void> {
  const d = body.data as unknown as { thang: string; dept: string; periode: string };
  validateParams(d.thang, d.dept, d.periode);
  const fieldMap: Record<string, string> = {
    tren_dukman: body.tabel1,
    tren_jenbel: body.tabel2,
    tren_bulanan: body.tabel3,
    tren_sdana: body.tabel4,
    tren_uptup: body.tabel5,
  };
  const t = await sequelizeMonev.transaction();
  try {
    for (const [tabel, isu] of Object.entries(fieldMap)) {
      if (!isu) continue;
      await sequelizeMonev.query(
        `DELETE FROM laporan_2023.${tabel} WHERE thang='${safe(d.thang)}' AND kddept='${safe(d.dept)}' AND periode='${safe(d.periode)}'`,
        { transaction: t, type: QueryTypes.DELETE },
      );
      const id = await nextId(tabel, t);
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.${tabel} (id, thang, kddept, periode, isu, username, createdat, updatedat)
         VALUES (${id},'${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(isu)}','${safe(body.username ?? "")}',NOW(),NOW())`,
        { transaction: t, type: QueryTypes.INSERT },
      );
    }
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function saveOutput(body: Record<string, string>): Promise<void> {
  const d = body.data as unknown as { thang: string; dept: string; periode: string };
  validateParams(d.thang, d.dept, d.periode);
  const t = await sequelizeMonev.transaction();
  try {
    let outputKey: string;
    const idedit = body.id_output ? Number(body.id_output) : null;
    if (idedit) {
      await sequelizeMonev.query(
        `UPDATE laporan_2023.output SET namaoutput='${safe(body.namaoutput)}', catatan='${safe(body.catatan)}', username='${safe(body.username ?? "")}', updatedat=NOW() WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.UPDATE },
      );
      const [row] = await sequelizeMonev.query<{ id_output: string }>(
        `SELECT id_output FROM laporan_2023.output WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.SELECT },
      );
      outputKey = row!.id_output;
    } else {
      outputKey = uuidv4();
      const id = await nextId("output", t);
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.output (id, id_output, thang, kddept, periode, namaoutput, catatan, username, createdat, updatedat)
         VALUES (${id},'${safe(outputKey)}','${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.namaoutput)}','${safe(body.catatan)}','${safe(body.username ?? "")}',NOW(),NOW())`,
        { transaction: t, type: QueryTypes.INSERT as any },
      );
    }
    // Upsert detail rows
    const years = [
      {
        tahun: body.tahun1,
        pagu: body.pagu1,
        realisasi: body.realisasi1,
        persen: body.persen1,
        idedit: body.idedit1,
      },
      {
        tahun: body.tahun2,
        pagu: body.pagu2,
        realisasi: body.realisasi2,
        persen: body.persen2,
        idedit: body.idedit2,
      },
      {
        tahun: body.tahun3,
        pagu: body.pagu3,
        realisasi: body.realisasi3,
        persen: body.persen3,
        idedit: body.idedit3,
      },
    ];
    for (const y of years) {
      if (!y.tahun) continue;
      if (y.idedit) {
        await sequelizeMonev.query(
          `UPDATE laporan_2023.output_detail SET tahun='${safe(y.tahun)}', pagu='${safe(y.pagu)}', realisasi='${safe(y.realisasi)}', persen='${safe(y.persen)}', updatedat=NOW() WHERE id=${Number(y.idedit)}`,
          { transaction: t, type: QueryTypes.UPDATE },
        );
      } else {
        const id = await nextId("output_detail", t);
        await sequelizeMonev.query(
          `INSERT INTO laporan_2023.output_detail (id, id_output, thang, kddept, periode, username, tahun, pagu, realisasi, persen, createdat, updatedat)
           VALUES (${id},'${safe(outputKey)}','${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.username ?? "")}','${safe(y.tahun)}','${safe(y.pagu)}','${safe(y.realisasi)}','${safe(y.persen)}',NOW(),NOW())`,
          { transaction: t, type: QueryTypes.INSERT },
        );
      }
    }
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function saveTemuan(body: Record<string, string>): Promise<void> {
  const d = body.data as unknown as { thang: string; dept: string; periode: string };
  validateParams(d.thang, d.dept, d.periode);
  const t = await sequelizeMonev.transaction();
  try {
    let temuanKey: string;
    const idedit = body.idedit ? Number(body.idedit) : null;
    if (idedit) {
      await sequelizeMonev.query(
        `UPDATE laporan_2023.temuan_bpk SET isu='${safe(body.temuan)}', nilai='${safe(body.nilai)}', username='${safe(body.username ?? "")}', updatedat=NOW() WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.UPDATE },
      );
      const [row] = await sequelizeMonev.query<{ id_temuan: string }>(
        `SELECT id_temuan FROM laporan_2023.temuan_bpk WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.SELECT },
      );
      temuanKey = row!.id_temuan;
    } else {
      temuanKey = uuidv4();
      const id = await nextId("temuan_bpk", t);
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.temuan_bpk (id, id_temuan, thang, kddept, periode, isu, nilai, username, createdat, updatedat)
         VALUES (${id},'${safe(temuanKey)}','${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.temuan)}','${safe(body.nilai)}','${safe(body.username ?? "")}',NOW(),NOW())`,
        { transaction: t, type: QueryTypes.INSERT as any },
      );
    }
    // upsert detail
    const details = [
      { isu: body.input3, idedit: body.idedit1 },
      { isu: body.input4, idedit: body.idedit2 },
      { isu: body.input5, idedit: body.idedit3 },
      { isu: body.input6, idedit: body.idedit4 },
    ];
    for (const d2 of details) {
      if (!d2.isu) continue;
      if (d2.idedit) {
        await sequelizeMonev.query(
          `UPDATE laporan_2023.temuan_bpk_detail SET isu='${safe(d2.isu)}', updatedat=NOW() WHERE id=${Number(d2.idedit)}`,
          { transaction: t, type: QueryTypes.UPDATE },
        );
      } else {
        const id = await nextId("temuan_bpk_detail", t);
        await sequelizeMonev.query(
          `INSERT INTO laporan_2023.temuan_bpk_detail (id, id_temuan, thang, kddept, periode, username, isu, createdat, updatedat)
           VALUES (${id},'${safe(temuanKey)}','${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.username ?? "")}','${safe(d2.isu)}',NOW(),NOW())`,
          { transaction: t, type: QueryTypes.INSERT },
        );
      }
    }
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function saveIkpa(body: Record<string, string>): Promise<void> {
  const d = body.data as unknown as { dept: string; periode: string };
  if (!SAFE_CODE.test(d.dept)) throw new Error("Invalid dept");
  if (!SAFE_PERIOD.test(d.periode)) throw new Error("Invalid periode");
  const thang = body.input1;
  const nilaiikpa = body.input2;
  if (!SAFE_YEAR.test(thang)) throw new Error("Invalid thang");
  const id = await nextId("tren_ikpa");
  await sequelizeMonev.query(
    `INSERT INTO laporan_2023.tren_ikpa (id, thang, kddept, periode, nilaiikpa, username, createdat, updatedat)
     VALUES (${id},'${safe(thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(nilaiikpa)}','${safe(body.username ?? "")}',NOW(),NOW())`,
    { type: QueryTypes.INSERT },
  );
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function deleteTemuan(id: number): Promise<void> {
  const t = await sequelizeMonev.transaction();
  try {
    const [row] = await sequelizeMonev.query<{ id_temuan: string }>(
      `SELECT id_temuan FROM laporan_2023.temuan_bpk WHERE id=${id}`,
      { transaction: t, type: QueryTypes.SELECT },
    );
    await sequelizeMonev.query(
      `DELETE FROM laporan_2023.temuan_bpk_detail WHERE id_temuan='${safe(row?.id_temuan ?? "")}'`,
      {
        transaction: t,
        type: QueryTypes.DELETE,
      },
    );
    await sequelizeMonev.query(`DELETE FROM laporan_2023.temuan_bpk WHERE id=${id}`, {
      transaction: t,
      type: QueryTypes.DELETE,
    });
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function deleteOutput(id: number): Promise<void> {
  const t = await sequelizeMonev.transaction();
  try {
    const [row] = await sequelizeMonev.query<{ id_output: string }>(
      `SELECT id_output FROM laporan_2023.output WHERE id=${id}`,
      { transaction: t, type: QueryTypes.SELECT },
    );
    await sequelizeMonev.query(
      `DELETE FROM laporan_2023.output_detail WHERE id_output='${safe(row?.id_output ?? "")}'`,
      {
        transaction: t,
        type: QueryTypes.DELETE,
      },
    );
    await sequelizeMonev.query(`DELETE FROM laporan_2023.output WHERE id=${id}`, {
      transaction: t,
      type: QueryTypes.DELETE,
    });
    await t.commit();
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

export async function deleteIkpa(id: number): Promise<void> {
  await sequelizeMonev.query(`DELETE FROM laporan_2023.tren_ikpa WHERE id=${id}`, {
    type: QueryTypes.DELETE,
  });
}
