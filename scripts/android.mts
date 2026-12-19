/**
 * Android kassani yig'adi: interfeys + yadro (vite) → APK. Gradle kerak emas — ilovaning tashqi Java kutubxonasi yo'q, SDK vositalari yetarli.
 *
 *   pnpm android:sinov                     # SINOV yig'masi: cheklar «FISKAL CHEK EMAS», nomi «POS Med Kassa SINOV»
 *   npx tsx scripts/android.mts --ishchi   # fiskal modulsiz (chek urib bo'lmaydi); KASSA_KEYSTORE va KASSA_KEYSTORE_PASSWORD kerak
 *
 * Kerak: JDK 17 (JAVA_HOME), Android SDK (ANDROID_HOME) — platforms/android-34, build-tools/34.0.0. Batafsil: docs/ANDROID.md.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const release = process.argv.includes('--ishchi');
const root = resolve(import.meta.dirname, '..');
const pos = join(root, 'apps/pos');
const android = join(pos, 'android');
const out = join(android, 'build');
const java = process.env.JAVA_HOME;
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (!java || !sdk) throw new Error('JAVA_HOME va ANDROID_HOME kerak (docs/ANDROID.md)');
const exe = process.platform === 'win32' ? '.exe' : '';
const tools = join(sdk, 'build-tools/34.0.0');
const platform = join(sdk, 'platforms/android-34/android.jar');
for (const p of [tools, platform]) if (!existsSync(p)) throw new Error(`Android SDK qismi yo'q: ${p}`);
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: out, stdio: 'inherit' });
const jdk = (name: string) => join(java, 'bin', name + exe);
const aapt2 = join(tools, `aapt2${exe}`);

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'classes'), { recursive: true });

// 1. Interfeys va yadro. vite — kassa paketining bog'liqligi, shuning uchun o'sha yerdan topiladi.
const { build } = await import(pathToFileURL(createRequire(join(pos, 'package.json')).resolve('vite')).href);
const { androidConfig } = await import(pathToFileURL(join(pos, 'vite.android.config.ts')).href);
await build({ ...androidConfig(release ? 'unconfigured' : 'test'), configFile: false, logLevel: 'error' });
cpSync(join(pos, 'dist-android'), join(out, 'assets/app'), { recursive: true });

// 2. Resurslar va manifest.
const version = (JSON.parse(readFileSync(join(pos, 'package.json'), 'utf8')) as { version: string }).version;
const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
mkdirSync(join(out, 'res/values'), { recursive: true });
writeFileSync(join(out, 'res/values/app.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="app_name">POS Med Kassa${release ? '' : ' SINOV'}</string></resources>\n`);
run(aapt2, ['compile', '--dir', join(android, 'res'), '-o', 'res.zip']);
run(aapt2, ['compile', '--dir', 'res', '-o', 'name.zip']);
run(aapt2, [
  'link', '-o', 'kassa.unsigned.apk', '-I', platform, '--manifest', join(android, 'AndroidManifest.xml'),
  '--version-name', version, '--version-code', String(major * 10000 + minor * 100 + patch),
  ...(release ? [] : ['--rename-manifest-package', 'uz.posmed.kassa.sinov', '--debug-mode']), 'res.zip', 'name.zip',
]);

// 3. Java → dex.
const src = join(android, 'java/uz/posmed/kassa');
run(jdk('javac'), ['-encoding', 'UTF-8', '-Xlint:-options', '-source', '11', '-target', '11', '-classpath', [platform, join(tools, 'core-lambda-stubs.jar')].join(delimiter), '-d', 'classes', ...readdirSync(src).filter((f) => f.endsWith('.java')).map((f) => join(src, f))]);
run(jdk('jar'), ['cf', 'classes.jar', '-C', 'classes', '.']);
run(jdk('java'), ['-cp', join(tools, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '30', '--lib', platform, '--output', '.', 'classes.jar']);
// `aapt2 -A` Windowsda fayl nomini teskari chiziq bilan yozadi va ilova sahifasini topa olmaydi — shuning uchun yo'l bu yerda beriladi.
const assets = readdirSync(join(out, 'assets'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(out, join(f.parentPath, f.name)).replaceAll('\\', '/'));
if (!assets.includes('assets/app/index.html') || !assets.includes('assets/app/core.html')) throw new Error("Yig'ma to'liq emas: index.html yoki core.html yo'q");
run(join(tools, `aapt${exe}`), ['add', 'kassa.unsigned.apk', 'classes.dex', ...assets]);
run(join(tools, `zipalign${exe}`), ['-f', '-p', '4', 'kassa.unsigned.apk', 'kassa.aligned.apk']);

// 4. Imzo. Sinov kaliti shu kompyuterda yaratiladi (git'ga tushmaydi): yo'qolsa, yangi yig'ma eskisining ustiga o'rnatilmaydi.
const keystore = release ? process.env.KASSA_KEYSTORE : join(android, '.keys/sinov.jks');
const password = release ? process.env.KASSA_KEYSTORE_PASSWORD : 'sinov-kaliti';
if (!keystore || !password) throw new Error("Ishchi yig'ma uchun KASSA_KEYSTORE va KASSA_KEYSTORE_PASSWORD kerak");
if (!release && !existsSync(keystore)) {
  mkdirSync(join(android, '.keys'), { recursive: true });
  run(jdk('keytool'), ['-genkeypair', '-keystore', keystore, '-storepass', password, '-alias', 'kassa', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=POS Med SINOV']);
}
const apk = `pos-med-kassa-${version}${release ? '' : '-sinov'}.apk`;
const signer = join(tools, 'lib/apksigner.jar');
execFileSync(jdk('java'), ['-jar', signer, 'sign', '--ks', keystore, '--ks-key-alias', 'kassa', '--ks-pass', 'env:KASSA_KS', '--out', apk, 'kassa.aligned.apk'], { cwd: out, stdio: 'inherit', env: { ...process.env, KASSA_KS: password } });
run(jdk('java'), ['-jar', signer, 'verify', '--min-sdk-version', '30', apk]);
copyFileSync(join(out, apk), join(android, apk));
console.log(`Tayyor: apps/pos/android/${apk}`);
