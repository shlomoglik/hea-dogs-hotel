import { demoProject } from '../firebase/target';
import type { IStatus, IRole } from './model';

export const capabilities = [
  'deskRead',
  'bookingDecide',
  'stayCare',
  'notifyReview',
  'placeDogs',
  'manageKennels',
  'manageRestrictions',
  'manageHours',
  'manageBreeds',
  'termsRead',
  'termsEdit',
  'termsPublish',
  'termsPolicy',
] as const;
export type Capability = (typeof capabilities)[number];
export const presets = {
  staff: ['deskRead', 'bookingDecide', 'stayCare'],
  termsAuthor: ['termsRead', 'termsEdit'],
  termsPublisher: ['termsRead', 'termsPublish'],
} satisfies Record<string, Capability[]>;
export const needs: Partial<Record<Capability, Capability>> = {
  bookingDecide: 'deskRead',
  stayCare: 'deskRead',
  notifyReview: 'deskRead',
  placeDogs: 'deskRead',
  manageKennels: 'deskRead',
  manageRestrictions: 'deskRead',
  termsEdit: 'termsRead',
  termsPublish: 'termsRead',
  termsPolicy: 'termsRead',
};
export type Access = { role: IRole; capabilities: Capability[] };
export type AccountAccess = Access & {
  uid: string;
  name: string;
  email: string;
  disabled: boolean;
  revision: number;
  supported: boolean;
};
export type Directory = { items: AccountAccess[]; next?: string };
export const decisionKey = (status: IStatus) =>
  status === 'checked_in' || status === 'done' ? 'stayCare' : 'bookingDecide';
export function settingsAllowed({ role, capabilities: c }: Access) {
  return (
    role === 'admin' ||
    (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject &&
      c.includes('notifyReview')) ||
    c.some((k) =>
      [
        'manageKennels',
        'manageHours',
        'manageBreeds',
        'manageRestrictions',
        'termsRead',
      ].includes(k),
    )
  );
}
export function allowedPage(path: string, access: Access) {
  const { role, capabilities: c } = access;
  if (!path.startsWith('/app/admin')) return true;
  if (!path.startsWith('/app/admin/settings')) return c.includes('deskRead');
  switch (path) {
    case '/app/admin/settings':
      return settingsAllowed(access);
    case '/app/admin/settings/hours':
      return c.includes('manageHours');
    case '/app/admin/settings/breeds':
      return c.includes('manageBreeds');
    case '/app/admin/settings/booking-notification':
      return (
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === demoProject &&
        c.includes('notifyReview')
      );
    case '/app/admin/settings/terms':
      return c.includes('termsRead');
    case '/app/admin/settings/access':
      return role === 'admin';
    default:
      return false;
  }
}
