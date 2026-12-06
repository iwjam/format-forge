import { describe, expect, it } from 'vitest';
import {
  buildTargetArgs,
  defaultTarget,
  kindFromExtension,
  targetsFor,
} from '../electron/engine/lib/formats.mjs';

describe('format catalogue', () => {
  it('classifies extensions into kinds', () => {
    expect(kindFromExtension('md')).toBe('markdown');
    expect(kindFromExtension('json')).toBe('data');
    expect(kindFromExtension('srt')).toBe('subtitle');
    expect(kindFromExtension('mp3')).toBe('audio');
    expect(kindFromExtension('mp4')).toBe('video');
    expect(kindFromExtension('png')).toBe('image');
    expect(kindFromExtension('docx')).toBe('document');
    expect(kindFromExtension('ncm')).toBe('unknown');
  });

  it('offers the right targets per kind', () => {
    expect(targetsFor('markdown', 'md').map((t) => t.id)).toEqual(['html', 'txt']);
    expect(targetsFor('data', 'json').map((t) => t.id)).toEqual(['csv', 'txt']);
    expect(targetsFor('subtitle', 'srt').map((t) => t.id)).toEqual(['srt', 'vtt', 'txt']);
    expect(targetsFor('image', 'png').map((t) => t.id)).toEqual(['png', 'jpg', 'webp', 'bmp', 'tiff']);
    expect(targetsFor('document', 'docx').map((t) => t.id)).toContain('pdf');
    // A video can also be harvested for its audio.
    const video = targetsFor('video', 'mp4').map((t) => t.id);
    expect(video).toContain('mp4');
    expect(video).toContain('gif');
    expect(video).toContain('mp3');
  });

  it('picks a sensible default target', () => {
    expect(defaultTarget('markdown', 'md')).toBe('html');
    expect(defaultTarget('subtitle', 'srt')).toBe('vtt');
    expect(defaultTarget('subtitle', 'vtt')).toBe('srt');
    expect(defaultTarget('image', 'png')).toBe('jpg');
    expect(defaultTarget('audio', 'mp3')).toBe('m4a');
    expect(defaultTarget('video', 'mov')).toBe('mp4');
  });

  it('builds ffmpeg arguments per target', () => {
    const gif = buildTargetArgs({ id: 'gif', kind: 'video' }, { quality: 'medium' });
    expect(gif.join(' ')).toContain('palettegen');
    expect(gif.join(' ')).toContain('fps=12');

    const mp3 = buildTargetArgs({ id: 'mp3', kind: 'audio' }, { quality: 'high' });
    expect(mp3).toContain('libmp3lame');
    expect(mp3.join(' ')).toContain('320k');

    const webp = buildTargetArgs({ id: 'webp', kind: 'image' }, { quality: 'medium' });
    expect(webp).toContain('libwebp');

    const bigVideo = buildTargetArgs({ id: 'mp4', kind: 'video' }, { quality: 'low', width: 3840, height: 2160 });
    expect(bigVideo.join(' ')).toContain('scale=1280:720');
  });
});
