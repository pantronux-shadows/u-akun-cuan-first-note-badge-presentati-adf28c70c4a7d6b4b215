const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { crc32, inflateSync } = require('node:zlib');

const maxBytes = 1_048_576;
const maxDimension = 1024;
const capturePath = join(__dirname, 'detail-passport.png');
const outputDirectory = process.argv[2] ?? '/output';

function readCapture() {
  try {
    return readFileSync(capturePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('Missing detail-passport.png. Supply the entrant’s Detail Passport screenshot with the FIRST NOTE stamp, name, Prelude Pass number, and all eight notes.');
  }
}

function checkCapture(png) {
  if (png.length > maxBytes) throw new Error('The screenshot exceeds 1 MiB.');
  if (png.length < 45 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('The screenshot must be a PNG.');
  }

  if (png.readUInt32BE(8) !== 13 || png.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('The PNG is missing a valid IHDR chunk.');
  }

  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (Math.min(width, height) < 1 || Math.max(width, height) > maxDimension) {
    throw new Error(`The screenshot is ${width} × ${height}. Both sides must be 1–1024 pixels.`);
  }

  const imageData = [];
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const dataEnd = offset + 8 + length;
    if (dataEnd + 4 > png.length) break;

    const type = png.toString('ascii', offset + 4, offset + 8);
    const checksum = crc32(png.subarray(offset + 4, dataEnd));
    if (checksum !== png.readUInt32BE(dataEnd)) {
      throw new Error(`The screenshot has a corrupt ${type} chunk.`);
    }

    offset = dataEnd + 4;
    if (type === 'IDAT' && length > 0) imageData.push(png.subarray(dataEnd - length, dataEnd));
    if (type === 'IEND') {
      if (length === 0 && offset === png.length && imageData.length > 0) {
        // A 1024px PNG needs at most eight bytes per pixel, plus scanline filters.
        try {
          const pixels = inflateSync(Buffer.concat(imageData), { maxOutputLength: 9 * 1024 * 1024 });
          if (pixels.length > 0) return;
        } catch {
          throw new Error('The screenshot contains invalid compressed image data.');
        }
      }
      break;
    }
  }

  throw new Error('The screenshot is incomplete or contains trailing bytes.');
}

try {
  const capture = readCapture();
  checkCapture(capture);
  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(join(outputDirectory, 'entry.png'), capture);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
