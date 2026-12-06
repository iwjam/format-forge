/**
 * Build a portable folder with @electron/packager, then (optionally) zip it.
 *
 *   npm run package            → release/FormatForge-win32-x64/
 *   ZIP=1 npm run package      → also release/FormatForge-<version>-win-x64.zip
 */
import { packager } from '@electron/packager';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const PLATFORM = process.argv.includes('--mac') ? 'darwin' : process.platform === 'darwin' ? 'darwin' : process.platform;
const ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';

const [appPath] = await packager({
  dir: ROOT,
  out: path.join(ROOT, 'release'),
  name: 'FormatForge',
  platform: PLATFORM,
  arch: ARCH,
  overwrite: true,
  asar: true,
  prune: true,
  icon: path.join(ROOT, 'build', 'icon'),
  appVersion: pkg.version,
  buildVersion: pkg.version,
  ignore: [
    /^\/node_modules/,
    /^\/src/,
    /^\/scripts/,
    /^\/tests/,
    /^\/docs/,
    /^\/shots/,
    /^\/\.tmp/,
    /^\/release/,
    /^\/\.git/,
    /^\/\.github/,
    /^\/index\.html$/,
    /^\/vite\.config\.ts$/,
    /^\/tsconfig\.json$/,
    /^\/README\.md$/,
  ],
  win32metadata: {
    CompanyName: 'iwjam',
    FileDescription: '格式工坊 FormatForge',
    ProductName: 'FormatForge',
    InternalName: 'FormatForge',
    OriginalFilename: 'FormatForge.exe',
  },
});

console.log(`packaged → ${appPath}`);

if (process.env.ZIP === '1' || process.argv.includes('--zip')) {
  const folderName = path.basename(appPath);
  const zipName = `FormatForge-${pkg.version}-${PLATFORM === 'win32' ? 'win' : PLATFORM === 'darwin' ? 'mac' : 'linux'}-${ARCH}.zip`;
  const zipPath = path.join(ROOT, 'release', zipName);
  const sevenZip = [
    'C:\\Program Files\\7-Zip\\7z.exe',
    'C:\\Program Files (x86)\\7-Zip\\7z.exe',
  ].find((candidate) => fs.existsSync(candidate));

  if (sevenZip) {
    execFileSync(sevenZip, ['a', '-tzip', '-mx=5', zipPath, folderName], {
      cwd: path.join(ROOT, 'release'),
      stdio: 'inherit',
    });
  } else if (PLATFORM === 'win32') {
    execFileSync(
      'powershell',
      ['-NoProfile', '-Command', `Compress-Archive -Path '${folderName}' -DestinationPath '${zipPath}' -CompressionLevel Optimal`],
      { cwd: path.join(ROOT, 'release'), stdio: 'inherit' },
    );
  } else {
    execFileSync('zip', ['-r', '-q', zipPath, folderName], { cwd: path.join(ROOT, 'release'), stdio: 'inherit' });
  }
  const stat = await fsp.stat(zipPath);
  console.log(`zipped  → ${zipPath} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
}
