# FDOWNLOADER

A clean desktop downloader for video, audio, images and subtitles. Built with Electron and React, powered by [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org). Everything runs on your computer: no backend, account or subscription.

## Features

- Paste a link and it is analyzed straight away. The source is detected automatically.
- Lists video streams, audio-only streams, images and thumbnails, and subtitles.
- Pick a stream and a file format. Video and audio are merged for you.
- Asks where to save with the native folder picker, or choose a permanent download folder in the Folder tab to skip the question.
- Queue with progress, speed, time left, pause, resume, retry and reordering.
- Playlists: choose items and one quality for all of them.
- Searchable history. Open a file or show it in its folder.
- Pages without video fall back to the images they contain.

## Run

Requires Node.js 22 or newer. `yt-dlp.exe`, `ffmpeg.exe` and `ffprobe.exe` are included for Windows (FFmpeg through Git LFS). On other systems, install both tools so they are on your PATH.

```bash
npm install
npm start
```

On Windows you can also double-click `start.bat` after installing.

| Command | What it does |
| --- | --- |
| `npm start` | Builds the interface and opens the app |
| `npm run dev` | Opens the app with hot reload |
| `npm test` | Runs the unit tests |
| `npm run build` | Creates a Windows installer in `release/` |

## Structure

```
electron/
  main.js        Window, folder picker and IPC
  preload.js     The API exposed to the interface
  engine.js      Runs yt-dlp, scans pages for images, updates yt-dlp
  formats.js     Turns yt-dlp metadata into stream lists
  args.js        yt-dlp arguments and safe file names
  downloads.js   Queue, progress and history
  store.js       Local JSON storage
src/             React interface
test/            Unit tests
```

## Good to know

- **A site stopped working?** Update yt-dlp in Settings.
- **Media that needs an account:** choose your browser in Settings. Firefox is the most reliable; Chrome and Edge often block cookie access on Windows.
- **Antivirus HTTPS scanning and proxies:** the app trusts the same certificates as your system, so these work without turning verification off.
- DRM-protected media cannot be downloaded. Only download media you have the right to save.

## License

ISC
