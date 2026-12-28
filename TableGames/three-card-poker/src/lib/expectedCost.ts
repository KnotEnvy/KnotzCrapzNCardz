import type { TableFigures } from './engine/rules';
import type { Wagers } from './engine/types';

/**
 * Expected loss in cents over 100 identical starting wagers under optimal play.
 * Each house edge is already a percentage, so the 100 hands cancel its /100.
 * The Ante edge includes Play and the Ante Bonus. Round the combined cost once.
 */
export function expectedCostPer100(stakes: Wagers, figures: TableFigures): number {
  return Math.round(
    stakes.ante * figures.antePlay.houseEdge +
    stakes.pairPlus * (figures.pairPlus?.houseEdge ?? 0) +
    stakes.sixCard * (figures.sixCard?.houseEdge ?? 0),
  );
}
