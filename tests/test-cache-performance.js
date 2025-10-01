/**
 * Quick cache performance test
 * Run this to verify cache is working properly
 */

const axios = require('axios');

const BASE_URL = 'http://localhost:3001/api';

async function testCachePerformance() {
  console.log('🚀 Testing cache performance...\n');
  
  const endpoints = [
    '/dashboard/quick-stats',
    '/dashboard/realisasi-per-jenis-belanja',
    '/dashboard/realisasi-kl-pagu-terbesar'
  ];

  for (const endpoint of endpoints) {
    console.log(`Testing ${endpoint}:`);
    
    // First request (cache miss)
    const start1 = Date.now();
    try {
      const response1 = await axios.get(`${BASE_URL}${endpoint}`, {
        headers: {
          'Authorization': 'Bearer your-token-here' // Replace with actual token
        }
      });
      const time1 = Date.now() - start1;
      console.log(`  ❌ Cache MISS: ${time1}ms (${response1.headers['x-cache'] || 'no-header'})`);
    } catch (error) {
      console.log(`  ❌ Error: ${error.message}`);
      continue;
    }

    // Second request (should be cache hit)
    const start2 = Date.now();
    try {
      const response2 = await axios.get(`${BASE_URL}${endpoint}`, {
        headers: {
          'Authorization': 'Bearer your-token-here' // Replace with actual token
        }
      });
      const time2 = Date.now() - start2;
      console.log(`  ✅ Cache HIT:  ${time2}ms (${response2.headers['x-cache'] || 'no-header'})`);
      
      if (time2 < time1 * 0.1) {
        console.log(`  🎉 Cache working! ${Math.round((time1 - time2) / time1 * 100)}% faster`);
      } else {
        console.log(`  ⚠️  Cache might not be working properly`);
      }
    } catch (error) {
      console.log(`  ❌ Error: ${error.message}`);
    }
    
    console.log('');
  }
}

testCachePerformance().catch(console.error);