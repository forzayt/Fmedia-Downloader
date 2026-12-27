'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeResult, friendlyError } = require('../electron/formats');
const { formatArgs, safeName, uniqueName, isLeftover } = require('../electron/args');

const info = {
  title: 'Clip', extractor_key: 'Youtube', duration: 100,
  thumbnails: [{ url: 'https://i.test/s.jpg', width: 100, height: 50 }, { url: 'https://i.test/l.jpg', width: 900, height: 500 }],
  subtitles: { en: [{ ext: 'vtt', name: 'English' }], live_chat: [{ ext: 'json' }] },
  automatic_captions: { de: [{ ext: 'vtt' }] },
  formats: [
    { format_id: 'sb0', ext: 'mhtml', vcodec: 'none', acodec: 'none', format_note: 'storyboard' },
    { format_id: '233', ext: 'mp4', vcodec: 'none', resolution: 'audio only', protocol: 'm3u8_native' },
    { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', tbr: 129, filesize: 1000 },
    { format_id: '312', ext: 'mp4', vcodec: 'avc1.64', acodec: 'none', width: 1920, height: 1080, fps: 60, tbr: 7000, protocol: 'm3u8_native' },
    { format_id: '299', ext: 'mp4', vcodec: 'avc1.64', acodec: 'none', width: 1920, height: 1080, fps: 60, tbr: 3500, filesize: 5000, protocol: 'https' },
    { format_id: '1', ext: 'mp4', width: 640, height: 360, filesize: 700 },
    { format_id: 'drm', ext: 'mp4', vcodec: 'avc1', height: 2160, has_drm: true },
  ],
};

test('sorts streams into groups and hides duplicates, storyboards and DRM', () => {
  const r = normalizeResult(info, 'https://x.test/v');
  assert.deepEqual(r.video.map((v) => [v.id, v.primary]), [['312', false], ['299', true], ['1', true]]);
  assert.deepEqual(r.audio.map((a) => a.id), ['140', '233']);
  assert.equal(r.video.find((v) => v.id === '299').size, 6000, 'includes the merged audio');
  assert.equal(r.video.find((v) => v.id === '1').needsAudio, false, 'unknown audio codec means audio is included');
  assert.deepEqual(r.images.map((i) => i.width), [900, 100]);
  assert.deepEqual(r.subtitles.map((s) => s.id), ['sub:en', 'auto:de']);
});

test('playlists: linked entries, embedded entries, nested tabs, single entry', () => {
  const linked = normalizeResult({ _type: 'playlist', title: 'P', entries: [{ _type: 'url', url: 'https://x.test/1', title: 'a' }, { _type: 'url', url: 'https://x.test/2' }] }, 'https://x.test/p');
  assert.deepEqual(linked.entries.map((e) => [e.url, e.playlistIndex]), [['https://x.test/1', null], ['https://x.test/2', null]]);
  const embedded = normalizeResult({ _type: 'playlist', entries: [info, info] }, 'https://x.test/p');
  assert.deepEqual(embedded.entries.map((e) => [e.url, e.playlistIndex, e.item.playlistIndex]), [['https://x.test/p', 1, 1], ['https://x.test/p', 2, 2]]);
  const nested = normalizeResult({ _type: 'playlist', entries: [{ _type: 'playlist', entries: linked.entries.map((e) => ({ _type: 'url', url: e.url })) }] }, 'https://x.test/c');
  assert.equal(nested.entries.length, 2);
  assert.equal(normalizeResult({ _type: 'playlist', entries: [info] }, 'https://x.test/p').type, 'item');
});

test('builds format arguments', () => {
  const v = (container, needsAudio = true) => formatArgs({ kind: 'video', formatId: '299', container, needsAudio });
  assert.equal(v('mp4')[0], '--format=299+ba[ext=m4a]/299+ba/299');
  assert.equal(v('mp4', false)[0], '--format=299');
  assert.ok(formatArgs({ kind: 'audio', formatId: '140', container: 'mp3' }).includes('-x'));
  assert.ok(!formatArgs({ kind: 'audio', formatId: '140', container: 'original' }).includes('-x'));
  assert.ok(formatArgs({ kind: 'subtitle', formatId: 'auto:zh-Hans', container: 'srt' }).includes('^zh-Hans$'));
  assert.throws(() => formatArgs({ kind: 'video', formatId: 'a/b', container: 'mp4' }));
  assert.throws(() => formatArgs({ kind: 'preset', formatId: 'nope' }));
});

test('makes safe, unique file names', () => {
  assert.equal(safeName('a/b: "c"?  d...'), 'a b c d');
  assert.equal(safeName('CON'), '_CON');
  assert.equal(safeName('???'), 'download');
  assert.equal(uniqueName('Clip', ['clip.mp4', 'clip (2)']), 'Clip (3)');
  assert.equal(uniqueName('Clip', ['clipper.mp4']), 'Clip');
});

test('cancelling only removes partial files', () => {
  for (const f of ['Clip.mp4.part', 'Clip.f299.mp4', 'Clip.f299.mp4.part', 'Clip.mp4.ytdl', 'Clip.f1.mp4.part-Frag12.part', 'Clip.temp.mp4']) assert.ok(isLeftover(f, 'Clip', ['299', '1']), f);
  for (const f of ['Clip.mp4', 'Clip.en.srt', 'Clip (2).mp4.part', 'Clipper.mp4.part', 'Clip.final.mp4']) assert.ok(!isLeftover(f, 'Clip', ['299', '1']), f);
});

test('explains errors plainly', () => {
  assert.match(friendlyError('WARNING: x\nERROR: [vimeo] 1: The web client only works when logged-in. Use --cookies'), /signed in/);
  assert.equal(friendlyError('ERROR: [abc] 12: Video is gone; please report this issue'), 'Video is gone');
});
