#!/usr/bin/env node
import { createTavernServer } from '../src/server/http-server.mjs';

const args = process.argv.slice(2);
let port = Number(process.env.PORT || process.env.ANTIGRAVITY_SIDECAR_PORT || 3721);
let strictPort = false;
let dataDir;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && args[i + 1]) {
    port = Number(args[++i]);
  } else if (args[i] === '--strict-port') {
    strictPort = true;
  } else if (args[i] === '--data-dir' && args[i + 1]) {
    dataDir = args[++i];
  }
}

const instance = createTavernServer({ dataDir });
const info = await instance.listen(port, { strictPort });
process.stdout.write(`AGY Tavern UI ready at ${info.url}\n`);

function shutdown() {
  instance.server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
