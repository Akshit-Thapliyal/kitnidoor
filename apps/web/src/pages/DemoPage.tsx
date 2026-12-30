import { DEMO_SLUG } from '@kitnidoor/shared';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { LiveBuses } from '../components/LiveBuses.tsx';

/** What a dispatcher sees, without the parts that change anything. */
export function DemoPage() {
  return (
    <div className="page">
      <DemoNotice slug={null} />
      <h1>City buses, Visakhapatnam</h1>
      <LiveBuses slug={DEMO_SLUG} canEnd={false} />
    </div>
  );
}
