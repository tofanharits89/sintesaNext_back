// Debug script to test authentication middleware behavior
import request from "supertest";
import { app } from "./src/app.ts";
import sequelize from "./src/config/sequelize.ts";

async function debugAuth() {
  try {
    console.log("🔍 Starting authentication debug...");
    
    // Connect to test database
    await sequelize.authenticate();
    console.log("✅ Database connected");
    
    // Test without any token
    console.log("\n🧪 Testing request without token...");
    const response = await request(app)
      .get("/api/v1/carisatker")
      .expect((res) => {
        console.log(`Status: ${res.status}`);
        console.log(`Body:`, res.body);
      });
    
    console.log("\n🔍 Debug complete");
    
  } catch (error) {
    console.error("❌ Debug failed:", error.message);
  } finally {
    await sequelize.close();
    process.exit(0);
  }
}

debugAuth();