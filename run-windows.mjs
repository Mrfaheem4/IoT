/* The Windows version of ./run, started by run.cmd. A Velxio container that already runs on port
   3080 is used as it is; otherwise this starts its own, with the image and libraries of velxio.sh. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.join(root, 'desktop'), velxioDir = path.join(root, 'simulations', 'velxio');
const windows = process.platform === 'win32';
const URL_ = 'http://127.0.0.1:3080';
const say = (text) => console.log(`\n> ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = process.argv.slice(2);
if (args.some((a) => a !== '--no-sensor')) { console.error('usage: run.cmd [--no-sensor]'); process.exit(2); }

const docker = (...a) => { const r = spawnSync('docker', a, { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
const dockerShown = (...a) => spawnSync('docker', a, { stdio: 'inherit' }).status === 0;
const answers = (page) => fetch(URL_ + page, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);

async function startDocker() {
  if (docker('info').ok) return;
  if (!docker('--version').ok) throw new Error('Docker is not installed. Get Docker Desktop from https://www.docker.com');
  say('Starting Docker Desktop');
  const exe = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe');
  if (windows && fs.existsSync(exe)) spawn(exe, { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) { await sleep(3000); if (docker('info').ok) return; }
  throw new Error('Docker did not start in 3 minutes. Open Docker Desktop, wait until it says it is running, and try again');
}

/* Returns the container and whether this script started it. */
async function startVelxio() {
  const script = fs.readFileSync(path.join(velxioDir, 'velxio.sh'), 'utf8');
  const image = /^IMAGE="(.+)"/m.exec(script)[1];
  const libs = [.../^LIBS=\(([^)]+)\)/m.exec(script)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  await startDocker();

  let name = docker('ps', '--filter', 'publish=3080', '--format', '{{.Names}}').out.split('\n')[0].trim();
  const ours = !name;
  if (ours) {
    if (await answers('/')) throw new Error('Another program is using port 3080. Close it and try again');
    name = 'ecs-velxio';
    say('Starting Velxio (the very first time downloads 1.6 GB)');
    const started = docker('container', 'inspect', name).ok ? dockerShown('start', name)
      : dockerShown('run', '-d', '--name', name, '-p', '127.0.0.1:3080:80', '-e', 'VELXIO_NEWS=off',
        '-v', 'ecs-velxio-data:/app/data', '-v', 'ecs-velxio-arduino-libs:/root/.arduino15', '-v', 'ecs-velxio-arduino-user-libs:/root/Arduino',
        '-v', 'ecs-velxio-ccache:/var/cache/ccache', '-v', 'ecs-velxio-build:/var/lib/velxio-build', image);
    if (!started) throw new Error('Docker could not start Velxio. The reason is above');
    running = name;
  } else say(`Using the Velxio that is already running (${name})`);

  console.log('Waiting for Velxio. The first start can take 10 minutes or more');
  for (let i = 0; !(await answers('/health')); i++) {
    if (docker('inspect', '-f', '{{.State.Running}}', name).out !== 'true') throw new Error(`Velxio stopped. See: docker logs ${name}`);
    if (i > 900) throw new Error(`Velxio did not answer in 30 minutes. See: docker logs ${name}`);
    await sleep(2000);
  }

  const patch = spawnSync('docker', ['exec', '-i', name, 'python3', '-'], { input: fs.readFileSync(path.join(velxioDir, 'patch_keypad_deadlock.py')), encoding: 'utf8' });
  console.log((patch.stdout + patch.stderr).trim());
  for (const lib of libs) {
    const dir = '/root/Arduino/libraries/' + lib.split('@')[0].replaceAll(' ', '_');
    if (docker('exec', name, 'test', '-d', dir).ok) continue;
    console.log(`Installing the Arduino library ${lib}`);
    const r = docker('exec', name, 'arduino-cli', 'lib', 'install', lib);
    if (!r.ok) throw new Error(`Could not install ${lib}: ${r.err}`);
  }
}

let running = null;          // the container to stop on exit
let code = 0;
process.on('SIGINT', () => {});   // Ctrl+C also closes the app; carry on to the clean-up below
try {
  const electron = path.join(desktop, 'node_modules', 'electron', 'dist', windows ? 'electron.exe' : 'electron');
  if (!fs.existsSync(electron)) {
    say('Installing the app (first time only)');
    if (spawnSync('npm ci', { cwd: desktop, stdio: 'inherit', shell: true }).status !== 0) throw new Error('npm could not install the app');
    if (!fs.existsSync(electron)) spawnSync(process.execPath, ['node_modules/electron/install.js'], { cwd: desktop, stdio: 'inherit' });
  }

  const flags = [];
  if (!args.includes('--no-sensor')) {
    try { await startVelxio(); flags.push('--start-sensor'); }
    catch (e) { say(`${e.message}\n  Opening the app anyway: use Sensor > Built-in scale`); }
  }

  say('Building the app');
  if (spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], { cwd: desktop, stdio: 'inherit' }).status !== 0) throw new Error('the app could not be built');

  say('Opening Custody Scale. Close its window to stop everything');
  code = await new Promise((done, fail) => spawn(electron, [desktop, ...flags], { stdio: 'inherit' }).on('error', fail).on('exit', (c) => done(c || 0)));
} catch (e) {
  console.error(`\nStopped: ${e.message}`);
  code = 1;
} finally {
  if (running) { say('Stopping Velxio'); docker('stop', running); }
}
process.exitCode = code;
