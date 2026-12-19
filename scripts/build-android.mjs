import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const androidDir = path.join(root, 'android');
const webSrc = path.join(root, 'dist', 'web');
const webAssetsDest = path.join(androidDir, 'app', 'src', 'main', 'assets', 'web');
const releaseDir = path.join(root, 'release');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '0.10.4');

const mode = process.argv.includes('--release')
  ? 'release'
  : process.argv.includes('--sync-only')
    ? 'sync-only'
    : 'debug';

console.log(`[NeoFTP Android] Building web UI for v${version}...`);
execSync('npx vite build', { cwd: root, stdio: 'inherit' });

if (!fs.existsSync(path.join(webSrc, 'index.html'))) {
  throw new Error('dist/web/index.html missing after vite build');
}

fs.rmSync(webAssetsDest, { recursive: true, force: true });
fs.mkdirSync(webAssetsDest, { recursive: true });
fs.cpSync(webSrc, webAssetsDest, { recursive: true });
console.log(`[NeoFTP Android] Synced ${webSrc} -> ${webAssetsDest}`);

if (mode === 'sync-only') {
  process.exit(0);
}

function findGradleBinary() {
  const isWin = process.platform === 'win32';
  const gradlew = path.join(androidDir, isWin ? 'gradlew.bat' : 'gradlew');
  if (fs.existsSync(gradlew)) return gradlew;

  const pathCheck = spawnSync(isWin ? 'gradle.bat' : 'gradle', ['--version'], {
    stdio: 'ignore',
    shell: isWin,
  });
  if (pathCheck.status === 0) return isWin ? 'gradle.bat' : 'gradle';

  // Fallback to locally cached Gradle 8.14.3 wrapper dist
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const distBase = path.join(home, '.gradle', 'wrapper', 'dists');
  if (fs.existsSync(distBase)) {
    for (const distName of fs.readdirSync(distBase)) {
      if (!distName.startsWith('gradle-8.14')) continue;
      const hashDirs = fs.readdirSync(path.join(distBase, distName));
      for (const h of hashDirs) {
        const candidate = path.join(
          distBase,
          distName,
          h,
          distName.replace(/-bin$|-all$/, ''),
          'bin',
          isWin ? 'gradle.bat' : 'gradle'
        );
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('Gradle binary not found. Install Gradle 8.14.3 or run inside Android CI.');
}

const gradleBin = findGradleBinary();
const task = mode === 'release' ? 'assembleRelease' : 'assembleDebug';
const [maj = '0', min = '9', pat = '0'] = version.split('.').map((x) => parseInt(x, 10) || 0);
const versionCode = maj * 10000 + min * 100 + pat;

console.log(`[NeoFTP Android] Running ${gradleBin} ${task} (v${version}, code ${versionCode})...`);
const env = { ...process.env };
if (env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
  env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
}

const gradleArgs = [task, `-PneoftpVersionName=${version}`, `-PneoftpVersionCode=${versionCode}`];
const run = process.platform === 'win32'
  ? spawnSync('cmd.exe', ['/d', '/s', '/c', gradleBin, ...gradleArgs], {
      cwd: androidDir,
      stdio: 'inherit',
      env,
      shell: false,
    })
  : spawnSync(gradleBin, gradleArgs, {
      cwd: androidDir,
      stdio: 'inherit',
      env,
    });

if (run.status !== 0) {
  process.exit(run.status || 1);
}

const apkSrc =
  mode === 'release'
    ? path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
    : path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

if (fs.existsSync(apkSrc)) {
  fs.mkdirSync(releaseDir, { recursive: true });
  const outName = `NeoFTP-${version}-android.apk`;
  const apkDest = path.join(releaseDir, outName);
  fs.copyFileSync(apkSrc, apkDest);
  console.log(`[NeoFTP Android] Built APK -> ${apkDest}`);
}
