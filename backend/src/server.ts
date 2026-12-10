import 'dotenv/config';
import { createServer } from 'node:http';
import app from './app.js';
import { disconnectPrisma } from './database/prisma.js';
import { getPrismaClient } from './database/prisma.js';
import { startEmailOutboxWorker } from './modules/email/outbox.worker.js';

const DEFAULT_PORT = 5000;
const portValue = process.env.PORT;
const parsedPort = portValue === undefined ? DEFAULT_PORT : Number(portValue);

if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65_535) {
  throw new Error(`Invalid PORT value: ${portValue}`);
}

const server = createServer(app);
const stopEmailWorker = startEmailOutboxWorker(getPrismaClient);
let shuttingDown = false;

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error('HTTP server error:', error);
  if (!server.listening) {
    process.exitCode = 1;
  }
});

server.listen(parsedPort, () => {
  const address = server.address();
  const listeningPort = typeof address === 'object' && address !== null ? address.port : parsedPort;
  console.log(`Backend listening on port ${listeningPort}`);
});

const shutdown = (signal: NodeJS.Signals): void => {
  if (shuttingDown) return;

  shuttingDown = true;
  console.log(`${signal} received; closing HTTP server`);

  const serverClosed = new Promise<void>((resolve) => {
    server.close((error) => {
      if (error) {
        console.error('Error while closing HTTP server:', error);
        process.exitCode = 1;
      }
      resolve();
    });
  });
  server.closeIdleConnections();

  void (async () => {
    try {
      await Promise.all([stopEmailWorker(), serverClosed]);
      await disconnectPrisma();
    } catch {
      console.error('Failed to close the Prisma database client cleanly.');
      process.exitCode = 1;
    }
  })();
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
