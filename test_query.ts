import { getIsu, getTren, getOutput, getTemuan, getIkpa } from "./src/modules/kinerja/services/kinerja.service.js";

async function run() {
  try {
    // 005 - 7
    console.log("Querying getIsu('2024', '005', '7'):");
    const isuRows = await getIsu("2024", "005", "7");
    console.log("isu rows:", isuRows);

    // 027 - 7
    console.log("\nQuerying getIsu('2024', '027', '7'):");
    const isuRows027 = await getIsu("2024", "027", "7");
    console.log("027 isu rows:", isuRows027);

  } catch (e) {
    console.error("Error running test query:", e);
  }
}
run();
