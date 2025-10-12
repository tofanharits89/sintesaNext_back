import express from 'express';
import { healthCache } from './src/middleware/cacheMiddleware.js';

const app = express();

// Test the middleware
app.get('/test', healthCache(), (req, res) => {
  res.json({ message: 'Hello World' });
});

console.log('Middleware imported successfully');
console.log('Starting server...');