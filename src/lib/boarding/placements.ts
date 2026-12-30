import { z } from 'zod';
import { keySchema, revisionSchema } from './model';
import type { IKennel } from './kennels';

export const placementCommand = z.strictObject({
  ownerId: keySchema,
  bookingId: keySchema,
  dogId: keySchema,
  bookingRevision: revisionSchema,
  intervalId: keySchema.nullable(),
  kennelId: keySchema,
  kennelRevision: revisionSchema,
  occupancyRevision: revisionSchema,
  requestId: z.uuid(),
  override: z
    .strictObject({
      confirmed: z.literal(true),
      reason: z
        .string()
        .trim()
        .min(1)
        .max(500)
        .regex(/[^\s\p{Cf}\p{Cc}]/u),
      capacity: z.number().int().positive(),
      targetCount: z.number().int().positive(),
    })
    .optional(),
});
export type IPlacementCommand = z.infer<typeof placementCommand>;
export type IGuest = Pick<
  IPlacementCommand,
  'ownerId' | 'bookingId' | 'dogId' | 'bookingRevision' | 'intervalId'
> & {
  dogName: string;
  ownerName: string;
  kennelId: string | null;
  blocked: boolean;
};
export type IRoom = IKennel & { occupancyRevision: number; count: number };
export type IBoard = { rooms: IRoom[]; guests: IGuest[] };
