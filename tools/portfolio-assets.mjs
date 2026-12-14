// The encrypted index maps source paths to opaque objects. Only build inputs
// used by the portfolio are eligible for packing or restoration.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const storage = resolve(root, '.portfolio-assets');
const indexFile = resolve(storage, 'index.enc');
const media = /\.(?:jpe?g|png|webp|avif|gif|svg|ico|mp4|webm|mp3|wav)$/i;
const mediaRoots = ['site/assets/images/', 'site/assets/media/', 'site/constellation/assets/', 'site/pet-preview/assets/'];
const dataRoots = ['site/assets/data/', 'site/study-data/'];
const individual = [
  'site/favicon.ico',
  'documents/about/andre-weiss-cv.pdf', 'documents/about/ps326-poster.pdf',
  'documents/about/abct-presentation.pdf', 'documents/about/graphic-design/when-we-see-each-other/posters.pdf',
];

function eligible(path) {
  if (typeof path !== 'string' || path.includes('\\') || path.split('/').some(part => !part || part.startsWith('.'))) return false;
  return individual.includes(path) || (media.test(path) && mediaRoots.some(prefix => path.startsWith(prefix))) ||
    (/\.(?:js|json)$/.test(path) && dataRoots.some(prefix => path.startsWith(prefix)));
}

function keys() {
  const local = resolve(root, '.local-archive/build-keys/AXD_ASSET_KEY');
  const setting = process.env.AXD_ASSET_KEY ?? (!process.env.WORKERS_CI && existsSync(local) ? readFileSync(local, 'utf8') : '');
  const value = setting.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error('AXD_ASSET_KEY must contain a base64-encoded 32-byte build key.');
  const master = Buffer.from(value, 'base64');
  return {
    encryption: hkdfSync('sha256', master, '', 'axd/assets/encryption/v1', 32),
    naming: hkdfSync('sha256', master, '', 'axd/assets/naming/v1', 32),
  };
}

function seal(data, key, label) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(label));
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

function open(data, key, label) {
  if (data.length < 28) throw new Error('Incomplete encrypted asset.');
  const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  cipher.setAAD(Buffer.from(label));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
}

function atomicWrite(path, bytes) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + '.' + randomBytes(12).toString('hex') + '.tmp';
  writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
  renameSync(temporary, path);
}

function listFiles(relative) {
  return readdirSync(resolve(root, relative), { withFileTypes: true }).flatMap(entry => {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) return [];
    const path = relative + entry.name;
    if (entry.isDirectory()) return listFiles(path + '/');
    return entry.isFile() && eligible(path) ? [path] : [];
  });
}

function checkDestination(path) {
  let current = root;
  for (const part of path.split('/')) {
    current = resolve(current, part);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Unexpected symbolic link in build inputs.');
  }
}

function pack() {
  const { encryption, naming } = keys();
  const paths = [...individual, ...mediaRoots.flatMap(listFiles), ...dataRoots.flatMap(listFiles)].sort();
  const entries = {};
  for (const path of paths) {
    checkDestination(path);
    const bytes = readFileSync(resolve(root, path));
    const id = createHmac('sha256', naming).update(bytes).digest('hex');
    const target = resolve(storage, id + '.enc');
    if (!existsSync(target)) atomicWrite(target, seal(bytes, encryption, id));
    entries[path] = id;
  }
  const index = Buffer.from(JSON.stringify(entries));
  if (!existsSync(indexFile) || !open(readFileSync(indexFile), encryption, 'index-v1').equals(index)) {
    atomicWrite(indexFile, seal(index, encryption, 'index-v1'));
  }
  console.log('Packed %d portfolio files.', paths.length);
}

export function restorePortfolioAssets() {
  const { encryption } = keys();
  const decrypted = open(readFileSync(indexFile), encryption, 'index-v1');
  const entries = Object.entries(JSON.parse(decrypted.toString('utf8')));
  for (const [path, id] of entries) {
    if (!eligible(path) || typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid encrypted asset index.');
    checkDestination(path);
    const target = resolve(root, path);
    // Local authors can edit their inputs between builds. CI always uses the
    // authenticated snapshot, even if an earlier build populated this file.
    if (!process.env.CI && existsSync(target)) continue;
    const bytes = open(readFileSync(resolve(storage, id + '.enc')), encryption, id);
    atomicWrite(target, bytes);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] === 'pack') pack();
  else if (process.argv[2] === 'restore') restorePortfolioAssets();
  else throw new Error('Expected pack or restore.');
}
