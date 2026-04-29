import sequelizeMonev from "../../../config/sequelizeMonev.js";
import { QueryTypes } from "sequelize";
import type { IsuRow, TrenRow, OutputRow, TemuanRow, IkpaRow } from "../types/kinerja.types.js";

const SAFE_CODE = /^[0-9A-Za-z]{1,10}$/;
const SAFE_YEAR = /^[0-9]{4}$/;
const SAFE_PERIOD = /^[0-9]{1,2}$/;

function safe(val: string): string {
  return val.replace(/'/g, "''");
}

function validateParams(thang: string, dept: string, periode: string): void {
  if (!SAFE_YEAR.test(thang)) throw new Error("Invalid thang");
  if (!SAFE_CODE.test(dept)) throw new Error("Invalid dept");
  if (!SAFE_PERIOD.test(periode)) throw new Error("Invalid periode");
}

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function getIsu(thang: string, dept: string, periode: string): Promise<IsuRow[]> {
  validateParams(thang, dept, periode);
  const rows = await sequelizeMonev.query<IsuRow>(
    `SELECT * FROM laporan_2023.isu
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
      `SELECT '${t}' AS tabel, thang, kddept, periode, username, isu, created_at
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
    `SELECT o.id AS id_output, o.namaoutput, o.catatan, o.username, o.created_at,
            d.id AS idedit, d.tahun, d.pagu, d.realisasi, d.persen
     FROM laporan_2023.output o
     LEFT JOIN laporan_2023.output_detail d ON d.id_output = o.id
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
    `SELECT t.id AS id_temuan, t.temuan, t.nilai, t.username, t.created_at,
            d.id AS iddetailtemuan, d.isu
     FROM laporan_2023.temuan_bpk t
     LEFT JOIN laporan_2023.temuan_bpk_detail d ON d.id_temuan::text = t.id::text
     WHERE t.thang = '${safe(thang)}' AND t.kddept = '${safe(dept)}' AND t.periode = '${safe(periode)}'
     ORDER BY t.id ASC`,
    { type: QueryTypes.SELECT },
  );
}

export async function getIkpa(dept: string, periode: string): Promise<IkpaRow[]> {
  if (!SAFE_CODE.test(dept)) throw new Error("Invalid dept");
  if (!SAFE_PERIOD.test(periode)) throw new Error("Invalid periode");
  return sequelizeMonev.query<IkpaRow>(
    `SELECT * FROM laporan_2023.tren_ikpa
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
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.isu (thang, kddept, periode, isu, username, "createdAt", "updatedAt")
         VALUES ('${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(isu)}','${safe(username ?? "")}',NOW(),NOW())`,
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
      await sequelizeMonev.query(
        `INSERT INTO laporan_2023.${tabel} (thang, kddept, periode, isu, username, "createdAt", "updatedAt")
         VALUES ('${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(isu)}','${safe(body.username ?? "")}',NOW(),NOW())`,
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
    let id_output: number;
    const idedit = body.id_output ? Number(body.id_output) : null;
    if (idedit) {
      await sequelizeMonev.query(
        `UPDATE laporan_2023.output SET namaoutput='${safe(body.namaoutput)}', catatan='${safe(body.catatan)}', username='${safe(body.username ?? "")}', "updatedAt"=NOW() WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.UPDATE },
      );
      id_output = idedit;
    } else {
      const [row] = (await sequelizeMonev.query<{ id: number }>(
        `INSERT INTO laporan_2023.output (thang, kddept, periode, namaoutput, catatan, username, "createdAt", "updatedAt")
         VALUES ('${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.namaoutput)}','${safe(body.catatan)}','${safe(body.username ?? "")}',NOW(),NOW())
         RETURNING id`,
        { transaction: t, type: QueryTypes.INSERT as any },
      )) as unknown as [{ id: number }];
      id_output = row!.id;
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
          `UPDATE laporan_2023.output_detail SET tahun='${safe(y.tahun)}', pagu='${safe(y.pagu)}', realisasi='${safe(y.realisasi)}', persen='${safe(y.persen)}' WHERE id=${Number(y.idedit)}`,
          { transaction: t, type: QueryTypes.UPDATE },
        );
      } else {
        await sequelizeMonev.query(
          `INSERT INTO laporan_2023.output_detail (id_output, tahun, pagu, realisasi, persen, "createdAt", "updatedAt")
           VALUES (${id_output},'${safe(y.tahun)}','${safe(y.pagu)}','${safe(y.realisasi)}','${safe(y.persen)}',NOW(),NOW())`,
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
    let id_temuan: number;
    const idedit = body.idedit ? Number(body.idedit) : null;
    if (idedit) {
      await sequelizeMonev.query(
        `UPDATE laporan_2023.temuan_bpk SET temuan='${safe(body.temuan)}', nilai='${safe(body.nilai)}', username='${safe(body.username ?? "")}', "updatedAt"=NOW() WHERE id=${idedit}`,
        { transaction: t, type: QueryTypes.UPDATE },
      );
      id_temuan = idedit;
    } else {
      const [row] = (await sequelizeMonev.query<{ id: number }>(
        `INSERT INTO laporan_2023.temuan_bpk (thang, kddept, periode, temuan, nilai, username, "createdAt", "updatedAt")
         VALUES ('${safe(d.thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(body.temuan)}','${safe(body.nilai)}','${safe(body.username ?? "")}',NOW(),NOW())
         RETURNING id`,
        { transaction: t, type: QueryTypes.INSERT as any },
      )) as unknown as [{ id: number }];
      id_temuan = row!.id;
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
          `UPDATE laporan_2023.temuan_bpk_detail SET isu='${safe(d2.isu)}' WHERE id=${Number(d2.idedit)}`,
          { transaction: t, type: QueryTypes.UPDATE },
        );
      } else {
        await sequelizeMonev.query(
          `INSERT INTO laporan_2023.temuan_bpk_detail (id_temuan, isu, "createdAt", "updatedAt")
           VALUES (${id_temuan},'${safe(d2.isu)}',NOW(),NOW())`,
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
  await sequelizeMonev.query(
    `INSERT INTO laporan_2023.tren_ikpa (thang, kddept, periode, nilaiikpa, username, "createdAt", "updatedAt")
     VALUES ('${safe(thang)}','${safe(d.dept)}','${safe(d.periode)}','${safe(nilaiikpa)}','${safe(body.username ?? "")}',NOW(),NOW())`,
    { type: QueryTypes.INSERT },
  );
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function deleteTemuan(id: number): Promise<void> {
  const t = await sequelizeMonev.transaction();
  try {
    await sequelizeMonev.query(`DELETE FROM laporan_2023.temuan_bpk_detail WHERE id_temuan=${id}`, {
      transaction: t,
      type: QueryTypes.DELETE,
    });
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
    await sequelizeMonev.query(`DELETE FROM laporan_2023.output_detail WHERE id_output=${id}`, {
      transaction: t,
      type: QueryTypes.DELETE,
    });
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
