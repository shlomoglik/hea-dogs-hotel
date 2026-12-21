export const privateImageTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export const privateImageMaxBytes = 512 * 1024;
export type PrivateImage = { mime: 'image/webp'; base64: string };
