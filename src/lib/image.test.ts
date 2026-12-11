import { describe, expect, it } from 'vitest';
import { fitWithin, imageExtension, isAcceptedImageType } from './image';

describe('fitWithin', () => {
  it('scales the longest side down to the max', () => {
    expect(fitWithin(2048, 1024, 512)).toEqual({ width: 512, height: 256 });
    expect(fitWithin(600, 1200, 512)).toEqual({ width: 256, height: 512 });
  });

  it('never upscales', () => {
    expect(fitWithin(200, 100, 512)).toEqual({ width: 200, height: 100 });
  });

  it('keeps at least one pixel on the short side', () => {
    expect(fitWithin(10_000, 1, 512)).toEqual({ width: 512, height: 1 });
  });

  it('rejects empty images', () => {
    expect(() => fitWithin(0, 10, 512)).toThrow(RangeError);
  });
});

describe('image types', () => {
  it('accepts png, jpeg and webp only', () => {
    expect(isAcceptedImageType('image/png')).toBe(true);
    expect(isAcceptedImageType('image/svg+xml')).toBe(false);
  });

  it('maps a blob type to an extension', () => {
    expect(imageExtension('image/webp')).toBe('webp');
    expect(imageExtension('image/jpeg')).toBe('jpg');
    expect(imageExtension('image/png')).toBe('png');
  });
});
