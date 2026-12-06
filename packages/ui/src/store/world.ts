// Injection simulation model (07 Section 2.3): state packagings for a world wide-scale extrapolated, B Line WorldState Test toy models before merging (Section 1 of the plan).
import type { Projected, Projection } from '@product/projection';
import type { Checked, Snapshot } from '@product/protocol';

/** And then we'll have to add a quick check.Projected<S> Function (scattered)state Yeah.client It's not transparent; check against the outer layer.atSeq, projectionVersion So I'm gonna hand in the whole picture.*/
export interface WorldModel<S> {
  readonly projection: Projection<S>;
  decode(snapshot: Snapshot): Checked<Projected<S>>;
}
