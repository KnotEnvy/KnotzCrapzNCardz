import { describe, expect, it, vi } from 'vitest';
import { seatPan, spatialOutput } from './audio';

describe('spatial audio', () => {
  it('fixes each seat in the stereo field and centres the dealer', () => {
    expect([seatPan('A'), seatPan('B'), seatPan('C'), seatPan(null)]).toEqual([-0.55, 0, 0.55, 0]);
  });

  it('routes directly to the mix when the browser has no stereo panner', () => {
    const out = { context: {} } as AudioNode;
    expect(spatialOutput(out, -0.55)).toBe(out);
  });

  it('keeps centre and invalid positions on the original bus and clamps either side', () => {
    const stereo = { pan: { value: 0 }, connect: vi.fn() };
    const out = { context: { createStereoPanner: vi.fn(() => stereo) } } as unknown as AudioNode;
    expect(spatialOutput(out, 0)).toBe(out);
    expect(spatialOutput(out, NaN)).toBe(out);
    expect(stereo.connect).not.toHaveBeenCalled();
    for (const pan of [-2, -0.55, 0.55, 2]) {
      expect(spatialOutput(out, pan)).toBe(stereo);
      expect(stereo.pan.value).toBe(Math.sign(pan) * Math.min(1, Math.abs(pan)));
      expect(stereo.connect).toHaveBeenLastCalledWith(out);
    }
  });
});
