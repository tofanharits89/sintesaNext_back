#!/usr/bin/env node
import fetch from 'node-fetch';
import { io } from 'socket.io-client';

const base = 'http://localhost:88';
const api = `${base}/api/v1`;

function extractCookieHeader(setCookieHeaders) {
  if (!setCookieHeaders) return '';
  const headers = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
  const pairs = headers.map((h) => String(h).split(';')[0]).filter(Boolean);
  return pairs.join('; ');
}

(async () => {
  try {
    console.log('=== Fetch CSRF Token ===');
    const csrfResp = await fetch(`${api}/csrf-token`);
    const csrfJson = await csrfResp.json();
    const csrf = csrfJson.token;
    const setCookie1 = csrfResp.headers.raw()['set-cookie'];
    let cookieHeader = extractCookieHeader(setCookie1);
    console.log('CSRF OK');

    console.log('=== Login ===');
    const loginResp = await fetch(`${api}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'cookie': cookieHeader },
      body: JSON.stringify({ username: 'superadmin', password: 'admin123' }),
    });
    const setCookie2 = loginResp.headers.raw()['set-cookie'];
    cookieHeader = [cookieHeader, extractCookieHeader(setCookie2)].filter(Boolean).join('; ');
    if (!loginResp.ok) {
      const tx = await loginResp.text();
      throw new Error(`Login failed: ${loginResp.status} ${tx}`);
    }
    console.log('Login OK');

    console.log('=== Socket connect (auth via Cookie) ===');
    const socket = io(base, {
      transports: ['websocket'],
      extraHeaders: { Cookie: cookieHeader },
      timeout: 5000,
    });

    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Socket connect timeout')), 7000);
      socket.on('connect', () => {
        clearTimeout(to);
        resolve();
      });
      socket.on('connect_error', (err) => {
        clearTimeout(to);
        reject(err);
      });
    });

    console.log('Socket connected. id=', socket.id);

    // Basic sanity roundtrip: emit a noop event name if available, otherwise just disconnect
    socket.disconnect();
    console.log('Socket disconnected.');
    process.exit(0);
  } catch (err) {
    console.error('Smoke sockets failed:', err?.message || err);
    process.exit(1);
  }
})();
