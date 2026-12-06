import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Precomputed IEEE 802.3 CRC-32 lookup table for deterministic pure-Node ZIP creation
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  const dosTime =
    ((date.getUTCHours() & 0x1f) << 11) |
    ((date.getUTCMinutes() & 0x3f) << 5) |
    ((date.getUTCSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getUTCMonth() + 1) & 0x0f) << 5) |
    (date.getUTCDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds a standard PKZIP archive buffer from a directory using POSIX `/` paths
 * so Android `ZipInputStream` and Linux `unzip` behave identically on all OSes.
 */
export function buildZipBufferFromDir(sourceDir, options = {}) {
  const excludeTopDirs = new Set(options.excludeTopDirs || []);
  const files = [];

  function walk(currentDir, relBase) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relPosix = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (!relBase && excludeTopDirs.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, relPosix);
      } else if (entry.isFile()) {
        files.push({ fullPath, relPosix });
      }
    }
  }

  walk(sourceDir, '');

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.fullPath);
    const stat = fs.statSync(file.fullPath);
    const nameBuf = Buffer.from(file.relPosix, 'utf8');
    const crc = crc32(raw);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const payload = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);

    // Local File Header (30 bytes + filename)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed: 2.0
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localChunks.push(lfh, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);

    centralChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return {
    buffer: Buffer.concat([...localChunks, centralDirBuf, eocd]),
    fileCount: files.length,
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = 'true';
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function extractReleaseNotes(root, version) {
  const notesPath = path.join(root, 'RELEASE_NOTES.md');
  if (fs.existsSync(notesPath)) {
    const lines = fs
      .readFileSync(notesPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[-*]\s+/.test(l))
      .map((l) => l.replace(/^[-*]\s+/, '').trim())
      .filter(Boolean);
    if (lines.length > 0) {
      return lines.slice(0, 3);
    }
  }

  try {
    const tagsRaw = execSync('git tag --sort=-v:refname', {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const tags = tagsRaw
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean);
    const currentTag = `v${version}`;
    const prevTag = tags.find((t) => t !== currentTag);
    const range = prevTag ? `${prevTag}..HEAD` : '-n 5';
    const commits = execSync(`git log ${range} --no-merges --pretty=format:%s`, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && !/^chore\(release\):/i.test(s))
      .map((s) => s.replace(/^[a-z]+(\([^)]+\))?:\s*/i, '').trim())
      .filter(Boolean);
    if (commits.length > 0) {
      return commits.slice(0, 3);
    }
  } catch {
    // Fallback below when git history isn't available
  }

  return ['পারফরম্যান্স ও স্থিতিশীলতা উন্নত করা হয়েছে'];
}

export function packageOtaRelease(options = {}) {
  const workRoot = options.rootDir || rootDir;
  const outDir = options.outDir || path.join(workRoot, 'frontend', 'out');
  const distDir = options.distDir || path.join(workRoot, 'dist-ota');

  if (!fs.existsSync(path.join(outDir, 'index.html'))) {
    throw new Error(`Missing static export index.html in ${outDir}`);
  }

  const otaCfgPath = path.join(workRoot, 'ota.config.json');
  const otaCfg = fs.existsSync(otaCfgPath)
    ? JSON.parse(fs.readFileSync(otaCfgPath, 'utf8'))
    : {};

  const frontendPkg = JSON.parse(
    fs.readFileSync(path.join(workRoot, 'frontend', 'package.json'), 'utf8')
  );
  const version = String(options.version || frontendPkg.version || '1.1.0')
    .replace(/^v/i, '')
    .trim();

  const parts = version
    .split('.')
    .map((p) => Number.parseInt(p.replace(/[^0-9]/g, ''), 10) || 0);
  const semverBuild =
    (parts[0] || 1) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
  const prevBuild = Number.parseInt(String(options.prevBuild || '0'), 10) || 0;
  const buildNumber = Math.max(semverBuild, prevBuild + 1);

  const repoSlug =
    options.repo ||
    `${otaCfg.repoOwner || 'fahimhossain1617'}/${otaCfg.repoName || 'Focentia'}`;
  const tagName = `v${version}`;
  const bundleUrl =
    options.bundleUrl ||
    `https://github.com/${repoSlug}/releases/download/${tagName}/bundle.zip`;
  const apkUrl =
    options.apkUrl ||
    otaCfg.apkDownloadUrl ||
    `https://github.com/${repoSlug}/releases/latest`;

  const { buffer: zipBuffer, fileCount } = buildZipBufferFromDir(outDir, {
    excludeTopDirs: ['downloads', 'splash-frames'],
  });
  const sha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
  const sizeBytes = zipBuffer.length;

  const releaseNotes = Array.isArray(options.releaseNotes)
    ? options.releaseNotes.slice(0, 3)
    : extractReleaseNotes(workRoot, version);

  const versionManifest = {
    version,
    buildNumber,
    minNativeVersion: String(
      options.minNativeVersion || otaCfg.minNativeVersion || '1.1.0'
    ),
    bundleUrl,
    sha256,
    sizeBytes,
    releaseNotes,
    mandatory:
      options.mandatory !== undefined
        ? Boolean(options.mandatory)
        : Boolean(otaCfg.mandatory),
    apkUrl,
  };

  fs.mkdirSync(distDir, { recursive: true });
  const zipPath = path.join(distDir, 'bundle.zip');
  const versionPath = path.join(distDir, 'version.json');
  fs.writeFileSync(zipPath, zipBuffer);
  fs.writeFileSync(versionPath, JSON.stringify(versionManifest, null, 2) + '\n', 'utf8');

  return {
    zipPath,
    versionPath,
    fileCount,
    manifest: versionManifest,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = parseArgs(process.argv.slice(2));
  const res = packageOtaRelease({
    version: args.version,
    repo: args.repo,
    prevBuild: args['prev-build'],
    minNativeVersion: args['min-native'],
    mandatory: args.mandatory === 'true' ? true : undefined,
  });
  console.log(
    `[OTA Package] Built ${res.zipPath} (${res.fileCount} files, ${(res.manifest.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`
  );
  console.log(`[OTA Package] SHA-256: ${res.manifest.sha256}`);
  console.log(`[OTA Package] Manifest written to ${res.versionPath}`);
}
