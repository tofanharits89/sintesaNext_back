import mysql from "mysql2/promise";
import readline from "readline";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Database configuration
const dbConfig = {
  host: "localhost",
  port: 3399,
  user: "root",
  password: "pdpsipa2025",
  database: "v3_next",
};

// Create readline interface for user confirmation
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// Function to ask for user confirmation
function askConfirmation(question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.toLowerCase() === "yes" || answer.toLowerCase() === "y");
    });
  });
}

// Function to log with timestamp
function log(message, type = "INFO") {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [${type}] ${message}`);
}

// Main cleanup function
async function clearMessagingData() {
  let connection;

  try {
    log("🚀 Starting messaging data cleanup process...");

    // Connect to database
    connection = await mysql.createConnection(dbConfig);
    log("✅ Connected to database successfully");

    // Show current data counts before cleanup
    log("📊 Current data counts:");
    const tables = [
      "messages",
      "conversations",
      "conversation_participants",
      "unread_counters",
      "message_attachments",
      "message_reactions",
      "typing_indicators",
    ];

    const counts = {};
    for (const table of tables) {
      try {
        const [rows] = await connection.execute(`SELECT COUNT(*) as count FROM ${table}`);
        counts[table] = rows[0].count;
        log(`   ${table}: ${counts[table]} records`);
      } catch (error) {
        log(`   ${table}: Table not found or error - ${error.message}`, "WARN");
        counts[table] = "N/A";
      }
    }

    // Ask for confirmation
    console.log("\n⚠️  WARNING: This will permanently delete ALL messaging data!");
    console.log("This includes:");
    console.log("- All messages and conversations");
    console.log("- All unread counters");
    console.log("- All conversation participants");
    console.log("- All message attachments and reactions");
    console.log("- All typing indicators");
    console.log("\nThis action CANNOT be undone!\n");

    const confirmed = await askConfirmation("Are you sure you want to proceed? (yes/no): ");

    if (!confirmed) {
      log("❌ Operation cancelled by user");
      return;
    }

    log("🧹 Starting cleanup process...");

    // Disable foreign key checks temporarily
    await connection.execute("SET FOREIGN_KEY_CHECKS = 0");
    log("🔓 Disabled foreign key checks");

    // Clear tables in proper order (to avoid foreign key constraints)
    const clearOrder = [
      "typing_indicators",
      "message_reactions",
      "message_attachments",
      "unread_counters",
      "conversation_participants",
      "messages",
      "conversations",
    ];

    for (const table of clearOrder) {
      try {
        // Clear table data
        const [result] = await connection.execute(`DELETE FROM ${table}`);
        log(`✅ Cleared ${table} - ${result.affectedRows} records deleted`);

        // Reset auto-increment to 1
        await connection.execute(`ALTER TABLE ${table} AUTO_INCREMENT = 1`);
        log(`🔄 Reset ${table} auto-increment to 1`);
      } catch (error) {
        if (error.code === "ER_NO_SUCH_TABLE") {
          log(`⚠️  Table ${table} does not exist - skipping`, "WARN");
        } else {
          log(`❌ Error clearing ${table}: ${error.message}`, "ERROR");
        }
      }
    }

    // Re-enable foreign key checks
    await connection.execute("SET FOREIGN_KEY_CHECKS = 1");
    log("🔒 Re-enabled foreign key checks");

    // Verify cleanup
    log("\n🔍 Verifying cleanup...");
    let totalRemaining = 0;
    for (const table of tables) {
      try {
        const [rows] = await connection.execute(`SELECT COUNT(*) as count FROM ${table}`);
        const remaining = rows[0].count;
        totalRemaining += remaining;
        if (remaining > 0) {
          log(`   ${table}: ${remaining} records remaining`, "WARN");
        } else {
          log(`   ${table}: ✅ Empty`);
        }
      } catch (error) {
        log(`   ${table}: Could not verify - ${error.message}`, "WARN");
      }
    }

    if (totalRemaining === 0) {
      log("\n🎉 SUCCESS: All messaging data has been cleared successfully!");
      log("✨ Database is now in a fresh state for testing");
    } else {
      log(`\n⚠️  WARNING: ${totalRemaining} records still remain in some tables`, "WARN");
    }

    // Additional cleanup suggestions
    log("\n📝 Additional cleanup recommendations:");
    log("   - Restart your backend server to clear any cached data");
    log("   - Clear browser cache/localStorage for frontend");
    log("   - Check for any Redis cache if used");
  } catch (error) {
    log(`❌ Fatal error during cleanup: ${error.message}`, "ERROR");
    log(`Stack trace: ${error.stack}`, "ERROR");
  } finally {
    if (connection) {
      await connection.end();
      log("🔌 Database connection closed");
    }
    rl.close();
  }
}

// Handle process termination
process.on("SIGINT", () => {
  log("\n🛑 Process interrupted by user");
  rl.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  log("\n🛑 Process terminated");
  rl.close();
  process.exit(0);
});

// Run the cleanup
log("🎯 Messaging Data Cleanup Tool");
log("================================");
clearMessagingData().catch((error) => {
  log(`💥 Unhandled error: ${error.message}`, "ERROR");
  process.exit(1);
});
