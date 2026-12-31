import { DEMO_RECORDED_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { useSearchParams } from 'react-router';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';

/** What a dispatcher sees, without the parts that change anything. */
export function DemoPage() {
  const [params] = useSearchParams();
  const isRecorded = params.get('city') === 'recorded';
  const slug = isRecorded ? DEMO_RECORDED_SLUG : DEMO_SLUG;
  return (
    <div className="page wide">
      <h1>{isRecorded ? 'City buses, Visakhapatnam' : 'Sample city buses, Delhi'}</h1>
      <DemoNotice slug={slug} view="dispatcher" />
      <LiveBuses key={slug} slug={slug} canEnd={false} />
    </div>
  );
}
