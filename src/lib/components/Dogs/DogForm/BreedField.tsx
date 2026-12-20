import { useId, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import { searchBreedCatalog } from '@/lib/boarding/breedCatalog';
import {
  breedCatalogPlaceholderPath,
  breedCatalogSeed,
} from '@/lib/boarding/breedCatalogSeed';
import { useLanguage } from '@/lib/context/userContext';
import { Field } from '../../common/Boarding';

const labels = {
  en: {
    browse: 'Choose a breed from the catalog',
    search: 'Search breeds',
    empty: 'No matching breeds.',
    manual: 'Enter breed manually',
  },
  he: {
    browse: 'בחירת גזע מהקטלוג',
    search: 'חיפוש גזע',
    empty: 'לא נמצאו גזעים תואמים.',
    manual: 'הזנת גזע ידנית',
  },
};

export default function BreedField({ initial = '' }: { initial?: string }) {
  const { t, lang } = useLanguage();
  const copy = labels[lang];
  const titleId = useId();
  const manualInput = useRef<HTMLInputElement>(null);
  const returnToInput = useRef(false);
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matches = open ? searchBreedCatalog(breedCatalogSeed, query, lang) : [];

  return (
    <div className='stack small'>
      <Field
        ref={manualInput}
        required
        name='dogBread'
        label='dogBread'
        dir='auto'
        maxLength={160}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <Button
        type='button'
        variant='outlined'
        aria-haspopup='dialog'
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
      >
        {copy.browse}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        fullWidth
        maxWidth='xs'
        dir={lang === 'he' ? 'rtl' : 'ltr'}
        aria-labelledby={titleId}
        slotProps={{
          transition: {
            onExited: () => {
              if (returnToInput.current) {
                returnToInput.current = false;
                manualInput.current?.focus();
              }
            },
          },
        }}
      >
        <DialogTitle id={titleId}>{copy.browse}</DialogTitle>
        <DialogContent dividers>
          <TextField
            autoFocus
            fullWidth
            label={copy.search}
            value={query}
            slotProps={{ htmlInput: { dir: 'auto', maxLength: 160 } }}
            onChange={(event) => setQuery(event.target.value)}
          />
          {matches.length === 0 ? (
            <p role='status'>{copy.empty}</p>
          ) : (
            <Box component='ul' sx={{ listStyle: 'none', p: 0, m: 0, mt: 1 }}>
              {matches.map(({ id, names }) => (
                <li key={id}>
                  <Button
                    type='button'
                    fullWidth
                    sx={{ justifyContent: 'start', textAlign: 'start' }}
                    onClick={() => {
                      setValue(names[lang].label);
                      setOpen(false);
                    }}
                  >
                    <Box
                      component='img'
                      src={breedCatalogPlaceholderPath}
                      alt=''
                      width={28}
                      height={28}
                    />
                    <span>{names[lang].label}</span>
                  </Button>
                </li>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap' }}>
          <Button
            type='button'
            onClick={() => {
              returnToInput.current = true;
              setOpen(false);
            }}
          >
            {copy.manual}
          </Button>
          <Button type='button' onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
