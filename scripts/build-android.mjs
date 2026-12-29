/**
 * Puts the built game (dist/) into one Android app for televisions, phones and tablets:
 *
 *   npm run android        → android/build/PlayTogether.apk
 *
 * Needs a JDK and the Android SDK (ANDROID_HOME) with build tools and a platform, nothing else: the app
 * is two Java files, so the SDK's own tools are called directly, without Gradle.
 * Signed with the computer's usual debug key (~/.android/debug.keystore): right for installing it
 * yourself, not for a store.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const fail = (m) => { console.error(m); process.exit(1); };
if (!sdk || !existsSync(sdk)) fail('Set ANDROID_HOME to the Android SDK folder.');
if (!existsSync('dist/pad.html')) fail('No built game in dist. Run "npm run build" first, or use "npm run android".');
const newest = (dir, ok = () => true) => { const l = existsSync(dir) ? readdirSync(dir).filter((n) => /\d/.test(n) && ok(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : []; return l.length ? join(dir, l.at(-1)) : fail(`Nothing in ${dir}: install it with the SDK manager.`); };
const tools = newest(join(sdk, 'build-tools')), jar = join(newest(join(sdk, 'platforms'), (n) => existsSync(join(sdk, 'platforms', n, 'android.jar'))), 'android.jar');
const exe = (n) => join(tools, process.platform === 'win32' ? `${n}.exe` : n);
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...o });

const src = resolve('android'), out = join(src, 'build'), at = (...p) => join(out, ...p);
rmSync(out, { recursive: true, force: true });
for (const d of ['assets', 'classes', 'dex']) mkdirSync(at(d), { recursive: true });
cpSync('dist', at('assets', 'game'), { recursive: true });

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const code = String(Math.floor(Date.now() / 60000)); // newer builds install over older ones
run(exe('aapt2'), ['compile', '--dir', join(src, 'res'), '-o', at('res.zip')]);
run(exe('aapt2'), ['link', '-I', jar, '--manifest', join(src, 'AndroidManifest.xml'), '--min-sdk-version', '24', '--target-sdk-version', '34', '--version-code', code, '--version-name', version, '-o', at('base.apk'), at('res.zip')]);
const java = join(src, 'src', 'app', 'playtogether');
run('javac', ['-nowarn', '-Xlint:-options', '-source', '8', '-target', '8', '-encoding', 'UTF-8', '-bootclasspath', [jar, join(tools, 'core-lambda-stubs.jar')].join(delimiter), '-d', at('classes'), ...readdirSync(java).map((f) => join(java, f))]);
const classes = readdirSync(at('classes', 'app', 'playtogether')).map((f) => at('classes', 'app', 'playtogether', f));
run('java', ['-cp', join(tools, 'lib', 'd8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '24', '--lib', jar, '--output', at('dex'), ...classes]);
run(exe('aapt'), ['add', at('base.apk'), 'classes.dex'], { cwd: at('dex'), stdio: 'ignore' });
// (not with aapt2's -A: on Windows it names the files in folders with backslashes, and Android finds none of them)
run('jar', ['-uMf', at('base.apk'), '-C', out, 'assets']);
const names = execFileSync('jar', ['-tf', at('base.apk')], { encoding: 'utf8', maxBuffer: 1 << 24 }).split(/\r?\n/);
if (!names.includes('assets/game/index.html') || !names.includes('assets/game/pad.html') || names.some((n) => n.includes('\\'))) fail('The game is not in the app the way Android looks for it.');
run(exe('zipalign'), ['-f', '4', at('base.apk'), at('aligned.apk')]);
const key = join(homedir(), '.android', 'debug.keystore');
if (!existsSync(key)) { mkdirSync(join(homedir(), '.android'), { recursive: true }); run('keytool', ['-genkeypair', '-keystore', key, '-storepass', 'android', '-keypass', 'android', '-alias', 'androiddebugkey', '-dname', 'CN=Android Debug,O=Android,C=US', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000']); }
const apk = at('PlayTogether.apk');
run('java', ['-jar', join(tools, 'lib', 'apksigner.jar'), 'sign', '--ks', key, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey', '--out', apk, at('aligned.apk')]);
for (const d of ['assets', 'classes', 'dex', 'res.zip', 'base.apk', 'aligned.apk']) rmSync(at(d), { recursive: true, force: true });
console.log(`${apk}  ${(statSync(apk).size / 1048576).toFixed(1)} MB`);
