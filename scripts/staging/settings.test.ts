import { loadSettings } from './settings';
test('local Staging settings preserve explicit values including empty opt-outs and isolate ADC', () => {
  const env = {
    HEA_STAGING_PHOTO_BUCKET: '',
    HEA_STAGING_WEB_APP_ID: 'exported',
  };
  loadSettings(
    'HEA_STAGING_ADMIN_UIDS="one, two"\nHEA_STAGING_WEB_APP_ID=file\nHEA_STAGING_PHOTO_BUCKET=unused\nGOOGLE_APPLICATION_CREDENTIALS=unused\nADMIN_UIDS=unused\nHEA_STAGING_STAFF_UIDS=unused',
    env,
  );
  expect(env).toEqual({
    HEA_STAGING_ADMIN_UIDS: 'one, two',
    HEA_STAGING_WEB_APP_ID: 'exported',
    HEA_STAGING_PHOTO_BUCKET: '',
  });
});
