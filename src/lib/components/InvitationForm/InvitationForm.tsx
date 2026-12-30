import { StayField } from '../common/StayField';
import { calendarDate, errorField, stayValues } from '@/lib/boarding/formDates';
import { AgreementChoice } from '../Agreements/Agreements';
import {
  matchesCopy,
  type IOffer,
  type IAcceptance,
} from '@/lib/boarding/agreement';
import DateFlags from '../Invitations/DateFlags';
import type { IFlag } from '@/lib/boarding/calendar';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/router';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import AddRounded from '@mui/icons-material/AddRounded';
import { useUserContext } from '@/lib/context/userContext';
import { api, useResource } from '@/lib/boarding/client';
import { ServiceLabel } from '../Invitations/ServiceLabel';
import {
  dateError,
  hotelDay,
  serviceFor,
  type Service,
} from '@/lib/boarding/dates';
import { requestSchema, type IBooking, type IDog } from '@/lib/boarding/model';
import { ContactFields } from '../UserProfileForm';
import DogForm from '../Dogs/DogForm';
import {
  FormActions,
  Loaded,
  Notes,
  Panel,
  useAction,
} from '../common/Boarding';

export default function InvitationForm({
  booking,
  onSaved,
}: {
  booking?: IBooking;
  onSaved?: () => Promise<void>;
}) {
  const { t, lang, user, profile, notify, refreshSession } = useUserContext();
  const router = useRouter();
  const flags = useResource<IFlag[]>(user, 'restrictions');
  const offer = useResource<IOffer>(user, 'agreements?locale=' + lang);
  const [answers, setAnswers] = useState<
    Partial<Record<'he' | 'en', IAcceptance>>
  >({});
  const acknowledged = matchesCopy(offer.data?.copy, answers[lang]);
  const dogs = useResource<IDog[]>(user, 'dogs');
  const [initial] = useState(booking);
  // Retries of this form share a key. A new stay gets a fresh one.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [selected, setSelected] = useState(
    () => initial?.dogs.map((d) => d.id) ?? [],
  );
  const [showDog, setShowDog] = useState(false);
  const action = useAction();
  const [entered, setEntered] = useState(() => ({
    startDate: initial?.startDate ?? '',
    sHour: initial?.sHour ?? '',
    endDate: initial?.endDate ?? '',
    eHour: initial?.eHour ?? '',
  }));
  const [service, setService] = useState<Service>(() =>
    initial && serviceFor(initial) === 'dayCare' ? 'dayCare' : 'boarding',
  );
  const dayCare = service === 'dayCare';
  // Keep the last overnight end date while editing a single-date visit.
  const effective = (raw: typeof entered) =>
    stayValues(dayCare ? { ...raw, endDate: raw.startDate } : raw);
  const dates = effective(entered);
  function validate(stay: typeof dates) {
    const error = dateError(stay, hotelDay());
    if (
      !dayCare &&
      stay.startDate === stay.endDate &&
      (!error || error === 'sameDayTimes')
    )
      return 'boardingHelp';
    return error;
  }

  const invalidField = errorField(dates, action.error);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft =
      (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ===
      'draft';
    const values = Object.fromEntries(new FormData(event.currentTarget));
    delete values.serviceChoice;
    const input = {
      ...values,
      ...dates,
      dogIds: selected,
      ...(!draft && acknowledged ? { acknowledgement: answers[lang] } : {}),
      status: draft ? 'draft' : 'send_for_confirmation',
    };
    const problem = validate(dates);
    if (problem) {
      action.setError(problem);
      const key = errorField(dates, problem);
      const field = key && event.currentTarget.elements.namedItem(key);
      if (field instanceof HTMLInputElement) field.focus();
      return;
    }
    if (!selected.length) return action.setError('invalidDog');
    if (!draft && !offer.data) return action.setError('unavailable');
    if (!draft && offer.data?.required && !acknowledged)
      return action.setError(
        offer.data.copy ? 'agreementRequired' : 'noApprovedAgreement',
      );
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) return action.setError('invalid');
    void action.run(async () => {
      const result = initial
        ? await api<{ id: string }>(user, 'invitation/update', 'PATCH', {
            ...parsed.data,
            locale: lang,
            id: initial.id,
            revision: initial.revision,
          })
        : await api<{ id: string }>(user, 'invitation/create', 'POST', {
            ...parsed.data,
            locale: lang,
            idempotencyKey,
          });
      await refreshSession();
      if (onSaved) await onSaved();
      else await router.push('/app/invitations/' + result.id);
      notify(draft ? 'draftSaved' : 'sent');
    });
  }
  return (
    <>
      <form className='stack' noValidate onSubmit={submit}>
        <Panel
          title='chooseDogs'
          action={
            <Button type='button' onClick={() => setShowDog(true)}>
              <AddRounded />
              {t('addDog')}
            </Button>
          }
        >
          <Loaded resource={dogs}>
            {(items) =>
              items.length ? (
                <div className='cards'>
                  {items.map((dog) => (
                    <label className='dogOption' key={dog.id}>
                      <input
                        type='checkbox'
                        checked={selected.includes(dog.id)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, dog.id]
                              : selected.filter((id) => id !== dog.id),
                          )
                        }
                      />
                      <span>
                        <b dir='auto'>{dog.dogName}</b>
                        <small dir='auto'>{dog.dogBread}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p>{t('noDogsHelp')}</p>
              )
            }
          </Loaded>
        </Panel>
        <Panel title='stayDates'>
          <fieldset
            className='stack small'
            style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
          >
            <legend>{t('service')}</legend>
            <div className='actions'>
              {(['dayCare', 'boarding'] as const).map((value) => (
                <label key={value} className='dogOption'>
                  <input
                    type='radio'
                    name='serviceChoice'
                    value={value}
                    checked={service === value}
                    onChange={() => {
                      setService(value);
                      action.setError(undefined);
                    }}
                  />
                  <ServiceLabel service={value} />
                </label>
              ))}
            </div>
            <p aria-live='polite'>
              {t(dayCare ? 'dayCareHelp' : 'boardingHelp')}
            </p>
          </fieldset>
          <div className='fields'>
            {(['startDate', 'sHour', 'endDate', 'eHour'] as const).map(
              (key) => {
                if (dayCare && key === 'endDate') return null;
                const arrival = key === 'startDate' || key === 'sHour';
                const updateDates = (next: typeof entered) => {
                  if (invalidField)
                    action.setError(validate(effective(next)) ?? undefined);
                  setEntered(next);
                };
                return (
                  <StayField
                    key={key}
                    label={key}
                    required={dayCare}
                    error={invalidField === key ? action.error : undefined}
                    value={entered[key]}
                    handoff={arrival ? 'arrival' : 'pickup'}
                    forTime={arrival ? dates.sHour : dates.eHour}
                    opposite={
                      dayCare
                        ? undefined
                        : {
                            date: arrival ? dates.endDate : dates.startDate,
                            time: arrival ? dates.eHour : dates.sHour,
                            apply: ({ date, time }) =>
                              updateDates(
                                arrival
                                  ? { ...entered, startDate: date, sHour: time }
                                  : { ...entered, endDate: date, eHour: time },
                              ),
                          }
                    }
                    forDate={
                      key === 'sHour'
                        ? (calendarDate(entered.startDate) ?? undefined)
                        : key === 'eHour'
                          ? (calendarDate(dates.endDate) ?? undefined)
                          : undefined
                    }
                    reference={
                      key === 'endDate'
                        ? (calendarDate(entered.startDate) ?? undefined)
                        : undefined
                    }
                    onChange={(value) =>
                      updateDates({ ...entered, [key]: value })
                    }
                  />
                );
              },
            )}
          </div>
          <p>{t('localTime')}</p>
          <Loaded resource={flags}>
            {(rules) => <DateFlags rules={rules} stay={dates} />}
          </Loaded>
        </Panel>
        <Panel title='contact'>
          <ContactFields profile={initial ?? profile} />
          <Notes label='notes' name='notes' defaultValue={initial?.notes} />
        </Panel>
        <Loaded resource={offer}>
          {(current) => (
            <AgreementChoice
              offer={current}
              checked={acknowledged}
              change={(checked) => {
                const copy = current.copy;
                setAnswers((old) => ({
                  ...old,
                  [lang]:
                    checked && copy
                      ? {
                          locale: lang,
                          version: copy.version,
                          digest: copy.digest,
                        }
                      : undefined,
                }));
                action.setError(undefined);
              }}
            />
          )}
        </Loaded>
        {((offer.data?.required && !offer.data.copy) ||
          action.error === 'agreementChanged' ||
          action.error === 'agreementRequired' ||
          action.error === 'noApprovedAgreement') && (
          <Button
            type='button'
            onClick={() => {
              action.setError(undefined);
              void offer.refresh();
            }}
          >
            {t('reloadAgreement')}
          </Button>
        )}
        <FormActions
          error={invalidField ? undefined : action.error}
          busy={action.busy}
          cancel='/app/invitations'
        >
          <Button
            type='submit'
            variant='contained'
            disabled={
              action.busy ||
              !offer.data ||
              (offer.data.required && !offer.data.copy)
            }
          >
            {t('submit')}
          </Button>
          <Button
            type='submit'
            value='draft'
            variant='outlined'
            disabled={action.busy}
          >
            {t('saveDraft')}
          </Button>
        </FormActions>
      </form>
      <Dialog
        open={showDog}
        fullWidth
        maxWidth='sm'
        onClose={() => setShowDog(false)}
      >
        <DialogTitle>{t('addDog')}</DialogTitle>
        <DialogContent>
          <DogForm
            onCancel={() => setShowDog(false)}
            onSaved={async (id) => {
              await dogs.refresh();
              setSelected((current) => [...current, id]);
              setShowDog(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
