import { demoProject, stagingImageBucket, stagingProject } from './target';

const project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
export const privatePhotosEnabled =
  project === demoProject ||
  (project === stagingProject &&
    process.env.NEXT_PUBLIC_HEA_STAGING_PHOTOS === stagingImageBucket);
export const stagingSignInOrigin =
  project === stagingProject
    ? process.env.NEXT_PUBLIC_HEA_STAGING_SIGN_IN_ORIGIN
    : undefined;
export const signInMethodsEnabled =
  project === demoProject || !!stagingSignInOrigin;
