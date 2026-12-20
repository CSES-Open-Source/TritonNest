import http from 'node:http';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { initSocket } from './socket/index.js';
import { startHousingSync } from './services/housingSync.js';

async function main() {
  await connectDB();
  const server = http.createServer(createApp());
  initSocket(server);
  // Started here, not in app.js, so tests never schedule RealtyAPI calls
  startHousingSync();
  server.listen(env.port, () => {
    console.log(`[server] listening on http://localhost:${env.port}`);
  });
}

main().catch((err) => {
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});
