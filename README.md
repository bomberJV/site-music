# Site Music

[![Tests](https://github.com/bomberJV/site-music/actions/workflows/tests.yml/badge.svg)](https://github.com/bomberJV/site-music/actions/workflows/tests.yml) · [Open it on brandonfhuang.com](https://brandonfhuang.com/projects/play/site-music/)

The background music on brandonfhuang.com: four chords, a drone, a pulse and a little air, synthesized in the browser with the Web Audio API. Nothing is recorded.

Opening the music project selects the Projects mallet mix across brandonfhuang.com. The browser remembers the layers, chord length, filter brightness, beat level, mallet brightness and spacing. **Reset to default** restores the original ambient homepage and the Projects index's mallet arrangement. The Music switch controls playback independently.

From the repository root, run `python -m http.server 8000` and open [the music, taken apart](http://localhost:8000/site-music/).

Run `node --test tests/*.test.mjs` with Node 22 or newer.

## What's here

- `music/engine.js`: the music itself. The voices, the chords (Am9, Fmaj9, Cmaj9, Em7(11), 26 seconds each), the echo, the filter sweep, the pulse and their timing. It runs on any `AudioContext` or `OfflineAudioContext`, and it renders one seamless 104-second loop with `renderLoop()`.
- `site-music/`: the project page. It plays the engine live with each layer switchable, shows a spectrum with the current chord's notes, changes the chord length and brightness, and downloads a loop as a WAV.
- `music/music.js` and `music/music.css`: how the site plays it on every page. It renders the loop once, keeps it in the browser's cache, and plays it as a recording, so it keeps playing on an iPhone with the screen off. It fades out before leaving a page and under narration, and it shows a Music button in the corner. It looks for the site's Music switches (`data-music-switch`), so on its own it only shows the corner button.

## How the loop meets itself

Four chords of 26 seconds make a 104-second loop. Every slow rate in it (the filter sweep twice a loop, the air's swells five and three times) repeats a whole number of times a loop. The pulse is an eighth of a chord, 32 to a loop. The two-second noise buffer starts at the loop's start. The render starts one chord early, so the echo is full, and the two seconds after the loop's end are crossfaded into its start. Safari leaves a short gap where a recording starts over, so the site's file holds the loop three times with a 50 ms dip at its ends.

## License

Created by Brandon Frank Han-Chween Huang ([brandonfhuang.com](https://brandonfhuang.com)).

- **Code** (scripts, styles, page markup, tests and tools): [Apache License 2.0](LICENSE). Keep the [NOTICE](NOTICE) file with any copy or derivative.
- **Writing, figures and recordings made from it**: [CC BY 4.0](LICENSE-CC-BY-4.0.txt). Credit “Brandon Frank Han-Chween Huang” and link to https://brandonfhuang.com or this repository.
- **Third-party files** keep their own licenses:
  - `shared/symbols.woff` is a DejaVu font subset under the Bitstream Vera license ([shared/FONT-LICENSE.txt](shared/FONT-LICENSE.txt)).
