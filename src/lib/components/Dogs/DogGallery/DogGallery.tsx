import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import Image from 'next/image';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Skeleton from '@mui/material/Skeleton';
import AddPhotoAlternateOutlined from '@mui/icons-material/AddPhotoAlternateOutlined';
import PetsOutlined from '@mui/icons-material/PetsOutlined';
import StarRounded from '@mui/icons-material/StarRounded';
import { api, useResource } from '@/lib/boarding/client';
import { useUserContext } from '@/lib/context/userContext';
import { Panel, Problem, useAction } from '../../common/Boarding';
import styles from './DogGallery.module.css';

type Gallery = { primary: string | null; items: { id: string }[] };
type Change =
  | { action: 'add'; primary: boolean; image: { mime: string; base64: string } }
  | { action: 'remove' | 'make-primary'; id: string };

const acceptedMimes = ['image/jpeg', 'image/png', 'image/webp'];

async function encode(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function PrivatePhoto({
  path,
  id,
  cover,
}: {
  path: string;
  id: string;
  cover?: boolean;
}) {
  const { user, t } = useUserContext();
  const [source, setSource] = useState<string>();
  const [problem, setProblem] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    void api<{ mime: string; base64: string }>(
      user,
      path + '?' + new URLSearchParams({ id }),
    )
      .then(({ mime, base64 }) => {
        if (!active) return;
        if (mime !== 'image/webp') throw new Error('Unexpected image format');
        const bytes = Uint8Array.from(atob(base64), (char) =>
          char.charCodeAt(0),
        );
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setSource(url);
      })
      .catch(() => {
        if (active) setProblem(true);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [user, path, id, attempt]);

  if (problem)
    return (
      <Button
        type='button'
        onClick={() => {
          setSource(undefined);
          setProblem(false);
          setAttempt(attempt + 1);
        }}
      >
        {t('dogPhotoRetry')}
      </Button>
    );
  if (!source)
    return <Skeleton className={styles.skeleton} variant='rectangular' />;
  return (
    <Image
      src={source}
      alt={t(cover ? 'dogPhotoCover' : 'dogPhotoAttachment')}
      width={cover ? 440 : 120}
      height={cover ? 300 : 90}
      unoptimized
      onError={() => setProblem(true)}
    />
  );
}

export default function DogGallery({ dogId }: { dogId: string }) {
  const { t, user } = useUserContext();
  const path = 'dogs/' + encodeURIComponent(dogId) + '/photos';
  const resource = useResource<Gallery>(user, path);
  const action = useAction();
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceCover = useRef(false);
  const [remove, setRemove] = useState<string>();
  const removeTitle = useId();
  function confirmRemoval(id: string) {
    action.setError(undefined);
    setRemove(id);
  }
  const gallery = resource.data;
  const primary = gallery?.primary;
  const busy = !gallery || action.busy;
  async function change(change: Change) {
    await api<Gallery>(
      user,
      path + '/update',
      'POST',
      change,
      crypto.randomUUID(),
    );
    setRemove(undefined);
    await resource.refresh();
  }
  function choose(primary: boolean) {
    replaceCover.current = primary;
    fileInput.current?.click();
  }
  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const primary = replaceCover.current;
    event.target.value = '';
    if (!file) return;
    if (
      !acceptedMimes.includes(file.type) ||
      file.size === 0 ||
      file.size > 512 * 1024
    ) {
      action.setError('dogPhotoInvalid');
      return;
    }
    void action.run(async () =>
      change({
        action: 'add',
        primary,
        image: { mime: file.type, base64: await encode(file) },
      }),
    );
  }

  return (
    <Panel title='dogPhotos'>
      <div className={styles.layout} aria-busy={!gallery && !resource.error}>
        <div className={styles.cover}>
          {!gallery && !resource.error ? (
            <Skeleton className={styles.skeleton} variant='rectangular' />
          ) : primary ? (
            <PrivatePhoto key={primary} path={path} id={primary} cover />
          ) : (
            <div className={styles.placeholder}>
              <PetsOutlined />
              <span>{t('dogPhotoEmpty')}</span>
            </div>
          )}
          {primary && (
            <span className={styles.coverLabel}>
              <StarRounded fontSize='inherit' />
              {t('dogPhotoCover')}
            </span>
          )}
        </div>
        <div className={styles.tools}>
          <div className={styles.uploads}>
            <input
              type='file'
              hidden
              tabIndex={-1}
              aria-label={t('dogPhotoFile')}
              ref={fileInput}
              accept={acceptedMimes.join(',')}
              onChange={upload}
            />
            <Button
              type='button'
              variant='contained'
              disabled={busy || gallery.items.length >= 8}
              onClick={() => choose(false)}
            >
              <AddPhotoAlternateOutlined fontSize='small' /> {t('dogPhotoAdd')}
            </Button>
            {primary && (
              <>
                <Button
                  type='button'
                  variant='outlined'
                  disabled={busy}
                  onClick={() => choose(true)}
                >
                  {t('dogPhotoReplace')}
                </Button>
                <Button
                  type='button'
                  disabled={busy}
                  onClick={() => confirmRemoval(primary)}
                >
                  {t('dogPhotoRemoveCover')}
                </Button>
              </>
            )}
          </div>
          <small>{t('dogPhotoLimits')}</small>
          {action.busy && <p aria-live='polite'>{t('loading')}</p>}
          <Problem
            code={action.error === 'invalid' ? 'dogPhotoInvalid' : action.error}
          />
          <Problem code={resource.error} retry={resource.refresh} />
          {gallery?.items.some(({ id }) => id !== primary) && (
            <ul className={styles.attachments}>
              {gallery.items
                .filter(({ id }) => id !== primary)
                .map(({ id }, index) => (
                  <li
                    key={id}
                    aria-label={t('dogPhotoAttachment') + ' ' + (index + 1)}
                  >
                    <div className={styles.thumb}>
                      <PrivatePhoto path={path} id={id} />
                    </div>
                    <div className={styles.photoActions}>
                      <Button
                        type='button'
                        size='small'
                        disabled={busy}
                        onClick={() =>
                          void action.run(() =>
                            change({ action: 'make-primary', id }),
                          )
                        }
                      >
                        {t('dogPhotoMakeCover')}
                      </Button>
                      <Button
                        type='button'
                        size='small'
                        disabled={busy}
                        onClick={() => confirmRemoval(id)}
                      >
                        {t('dogPhotoRemove')}
                      </Button>
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
      <Dialog
        open={!!remove}
        onClose={() => !action.busy && setRemove(undefined)}
        aria-labelledby={removeTitle}
      >
        <DialogTitle id={removeTitle}>{t('dogPhotoRemove')}</DialogTitle>
        <DialogContent>
          <p>{t('dogPhotoConfirm')}</p>
          <Problem code={action.error} />
        </DialogContent>
        <DialogActions>
          <Button
            type='button'
            disabled={action.busy}
            onClick={() => setRemove(undefined)}
          >
            {t('cancel')}
          </Button>
          <Button
            type='button'
            color='error'
            disabled={action.busy}
            onClick={() =>
              remove &&
              void action.run(() => change({ action: 'remove', id: remove }))
            }
          >
            {t('confirmAction')}
          </Button>
        </DialogActions>
      </Dialog>
    </Panel>
  );
}
