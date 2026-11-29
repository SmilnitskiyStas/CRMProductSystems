import { primaryButtonMetrics, primaryContour } from '../primaryContour';

describe('primary button contour follows the actual circle', () => {
  test.each([320, 390, 512, 768])('keeps a circular 5-point gap at width %i', (width) => {
    const shape = primaryContour(width, 2, 5, { primaryRaised: true });
    const button = primaryButtonMetrics({ primaryRaised: true });
    expect(shape.radius - button.size / 2).toBe(5);
    expect(shape.centerX).toBe(width / 2);
    expect(shape.centerY).toBe(button.centerY);
    expect(Math.hypot(shape.arcLeft - shape.centerX, shape.arcY - shape.centerY)).toBeCloseTo(shape.radius);
    expect(Math.hypot(shape.arcRight - shape.centerX, shape.arcY - shape.centerY)).toBeCloseTo(shape.radius);
    expect(shape.outlinePath).toContain(`A ${shape.radius} ${shape.radius}`);
    expect(shape.viewBox).toBe(`0 ${shape.top} ${width} ${shape.height}`);
  });

  test('xlarge icons expand the contour radius without stretching its circular shape', () => {
    const shape = primaryContour(390, 2, 5, { primarySize: 'xlarge' });
    expect(shape.radius).toBe(39);
    expect(shape.centerY).toBe(primaryButtonMetrics({ primarySize: 'xlarge' }).centerY);
  });

  test('non-raised buttons keep their position and a shallower circular cap', () => {
    const shape = primaryContour(390, 2, 5, { primaryRaised: false });
    expect(primaryButtonMetrics({ primaryRaised: false }).translateY).toBe(0);
    expect(shape.top).toBeGreaterThan(primaryContour(390, 2, 5, {}).top);
    expect(Math.hypot(shape.arcRight - shape.centerX, shape.arcY - shape.centerY)).toBeCloseTo(shape.radius);
  });

  test('centers on the selected navigation position, not always the middle', () => {
    expect(primaryContour(400, 1, 4, {}).centerX).toBe(150);
    expect(primaryContour(400, 3, 4, {}).centerX).toBe(350);
  });
});
