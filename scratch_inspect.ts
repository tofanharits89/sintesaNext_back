import sequelizeMonev from "./src/config/sequelizeMonev.js";

async function main() {
  try {
    const results = await sequelizeMonev.query("SELECT * FROM tkd25.rekap LIMIT 3", {
      type: "SELECT"
    });
    console.log("REKAP ROWS:", JSON.stringify(results, null, 2));

    const checkIndexes = await sequelizeMonev.query(`
      SELECT
          indexname,
          indexdef
      FROM
          pg_indexes
      WHERE
          tablename = 'rekap' AND schemaname = 'tkd25';
    `, { type: "SELECT" });
    console.log("INDEXES:", JSON.stringify(checkIndexes, null, 2));
  } catch (err) {
    console.error(err);
  } finally {
    await sequelizeMonev.close();
  }
}
main();
