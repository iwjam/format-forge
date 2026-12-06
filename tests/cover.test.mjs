import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeCover } from '../electron/engine/cover.mjs';

describe('cover analysis', () => {
  it('reads the first slide colours, fonts and canvas from a pptx', async () => {
    const style = await analyzeCover(
      path.resolve('public/covers/d-deck.pptx'),
      { ffmpeg: null, ffprobe: null },
      path.resolve('.tmp'),
    );
    expect(style.source).toBe('pptx');
    expect(style.colors.accent).toBe('1677FF');
    expect(style.colors.paper).toBe('F5F6F7');
    expect(style.colors.ink).toBe('1F2329');
    expect(style.width).toBeGreaterThan(12_000_000);
    expect(style.fonts.heading).toContain('YaHei');
    expect(style.title).toBe('PPT → PDF');
  });
});
