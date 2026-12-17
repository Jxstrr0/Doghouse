// A well's name for the screens: the hand-made wells have their own line in
// the string table (well.<id>); a career well is its operator and lease,
// "Gullwing Petroleum 06-14", as on the sign at the lease road.

import { t, tDynamic } from '../data/strings';
import type { WellSpec } from '../sim/data';

export function wellName(well: WellSpec): string {
  if (well.operator && well.lease) return t('well.career', { operator: tDynamic(`operator.${well.operator}`), lease: well.lease });
  return tDynamic(`well.${well.id}`);
}
