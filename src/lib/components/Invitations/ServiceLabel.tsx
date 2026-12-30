import WbSunnyRounded from '@mui/icons-material/WbSunnyRounded';
import NightsStayRounded from '@mui/icons-material/NightsStayRounded';
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded';
import type { serviceFor } from '@/lib/boarding/dates';
import { useLanguage } from '@/lib/context/userContext';

export function ServiceLabel({
  service,
}: {
  service: ReturnType<typeof serviceFor>;
}) {
  const { t } = useLanguage();
  const Icon =
    service === 'dayCare'
      ? WbSunnyRounded
      : service === 'boarding'
        ? NightsStayRounded
        : HelpOutlineRounded;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <Icon
        fontSize='small'
        sx={{
          color:
            service === 'dayCare'
              ? 'warning.dark'
              : service === 'boarding'
                ? '#61518a'
                : 'inherit',
        }}
      />
      {t(service)}
    </span>
  );
}
