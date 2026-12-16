import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import type { User } from 'firebase/auth';
import {
  catalog,
  detectLocale,
  type IKey,
  type ITranslate,
} from '../boarding/catalog';
import type { ILocale } from '../boarding/dates';
import type { ISession } from '../boarding/model';

const preference = 'hea.language';
type ILanguage = { lang: ILocale; t: ITranslate; switchLanguage: () => void };
const LocaleContext = createContext<ILanguage | null>(null);
type IUserContext = ISession & {
  user: User;
  refreshSession: () => Promise<void>;
  notify: (key: IKey) => void;
};
const UserContext = createContext<IUserContext | null>(null);

const subscribe = () => () => {};
function initialLanguage() {
  let saved = null;
  try {
    saved = localStorage.getItem(preference);
  } catch {}
  return detectLocale(saved, navigator.languages ?? [navigator.language]);
}
export function LocaleProvider({ children }: PropsWithChildren) {
  const detected = useSyncExternalStore(
    subscribe,
    initialLanguage,
    () => 'he' as const,
  );
  const [chosen, setChosen] = useState<ILocale>();
  const lang = chosen ?? detected;
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
  }, [lang]);
  function switchLanguage() {
    const next = lang === 'he' ? 'en' : 'he';
    setChosen(next);
    try {
      localStorage.setItem(preference, next);
    } catch {}
  }
  return (
    <LocaleContext.Provider
      value={{
        lang,
        t: (key) => catalog[key]?.[lang] ?? catalog.unavailable[lang],
        switchLanguage,
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
}
export function useLanguage() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('Missing locale provider');
  return value;
}
export function useUserContext() {
  const value = useContext(UserContext);
  if (!value) throw new Error('Missing account provider');
  return { ...value, ...useLanguage() };
}
export const UserProvider = UserContext.Provider;
