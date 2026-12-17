import Alert from '@mui/material/Alert';
import {
  affected,
  type IFlag,
  type IRestriction,
} from '@/lib/boarding/calendar';
import { dateError, displayDay, type IStay } from '@/lib/boarding/dates';
import { useLanguage } from '@/lib/context/userContext';

export default function DateFlags({
  stay,
  rules,
}: {
  stay: IStay;
  rules: (IFlag | IRestriction)[];
}) {
  const { t, lang } = useLanguage();
  if (dateError(stay)) return null;
  return (
    <>
      {rules
        .filter((rule) => affected(stay, rule))
        .map((rule) => (
          <Alert
            key={rule.day}
            severity={rule.mode === 'review' ? 'warning' : 'error'}
          >
            <b>
              {displayDay(rule.day, lang)} · {t(rule.mode)}
            </b>
            {'reason' in rule ? (
              <p dir='auto'>{rule.reason}</p>
            ) : (
              <p>{t(rule.mode === 'review' ? 'advisory' : 'blocked')}</p>
            )}
          </Alert>
        ))}
    </>
  );
}
