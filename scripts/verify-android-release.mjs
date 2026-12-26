import fs from 'node:fs';
import path from 'node:path';

/**
 * Repeatable Android / Capacitor release verification gate (V6 Problem 14).
 * Verifies security posture, version numbering, production asset freshness,
 * and absence of accidental localhost/development endpoint leaks in dist/.
 */

const errors = [];
const warnings = [];

function check(condition, msg) {
  if (!condition) errors.push(msg);
}

function readText(relPath) {
  if (!fs.existsSync(relPath)) return null;
  return fs.readFileSync(relPath, 'utf8');
}

const capConfig = readText('capacitor.config.ts');
check(Boolean(capConfig), 'capacitor.config.ts is missing.');
if (capConfig) {
  check(/androidScheme:\s*['"]https['"]/.test(capConfig), 'capacitor.config.ts must enforce androidScheme: "https".');
  check(/cleartext:\s*false/.test(capConfig), 'capacitor.config.ts must set cleartext: false.');
  check(/allowMixedContent:\s*false/.test(capConfig), 'capacitor.config.ts must set allowMixedContent: false.');
  check(/webDir:\s*['"]dist['"]/.test(capConfig), 'capacitor.config.ts webDir must be "dist".');
}

const netSec = readText('android/app/src/main/res/xml/network_security_config.xml');
check(Boolean(netSec), 'network_security_config.xml is missing.');
if (netSec) {
  check(/cleartextTrafficPermitted=["']false["']/.test(netSec), 'network_security_config.xml must disable cleartext traffic.');
}

const manifest = readText('android/app/src/main/AndroidManifest.xml');
check(Boolean(manifest), 'AndroidManifest.xml is missing.');
if (manifest) {
  check(/android:allowBackup=["']false["']/.test(manifest), 'AndroidManifest.xml must set android:allowBackup="false".');
  check(/android:networkSecurityConfig=["']@xml\/network_security_config["']/.test(manifest), 'AndroidManifest.xml must reference @xml/network_security_config.');
  check(!/android:debuggable=["']true["']/.test(manifest), 'AndroidManifest.xml must not hardcode android:debuggable="true".');
}

const gradle = readText('android/app/build.gradle');
check(Boolean(gradle), 'android/app/build.gradle is missing.');
if (gradle) {
  check(/versionCode\s+\d+/.test(gradle), 'build.gradle must declare an integer versionCode.');
  check(/versionName\s+["'][^"']+["']/.test(gradle), 'build.gradle must declare a versionName.');
  check(/minifyEnabled\s+true/.test(gradle), 'build.gradle release buildType should enable minifyEnabled true.');
}

const distDir = path.resolve('dist');
if (!fs.existsSync(distDir)) {
  warnings.push('dist/ does not exist yet. Run `npm run build` before `npx cap sync android`.');
} else {
  const assetsDir = path.join(distDir, 'assets');
  if (fs.existsSync(assetsDir)) {
    const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    for (const f of jsFiles) {
      const content = fs.readFileSync(path.join(assetsDir, f), 'utf8');
      if (/http:\/\/127\.0\.0\.1:3000|http:\/\/localhost:3000/.test(content)) {
        errors.push(`Production bundle ${f} references a local dev API URL (localhost:3000).`);
      }
      if (/sb_secret_[A-Za-z0-9_-]{12,}/.test(content)) {
        errors.push(`Production bundle ${f} contains a Supabase secret key (sb_secret_...).`);
      }
    }
  }
}

const androidAssets = path.resolve('android/app/src/main/assets/public/index.html');
if (!fs.existsSync(androidAssets)) {
  warnings.push('android/app/src/main/assets/public/index.html is not yet synced. Run `npm run build && npx cap sync android` before packaging.');
}

console.log('=== Vusani Android Release Verification ===');
for (const w of warnings) console.warn(`[WARN] ${w}`);
for (const e of errors) console.error(`[FAIL] ${e}`);

if (errors.length > 0) {
  console.error(`Android verification failed with ${errors.length} error(s).`);
  process.exit(1);
}
console.log(`Android verification passed (${warnings.length} warning(s)).`);
