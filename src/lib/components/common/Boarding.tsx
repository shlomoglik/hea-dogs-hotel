import Link from 'next/link';
import {
  useState,
  type ReactNode,
  type ComponentProps,
  type PropsWithChildren,
} from 'react';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import LanguageIcon from '@mui/icons-material/Language';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useLanguage } from '@/lib/context/userContext';
import { displayDay, languageTag } from '@/lib/boarding/dates';
import { failure } from '@/lib/boarding/client';
import type { IKey } from '@/lib/boarding/catalog';
import type { IErrorCode, IStatus } from '@/lib/boarding/model';

export function Brand() {
  return (
    <span className='brand' dir='ltr'>
      <svg viewBox='0 0 48 48' width='43' height='43' aria-hidden='true'>
        <rect width='48' height='48' rx='15' fill='currentColor' />
        <g
          stroke='#fffaf0'
          strokeWidth='2.65'
          fill='none'
          strokeLinecap='round'
          strokeLinejoin='round'
        >
          <path d='M10 21L24 10l14 11M15 21l-3 8c0 4 5 5 6 0m15-8 3 8c0 4-5 5-6 0M16 31c1 8 15 8 16 0' />
          <path d='M20 24h.4m7.2 0h.4m-5.2 5h2.4L24 30z' />
        </g>
      </svg>
      <span>
        HEA <small>Dogs Hotel</small>
      </span>
    </span>
  );
}
export function LanguageButton() {
  const { switchLanguage, t } = useLanguage();
  return (
    <button className='language' onClick={switchLanguage} type='button'>
      <LanguageIcon fontSize='small' />
      {t('language')}
    </button>
  );
}
export function Loading() {
  const { t } = useLanguage();
  return (
    <div className='loading' role='status'>
      <CircularProgress size={23} />
      {t('loading')}
    </div>
  );
}
export function Problem({ code, retry }: { code?: IKey; retry?: () => void }) {
  const { t } = useLanguage();
  if (!code) return null;
  return (
    <Alert
      severity='error'
      action={
        retry ? (
          <Button color='inherit' onClick={retry}>
            {t('retry')}
          </Button>
        ) : undefined
      }
    >
      {t(code)}
    </Alert>
  );
}
export function Loaded<T>({
  resource,
  children,
}: {
  resource: { data?: T; error?: IErrorCode; refresh: () => void };
  children: (data: T) => ReactNode;
}) {
  if (resource.error)
    return <Problem code={resource.error} retry={resource.refresh} />;
  if (resource.data === undefined) return <Loading />;
  return <>{children(resource.data)}</>;
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<IKey>();
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}
export function Heading({
  title,
  children,
  subtitle,
}: {
  title: IKey;
  children?: ReactNode;
  subtitle?: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <header className='heading'>
      <div>
        <h1>{t(title)}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}
export function Refresh({ onClick }: { onClick: () => void }) {
  const { t } = useLanguage();
  return (
    <button
      title={t('refresh')}
      aria-label={t('refresh')}
      className='iconButton'
      onClick={onClick}
      type='button'
    >
      <RefreshIcon />
    </button>
  );
}
export function PrimaryLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Button component={Link} href={href} variant='contained'>
      {children}
    </Button>
  );
}
export function Field({
  label,
  wide,
  ...props
}: ComponentProps<'input'> & { label: IKey; wide?: boolean }) {
  const { t, lang } = useLanguage();
  const dateLike = props.type === 'date' || props.type === 'time';
  const selected = typeof props.value === 'string' ? props.value : '';
  return (
    <label className={wide ? 'field wide' : 'field'}>
      <span>
        {t(label)}
        {props.required ? ' *' : ''}
      </span>
      {dateLike ? (
        <span className='calendarInput'>
          <input lang={languageTag(lang)} {...props} />
          {selected && (
            <span aria-hidden='true' className='chosenDate'>
              {props.type === 'date' ? displayDay(selected, lang) : selected}
            </span>
          )}
        </span>
      ) : (
        <input {...props} />
      )}
    </label>
  );
}
export function Notes({
  label,
  ...props
}: ComponentProps<'textarea'> & { label: IKey }) {
  const { t } = useLanguage();
  return (
    <label className='field wide'>
      <span>{t(label)}</span>
      <textarea dir='auto' rows={3} maxLength={2000} {...props} />
    </label>
  );
}
export function SelectField({
  label,
  children,
  ...props
}: ComponentProps<'select'> & { label: IKey }) {
  const { t } = useLanguage();
  return (
    <label className='field'>
      <span>
        {t(label)}
        {props.required ? ' *' : ''}
      </span>
      <select {...props}>{children}</select>
    </label>
  );
}
export function Status({ value }: { value: IStatus }) {
  const { t } = useLanguage();
  return <span className={'status ' + value}>{t(value)}</span>;
}
export function Panel({
  title,
  children,
  action,
}: {
  title: IKey;
  children: ReactNode;
  action?: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <section className='panel'>
      <div className='spread'>
        <h2>{t(title)}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function FormActions({
  children,
  error,
  busy,
  cancel,
}: {
  children: ReactNode;
  error?: IKey;
  busy: boolean;
  cancel?: string;
}) {
  const { t } = useLanguage();
  return (
    <div className='stack small'>
      <Problem code={error} />
      <div className='actions'>
        {children}
        {cancel && <Link href={cancel}>{t('cancel')}</Link>}
        {busy && <CircularProgress size={20} />}
      </div>
    </div>
  );
}
export function Detail({
  label,
  children,
}: PropsWithChildren<{ label: IKey }>) {
  const { t } = useLanguage();
  if (!children) return null;
  return (
    <div className='detail'>
      <dt>{t(label)}</dt>
      <dd dir='auto'>{children}</dd>
    </div>
  );
}
