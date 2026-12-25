#!/usr/bin/env node
import { createTavernServer } from '../../src/server/http-server.mjs';

const port = Number(process.env.ANTIGRAVITY_SIDECAR_PORT || process.env.PORT || 0);
const dataDir = process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR
  ? `${process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR}/tavern-data`
  : undefined;

const instance = createTavernServer({ dataDir });
const info = await instance.listen(port, { strictPort: false });
// Emit standard loopback URL expected by Antigravity Sidecar Web UI host
process.stdout.write(`http://127.0.0.1:${info.port}\n`);

const stop = () => instance.server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
