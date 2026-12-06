import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
// Must live outside this repo: Electron resolves the `electron` module by walking
// up from the app folder, and a project-level node_modules/electron would shadow
// the runtime with the npm shim.
const DEV_APP = path.join(os.tmpdir(), 'formatforge-devapp');

// Electron resolves the `electron` module by walking up from the app path. When
// the app lives inside a project that has node_modules/electron, that resolution
// can pick up the npm shim instead of the runtime and the app never starts. Running
// the same sources from a clean folder sidesteps it and keeps the sandbox on.
async function prepareDevApp() {
  await fs.rm(DEV_APP, { recursive: true, force: true });
  await fs.mkdir(DEV_APP, { recursive: true });
  for (const entry of ['electron', 'build', 'dist']) {
    await fs.cp(path.join(ROOT, entry), path.join(DEV_APP, entry), { recursive: true });
  }
  await fs.copyFile(path.join(ROOT, 'package.json'), path.join(DEV_APP, 'package.json'));
}

await prepareDevApp();

const server = await createServer({ server: { port: 5183, strictPort: true } });
await server.listen();
const url = 'http://localhost:5183';
server.printUrls();

// The harness this project was built in exports ELECTRON_RUN_AS_NODE=1 globally,
// which would turn Electron into plain Node. Strip it for the app process.
const env = { ...process.env, VITE_DEV_SERVER_URL: url };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, [DEV_APP], {
  stdio: 'inherit',
  env,
});

let closing = false;
const shutdown = async (code = 0) => {
  if (closing) return;
  closing = true;
  try {
    child.kill();
  } catch {
    /* already gone */
  }
  await server.close();
  process.exit(code);
};

child.on('close', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
