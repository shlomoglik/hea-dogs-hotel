import { useId, useState } from 'react';
import Image from 'next/image';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import PetsOutlined from '@mui/icons-material/PetsOutlined';
import { searchBreedCatalog } from '@/lib/boarding/breedCatalog';
import { offlineBreedCatalog } from '@/lib/boarding/breedCatalogOffline';
import { manifest, thumbnailAssets } from '@/lib/boarding/breedThumbnailAssets';
import { breedCatalogPlaceholderPath } from '@/lib/boarding/breedCatalogSeed';
import {
  manualBreedName,
  type BreedSelection,
} from '@/lib/boarding/breedSelection';
import { useLanguage } from '@/lib/context/userContext';
import styles from './BreedField.module.css';

const photoRows = manifest.rows.filter(({ kind }) => kind === 'local-image');
const photos = new Map(photoRows.map((row) => [row.id, row]));

function BreedPhoto({ id }: { id: string }) {
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);
  const photo = photos.get(id);
  const source = photo?.source;
  const path = thumbnailAssets[id];
  if (failed || !source || !path)
    return (
      <Image
        unoptimized
        src={breedCatalogPlaceholderPath}
        alt=''
        width={44}
        height={44}
      />
    );

  const license = source.licenseUrl
    .replace('https://creativecommons.org/licenses/', 'CC ')
    .replace('https://creativecommons.org/publicdomain/zero/', 'CC0 /')
    .replace(/\/$/, '')
    .replace('/', ' ')
    .toUpperCase();
  return (
    <figure className={styles.photo}>
      <Image
        unoptimized
        src={path}
        alt=''
        loading='lazy'
        width={44}
        height={44}
        onError={() => setFailed(true)}
      />
      <figcaption>
        <bdi>{source.author}</bdi>
        {' · '}
        <a href={source.sourceUrl} target='_blank' rel='noreferrer'>
          {t('breedPhotoSource')}
        </a>
        {' · '}
        <a href={source.licenseUrl} target='_blank' rel='noreferrer' dir='ltr'>
          {license}
        </a>
        <br />
        {t('breedPhotoChanges')}
      </figcaption>
    </figure>
  );
}

export default function BreedField({
  initial = '',
  onSelect,
}: {
  initial?: string;
  onSelect: (selection: BreedSelection) => void;
}) {
  const { t, lang } = useLanguage();
  const labelId = useId();
  const valueId = useId();
  const titleId = useId();
  const errorId = useId();
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [manual, setManual] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [invalid, setInvalid] = useState(false);

  function show() {
    setQuery('');
    setManual(false);
    setManualValue('');
    setInvalid(false);
    setOpen(true);
  }

  function select(breed: string, selection: BreedSelection) {
    onSelect(selection);
    setValue(breed);
    setOpen(false);
  }

  function selectManual() {
    const parsed = manualBreedName.safeParse(manualValue);
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    select(parsed.data, { origin: 'manual' });
  }

  const matches =
    open && !manual ? searchBreedCatalog(offlineBreedCatalog, query, lang) : [];
  return (
    <div className='field'>
      <span id={labelId}>{t('dogBread')}</span>
      <input type='hidden' name='dogBread' value={value} />
      <button
        className={styles.trigger}
        type='button'
        aria-labelledby={labelId + ' ' + valueId}
        aria-haspopup='dialog'
        aria-expanded={open}
        onClick={show}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            show();
          }
        }}
      >
        <PetsOutlined fontSize='small' />
        <bdi id={valueId}>{value || t('select')}</bdi>
        <ExpandMoreRounded fontSize='small' />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth='xs'
        dir={lang === 'he' ? 'rtl' : 'ltr'}
        aria-labelledby={titleId}
      >
        <DialogTitle id={titleId}>{t('chooseBreed')}</DialogTitle>
        <DialogContent dividers className={styles.content}>
          {manual ? (
            <label className='field' key='manual'>
              <span>{t('manualBreedName')}</span>
              <input
                autoFocus
                dir='auto'
                maxLength={160}
                value={manualValue}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? errorId : undefined}
                onChange={(event) => {
                  setManualValue(event.target.value);
                  setInvalid(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    selectManual();
                  }
                }}
              />
              {invalid && (
                <span role='alert' id={errorId}>
                  {t('invalidBreedName')}
                </span>
              )}
            </label>
          ) : (
            <>
              <label className='field' key='search'>
                <span>{t('searchBreeds')}</span>
                <input
                  autoFocus
                  dir='auto'
                  maxLength={160}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault();
                  }}
                />
              </label>
              {matches.length === 0 ? (
                <p role='status'>{t('noResults')}</p>
              ) : (
                <Box component='ul' className={styles.results}>
                  {matches.map(({ id, names }) => (
                    <li key={id}>
                      <Button
                        type='button'
                        onClick={() =>
                          select(names[lang].label, { origin: 'catalog', id })
                        }
                      >
                        {names[lang].label}
                      </Button>
                      <BreedPhoto id={id} />
                    </li>
                  ))}
                </Box>
              )}
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          {manual ? (
            <Button type='button' onClick={selectManual}>
              {t('useBreedName')}
            </Button>
          ) : (
            <Button type='button' onClick={() => setManual(true)}>
              {t('manualBreed')}
            </Button>
          )}
          <Button type='button' onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
