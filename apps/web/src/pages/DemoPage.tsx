import { DEMO_SLUG } from '@kitnidoor/shared';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';

/** What a dispatcher sees, without the parts that change anything. */
export function DemoPage() {
  return (
    <div className="page wide">
      <h1>Sample city buses, Delhi</h1>
      <DemoNotice view="dispatcher" />
      <LiveBuses slug={DEMO_SLUG} canEnd={false} />
    </div>
  );
}
