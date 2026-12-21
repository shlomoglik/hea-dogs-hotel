import sharp from 'sharp';
import { z } from 'zod';
import { BoardingError } from '../boarding/model';
import {
  privateImageMaxBytes,
  privateImageTypes,
} from '../boarding/privateImage';
import { photoBucket, serverTarget } from '../firebase/target';

export function requirePrivateImageEmulator() {
  if (
    serverTarget(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, process.env)
      .mode !== 'emulator'
  )
    throw new BoardingError('unavailable', 503);
}

export function privateImageBucket() {
  try {
    return photoBucket(
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      process.env.NEXT_PUBLIC_HEA_STAGING_PHOTOS,
      process.env,
    );
  } catch {
    throw new BoardingError('unavailable', 503);
  }
}

export const photoInput = z.strictObject({
  mime: z.enum(privateImageTypes),
  base64: z
    .string()
    .min(4)
    .max(Math.ceil(privateImageMaxBytes / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

export async function sanitizePrivateImage(input: z.output<typeof photoInput>) {
  const bytes = Buffer.from(input.base64, 'base64');
  if (
    bytes.length > privateImageMaxBytes ||
    bytes.toString('base64') !== input.base64
  )
    throw new BoardingError('invalid');
  try {
    const image = sharp(bytes, {
      limitInputPixels: 12_000_000,
      failOn: 'warning',
    });
    const info = await image.metadata();
    if ('image/' + info.format !== input.mime || (info.pages ?? 1) !== 1)
      throw new Error('Unsupported image');
    const result = await image
      .rotate()
      .resize(1024, 1024, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 75 })
      .toBuffer({ resolveWithObject: true });
    if (result.data.length > 384 * 1024) throw new Error('Image too large');
    return {
      bytes: result.data,
      width: result.info.width,
      height: result.info.height,
    };
  } catch {
    throw new BoardingError('invalid');
  }
}
