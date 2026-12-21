import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import Image from 'next/image';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Skeleton from '@mui/material/Skeleton';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import AddPhotoAlternateOutlined from '@mui/icons-material/AddPhotoAlternateOutlined';
import { api, useResource } from '@/lib/boarding/client';
import {
  privateImageMaxBytes,
  privateImageTypes,
  type PrivateImage,
} from '@/lib/boarding/privateImage';
import { useUserContext } from '@/lib/context/userContext';
import { Panel, Problem, useAction } from '../common/Boarding';
import styles from './ProfileAvatar.module.css';

const path = 'user/avatar';
type Change =
  | { action: 'remove' }
  | { action: 'replace'; image: { mime: string; base64: string } };

export default function ProfileAvatar() {
  const { user, t, lang } = useUserContext();
  const resource = useResource<{ image: PrivateImage | null }>(user, path);
  const action = useAction();
  const file = useRef<HTMLInputElement>(null);
  const title = useId();
  const [confirm, setConfirm] = useState(false);
  const [preview, setPreview] = useState<{ base64: string; url?: string }>();
  const data = resource.data?.image;
  const base64 = data?.base64;
  const mime = data?.mime;
  const loading = !resource.data && !resource.error;
  const disabled = !resource.data || action.busy;

  const current = base64 && preview?.base64 === base64 ? preview : undefined;
  const source = current?.url;
  const decodeError = !!current && !source;

  useEffect(() => {
    if (!base64) return;
    let active = true;
    let url: string | undefined;
    queueMicrotask(() => {
      if (!active) return;
      try {
        if (mime !== 'image/webp') throw new Error('Unexpected image format');
        const bytes = Uint8Array.from(atob(base64), (char) =>
          char.charCodeAt(0),
        );
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      } catch {
        // Display the stable placeholder and the existing read error feedback.
      }
      setPreview({ base64, url });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [base64, mime]);

  async function change(input: Change) {
    await api(user, path + '/update', 'POST', input, crypto.randomUUID());
    setConfirm(false);
    await resource.refresh();
  }

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const image = event.target.files?.[0];
    event.target.value = '';
    if (!image) return;
    if (
      !privateImageTypes.some((mime) => mime === image.type) ||
      !image.size ||
      image.size > privateImageMaxBytes
    ) {
      action.setError('avatarInvalid');
      return;
    }
    void action.run(async () => {
      const bytes = new Uint8Array(await image.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await change({
        action: 'replace',
        image: { mime: image.type, base64: btoa(binary) },
      });
    });
  }

  return (
    <div className={styles.section}>
      <Panel title='avatarTitle'>
        <div className={styles.layout} aria-busy={loading || action.busy}>
          <div className={styles.frame}>
            {loading || (data && !source && !decodeError) ? (
              <Skeleton variant='circular' width={88} height={88} />
            ) : data && source && !decodeError ? (
              <Image
                src={source}
                alt={t('avatarTitle')}
                width={88}
                height={88}
                unoptimized
                onError={() => setPreview({ base64: data.base64 })}
              />
            ) : (
              <span role='img' aria-label={t('avatarEmpty')}>
                <PersonOutlineRounded />
              </span>
            )}
          </div>
          <div className={styles.controls}>
            <div className={styles.actions}>
              <input
                type='file'
                hidden
                tabIndex={-1}
                aria-label={t('avatarFile')}
                ref={file}
                accept={privateImageTypes.join(',')}
                onChange={upload}
              />
              <Button
                type='button'
                variant='contained'
                disabled={disabled}
                startIcon={<AddPhotoAlternateOutlined />}
                onClick={() => file.current?.click()}
              >
                {t(data ? 'avatarReplace' : 'avatarAdd')}
              </Button>
              {data && (
                <Button
                  type='button'
                  disabled={disabled}
                  onClick={() => {
                    action.setError(undefined);
                    setConfirm(true);
                  }}
                >
                  {t('avatarRemove')}
                </Button>
              )}
            </div>
            <small>{t('avatarLimits')}</small>
            <Problem code={resource.error} retry={resource.refresh} />
            {decodeError && <Problem code='unavailable' />}
            {!confirm && (
              <Problem
                code={
                  action.error === 'invalid' ? 'avatarInvalid' : action.error
                }
              />
            )}
            {action.busy && <small aria-live='polite'>{t('loading')}</small>}
          </div>
        </div>
        <Dialog
          open={confirm}
          onClose={() => !action.busy && setConfirm(false)}
          aria-labelledby={title}
          dir={lang === 'he' ? 'rtl' : 'ltr'}
        >
          <DialogTitle id={title}>{t('avatarRemove')}</DialogTitle>
          <DialogContent>
            <p>{t('avatarConfirm')}</p>
            <Problem code={action.error} />
          </DialogContent>
          <DialogActions>
            <Button
              type='button'
              disabled={action.busy}
              onClick={() => setConfirm(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type='button'
              color='error'
              disabled={action.busy}
              onClick={() =>
                void action.run(() => change({ action: 'remove' }))
              }
            >
              {t('confirmAction')}
            </Button>
          </DialogActions>
        </Dialog>
      </Panel>
    </div>
  );
}
