import type { RetailNavigationItem } from '@/features/mobile-config/types';

type PrimaryAppearance = Pick<RetailNavigationItem, 'primarySize' | 'primaryRaised'>;
export const PRIMARY_ICON_SLOT_HEIGHT = 28;
export const NAVIGATION_PADDING_TOP = 4;
export const NAVIGATION_ITEM_PADDING = 5;

export function primaryButtonMetrics(item: PrimaryAppearance) {
  const size = item.primarySize === 'xlarge' ? 68 : 58;
  const translateY = item.primaryRaised === false ? 0 : -22;
  return {
    size, translateY,
    centerY: NAVIGATION_PADDING_TOP + NAVIGATION_ITEM_PADDING + PRIMARY_ICON_SLOT_HEIGHT / 2 + translateY,
  };
}

/** All coordinates are layout points, not a stretched 1000x52 viewBox. The circular
 * arc shares the button's center and radius + 5, so the gap is uniform on any width. */
export function primaryContour(width: number, index: number, count: number, item: PrimaryAppearance) {
  const metrics = primaryButtonMetrics(item);
  const centerX = width * (index + 0.5) / count;
  const centerY = metrics.centerY;
  const radius = metrics.size / 2 + 5;
  const arcY = Math.min(-8, centerY - radius * Math.sin(Math.PI / 7.2));
  const vertical = centerY - arcY;
  const halfArc = Math.sqrt(Math.max(0, radius * radius - vertical * vertical));
  const arcLeft = centerX - halfArc;
  const arcRight = centerX + halfArc;
  const joinLeft = Math.max(0, centerX - radius - 12);
  const joinRight = Math.min(width, centerX + radius + 12);
  // Match the circle's tangent at both joins, while meeting the straight baseline
  // horizontally. The arc itself is genuinely circular, including for xlarge icons.
  const tangentX = vertical / radius * 8;
  const tangentY = halfArc / radius * 8;
  const n = (value: number) => Number(value.toFixed(3));
  const outlinePath = `M 0 0 H ${n(joinLeft)} C ${n(joinLeft + 8)} 0 ${n(arcLeft - tangentX)} ${n(arcY + tangentY)} ${n(arcLeft)} ${n(arcY)} A ${radius} ${radius} 0 0 1 ${n(arcRight)} ${n(arcY)} C ${n(arcRight + tangentX)} ${n(arcY + tangentY)} ${n(joinRight - 8)} 0 ${n(joinRight)} 0 H ${width}`;
  const top = Math.floor(centerY - radius - 1);
  const height = 2 - top;
  return {
    outlinePath, fillPath: `${outlinePath} V 2 H 0 Z`,
    top, height, viewBox: `0 ${top} ${width} ${height}`,
    centerX, centerY, radius, arcLeft, arcRight, arcY,
  };
}
