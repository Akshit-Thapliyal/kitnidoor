import { DEMO_SLUG } from '@kitnidoor/shared';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Panel } from '../stage/Panel.tsx';

/** What a dispatcher sees, without the parts that change anything. */
export function DemoPage() {
  const { t } = useI18n();
  return (
    <Panel title="Sample buses, Dehradun" back={{ to: '/', label: t('city.home') }}>
      <DemoNotice view="dispatcher" />
      <LiveBuses slug={DEMO_SLUG} canEnd={false} />
    </Panel>
  );
}
