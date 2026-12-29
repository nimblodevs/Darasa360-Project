import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { ApiError } from '../../core/errors.ts';
import {
  SIGNATURE_MAX_BYTES,
  SIGNATURE_THRESHOLD_MAX,
  SIGNATURE_THRESHOLD_MIN,
} from './signatures.schema.ts';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_INPUT_WIDTH = 2400;
const MAX_INPUT_HEIGHT = 2400;
const MAX_INPUT_PIXELS = 3_500_000;
const MAX_OUTPUT_WIDTH = 600;
const MAX_OUTPUT_HEIGHT = 200;
const TRIM_PADDING = 8;

export interface ProcessedSignatureResult {
  buffer: Buffer;
  width: number;
  height: number;
  sha256Hex: string;
  inkCoverageRatio: number;
}

export function decodePngDataUrlOrBase64(raw: string): Buffer {
  const trimmed = raw.trim();
  let base64 = trimmed;
  if (trimmed.startsWith('data:')) {
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
    if (!match) {
      throw new ApiError(
        400,
        'INVALID_SIGNATURE_FORMAT',
        'Only valid PNG signature images are accepted.'
      );
    }
    base64 = match[1];
  } else if (!/^[A-Za-z0-9+/=\s]+$/.test(trimmed)) {
    throw new ApiError(400, 'INVALID_SIGNATURE_FORMAT', 'Invalid base64 signature payload.');
  }

  const buffer = Buffer.from(base64.replace(/\s+/g, ''), 'base64');
  if (buffer.length < 24) {
    throw new ApiError(400, 'INVALID_SIGNATURE_FORMAT', 'Signature PNG data is incomplete.');
  }
  if (buffer.length > SIGNATURE_MAX_BYTES) {
    throw new ApiError(413, 'SIGNATURE_TOO_LARGE', 'Signature image must be 2 MB or smaller.');
  }
  if (!buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new ApiError(
      400,
      'INVALID_SIGNATURE_MAGIC',
      'Uploaded file is not a valid PNG image.'
    );
  }

  // Inspect IHDR dimensions before inflating to defend against PNG decompression bombs.
  const ihdrChunk = buffer.subarray(12, 16).toString('ascii');
  if (ihdrChunk !== 'IHDR') {
    throw new ApiError(400, 'INVALID_SIGNATURE_FORMAT', 'Malformed PNG header.');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_INPUT_WIDTH ||
    height > MAX_INPUT_HEIGHT ||
    width * height > MAX_INPUT_PIXELS
  ) {
    throw new ApiError(
      400,
      'INVALID_SIGNATURE_DIMENSIONS',
      `Signature image dimensions must be at most ${MAX_INPUT_WIDTH}x${MAX_INPUT_HEIGHT}px.`
    );
  }

  return buffer;
}

/**
 * Pure-JS PNG signature normalization pipeline:
 * 1. Validates PNG magic bytes & safe IHDR dimensions.
 * 2. Applies grayscale luminance thresholding (150-230) to remove paper/background.
 * 3. Renders crisp dark ink (#0f172a) with smooth edge alpha on transparent background.
 * 4. Trims whitespace padding and scales proportionally within 600x200px.
 * 5. Computes SHA-256 hex digest of the stored PNG buffer.
 */
export function processSignaturePng(
  imageBase64: string,
  thresholdInput: number
): ProcessedSignatureResult {
  const threshold = Math.max(
    SIGNATURE_THRESHOLD_MIN,
    Math.min(SIGNATURE_THRESHOLD_MAX, Math.round(thresholdInput))
  );
  const inputBuf = decodePngDataUrlOrBase64(imageBase64);

  let decoded: PNG;
  try {
    decoded = PNG.sync.read(inputBuf);
  } catch {
    throw new ApiError(400, 'INVALID_SIGNATURE_PNG', 'Could not decode signature PNG image.');
  }

  const { width: srcW, height: srcH, data } = decoded;
  const inkAlpha = new Uint8Array(srcW * srcH);
  const featherBand = 22;

  let minX = srcW;
  let minY = srcH;
  let maxX = -1;
  let maxY = -1;
  let inkPixels = 0;

  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const idx = (y * srcW + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      // Composite transparent pixels over pure white before luminance calculation
      const alphaNorm = a / 255;
      const effR = r * alphaNorm + 255 * (1 - alphaNorm);
      const effG = g * alphaNorm + 255 * (1 - alphaNorm);
      const effB = b * alphaNorm + 255 * (1 - alphaNorm);
      const luminance = 0.299 * effR + 0.587 * effG + 0.114 * effB;

      let outA = 0;
      if (luminance <= threshold - featherBand) {
        outA = 255;
      } else if (luminance < threshold) {
        outA = Math.round(((threshold - luminance) / featherBand) * 255);
      }

      if (outA > 20) {
        inkAlpha[y * srcW + x] = outA;
        inkPixels += 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (inkPixels === 0 || maxX < minX || maxY < minY) {
    throw new ApiError(
      400,
      'EMPTY_SIGNATURE_IMAGE',
      'No signature ink detected at this threshold. Try raising the threshold slider or drawing thicker strokes.'
    );
  }

  const cropX = Math.max(0, minX - TRIM_PADDING);
  const cropY = Math.max(0, minY - TRIM_PADDING);
  const cropW = Math.min(srcW - cropX, maxX - minX + 1 + TRIM_PADDING * 2);
  const cropH = Math.min(srcH - cropY, maxY - minY + 1 + TRIM_PADDING * 2);

  const scale = Math.min(1, MAX_OUTPUT_WIDTH / cropW, MAX_OUTPUT_HEIGHT / cropH);
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const outPng = new PNG({ width: outW, height: outH });
  // Crisp deep slate/navy ink (#0f172a)
  const inkR = 15;
  const inkG = 23;
  const inkB = 42;

  for (let y = 0; y < outH; y++) {
    const sy0 = Math.floor(y / scale);
    const sy1 = Math.max(sy0 + 1, Math.min(cropH, Math.ceil((y + 1) / scale)));
    for (let x = 0; x < outW; x++) {
      const sx0 = Math.floor(x / scale);
      const sx1 = Math.max(sx0 + 1, Math.min(cropW, Math.ceil((x + 1) / scale)));

      let sumA = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        const srcRowOffset = (cropY + sy) * srcW;
        for (let sx = sx0; sx < sx1; sx++) {
          sumA += inkAlpha[srcRowOffset + cropX + sx];
          count += 1;
        }
      }
      const avgA = count > 0 ? Math.round(sumA / count) : 0;
      const outIdx = (y * outW + x) * 4;
      outPng.data[outIdx] = inkR;
      outPng.data[outIdx + 1] = inkG;
      outPng.data[outIdx + 2] = inkB;
      outPng.data[outIdx + 3] = avgA;
    }
  }

  const outputBuffer = PNG.sync.write(outPng);
  const sha256Hex = crypto.createHash('sha256').update(outputBuffer).digest('hex');

  return {
    buffer: outputBuffer,
    width: outW,
    height: outH,
    sha256Hex,
    inkCoverageRatio: Number((inkPixels / (cropW * cropH)).toFixed(4)),
  };
}
