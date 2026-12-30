import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Skeleton from '@mui/material/Skeleton';
import Switch from '@mui/material/Switch';
import { useUserContext } from '@/lib/context/userContext';
import { api, useResource } from '@/lib/boarding/client';
import { Panel, Problem, useAction } from '../common/Boarding';

const path = 'admin/notifications/preference';

export function ManagerNotificationPreference() {
  const { user, t, notify } = useUserContext();
  const resource = useResource<{ enabled: boolean }>(user, path);
  const action = useAction();
  const loading = !resource.data && !resource.error;
  return (
    <Panel title='managerNotificationSettings'>
      <div className='stack small'>
        <p>{t('managerNotificationDemoHelp')}</p>
        <Box sx={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>
          {loading ? (
            <Skeleton
              role='status'
              aria-label={t('loading')}
              width={180}
              height={32}
            />
          ) : (
            <FormControlLabel
              label={t('managerNotificationOptIn')}
              control={
                <Switch
                  checked={resource.data?.enabled ?? false}
                  disabled={action.busy || !resource.data}
                  onChange={(_, enabled) =>
                    void action.run(async () => {
                      await api(user, path, 'PATCH', { enabled });
                      await resource.refresh();
                      notify('saved');
                    })
                  }
                />
              }
            />
          )}
        </Box>
        <Problem code={resource.error} retry={resource.refresh} />
        <Problem code={action.error} />
      </div>
    </Panel>
  );
}
