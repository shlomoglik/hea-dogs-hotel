import { useId, type Ref } from 'react';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import { useLanguage } from '@/lib/context/userContext';
import type { IKey } from '@/lib/boarding/catalog';
import { Problem } from './Boarding';
import styles from './ChoiceField.module.css';

type IChoice = {
  label: IKey;
  name: string;
  empty?: IKey;
  options: readonly IKey[];
  required?: boolean;
  inputRef?: Ref<{ focus(): void }>;
  error?: IKey;
  defaultValue?: IKey | '';
  onChange?: (value: string) => void;
};

export function ChoiceField({
  label,
  name,
  empty = 'select',
  options,
  required,
  inputRef,
  error,
  defaultValue = '',
  onChange,
}: IChoice) {
  const { t, lang } = useLanguage();
  const id = useId();
  const errorId = id + '-error';
  return (
    <div className='field'>
      <span>
        <span id={id}>{t(label)}</span>
        {required && <span aria-hidden='true'> *</span>}
      </span>
      <Select<string>
        id={id + '-input'}
        className={styles.control}
        labelId={id}
        inputRef={inputRef}
        error={!!error}
        aria-describedby={error ? errorId : undefined}
        name={name}
        required={required}
        displayEmpty
        defaultValue={defaultValue}
        onChange={(e) => onChange?.(e.target.value)}
        IconComponent={ExpandMoreRounded}
        MenuProps={{
          disableScrollLock: true,
          // On short screens the closing menu can cover the next tap.
          transitionDuration: 0,
          slotProps: {
            paper: {
              className: styles.menu,
              dir: lang === 'he' ? 'rtl' : 'ltr',
              lang,
            },
          },
        }}
      >
        <MenuItem value=''>{t(empty)}</MenuItem>
        {options.map((key) => (
          <MenuItem key={key} value={key}>
            {t(key)}
          </MenuItem>
        ))}
      </Select>
      {error && (
        <div id={errorId}>
          <Problem code={error} />
        </div>
      )}
    </div>
  );
}
