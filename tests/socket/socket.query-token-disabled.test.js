import { io as Client } from 'socket.io-client';
import http from 'http';
import { initializeSocket } from '../../src/socket/socketHandlers.js';
import logger from '../../src/config/logger.js';

/**
 * Minimal test to ensure Socket.IO handshake rejects query token in production mode.
 */
describe('Socket: query token disabled in production', () => {
  let server, io, httpServer;

  beforeAll(async () => {
    process.env.NODE_ENV = 'production';
    // Spin up a basic HTTP server and attach our socket system
    httpServer = http.createServer((req, res) => res.end('ok'));
    httpServer.listen(0);
    io = initializeSocket(httpServer, { origin: '*' });
  });

  afterAll(async () => {
    if (io) io.close();
    if (httpServer) await new Promise((r) => httpServer.close(r));
  });

  test('handshake fails when token is only provided via query', async () => {
    const port = httpServer.address().port;
    const url = `http://localhost:${port}`;

    const client = new Client(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      query: { token: 'fake.jwt.here' },
      auth: {},
      timeout: 2000,
    });

    await new Promise((resolve) => {
      client.on('connect', () => {
        client.close();
        // Should not connect in production when token is passed only in query.
        resolve('connected');
      });
      client.on('connect_error', (err) => {
        // Expected path: server rejects query token; connect_error fires
        client.close();
        resolve('error');
      });
    }).then((result) => {
      expect(result).toBe('error');
    });
  });
});

