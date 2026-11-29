# AirStrings

AirStrings turns a webcam into a string instrument you can build while you play. Pinch with both hands, stretch them apart, and release to leave a string hanging in the air. Pluck it with one hand and move its endpoint with the other to bend a note while it rings.

![Six glowing strings being strummed, followed by an endpoint being dragged to change its pitch](./assets/strum-demo.gif)

*The camera-free pointer demo uses the same strings and synthesizer as hand tracking. This preview is silent.*

## Quick start

From the folder containing `index.html`, start a local server with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

On Windows, you can use `py` in place of `python`. Open the studio and select a playing mode. [Launch AirStrings on localhost](http://127.0.0.1:8000/)

- **Start Camera & Audio** opens the mirrored webcam view. Allow camera access, bring both hands into frame, and pinch to create your first string.
- **Try the demo** opens a six-string instrument. Sweep the pointer or swipe on a touchscreen to play. Drag a ring to tune a string. With a mouse, Shift-drag to add another. After clearing the stage, a regular drag also creates a string.

Use a browser with WebGL and Web Audio. Camera and audio permissions work on localhost or HTTPS. The repository includes the hand model, WebAssembly runtime, and fonts, so the studio can run offline from a local server. Camera frames stay on the device, and all sound is synthesized in the browser.

## Play with your hands

| To | Gesture |
| --- | --- |
| Create a string | Touch thumb to index finger on both hands in empty space. Stretch apart, then release either pinch while both hands are visible. Repeat at any angle to build your harp. |
| Move or tune | Pinch a circular endpoint and drag it. Shorter strings sound higher and longer strings sound lower. |
| Pluck | Release your pinch and sweep an index finger across a string. A faster stroke gives a louder, brighter attack. |
| Strum | Sweep an open hand across several strings. Index, middle, ring, and pinky can each trigger a note. |
| Bend a ringing note | Hold an endpoint with one hand. Pluck with the other and slide the held endpoint as the note decays. |

**Continuous** pitch follows string length across 75–1100 Hz. **Pentatonic** snaps each string to the nearest note in C major pentatonic.

| Shortcut | Studio control |
| --- | --- |
| `Z` | Undo the last string |
| `C` | Clear all strings |
| `H` | Toggle the hand skeleton |

During camera play, **Controls** opens the floating toolbar. **Stop** releases the camera and audio. Your string layout stays in the tab when you stop and start again. Reloading starts a fresh instrument.

<details>
<summary>View the studio and gesture guide</summary>

![AirStrings studio with the camera launch button, pitch controls, audio monitor, and illustrated gesture guide](./assets/studio-preview.webp)

</details>

## How it works

| Component | Implementation |
| --- | --- |
| Studio | Vanilla HTML, CSS, and ES modules. `src/main.js` handles camera permissions, audio activation, input, resizing, and the render loop. |
| Hand tracking | `src/handTracker.js`, `src/trackingWorker.js`, and `src/visionRuntime.js` run MediaPipe Tasks Vision 0.10.32 on-device. The tracker follows 21 landmarks per hand, favors fresh frames, and uses separate pinch and release thresholds to prevent flicker. |
| Strings and graphics | `src/stringEngine.js` intersects each fingertip’s movement segment with every string. A 120 ms cooldown applies independently to each finger and string. Canvas 2D combines the mirrored video, resting strings, pinned vibration waves, and sparks at the exact crossing. |
| Sound | `src/audioEngine.js` and `src/pluckProcessor.js` implement polyphonic Karplus–Strong synthesis. A filtered noise burst circulates through a fractional delay line. Moving an endpoint retunes sounding notes. Stereo reverb, a compressor, and a soft limiter handle overlapping plucks. |

## Deploy to GitHub Pages

1. Commit the project to the root of your repository on `main`. Include `.nojekyll`, `assets/`, and `vendor/`.
2. Open **Settings → Pages**. Under **Build and deployment**, select **Deploy from a branch**.
3. Choose **main** and **/(root)**, then select **Save**.
4. After deployment, select **Visit site** and allow camera access on the HTTPS page.

GitHub Pages serves the project directly. Relative asset paths support repository subdirectories. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Verification

Run the gesture and synthesis tests from the repository root with Node.js 24.

```sh
node --test
```

The tests cover early pinch releases, tracking loss, fast strums, tuning during a pluck, and the pitch and decay of the audio processor. With the local server running, the browser check samples the displayed pixels to verify camera motion, mirrored cropping, and string visibility through plucks and resizing. [Run the local rendering check](http://127.0.0.1:8000/tests/rendering.html)

## Troubleshooting

- **Camera blocked or busy.** Allow the camera in the browser’s site settings, close any app holding the device, and choose **Retry Camera & Audio**. You can also play the pointer demo.
- **Audio paused.** Open **Controls** and choose **Enable audio** to resume playback.

Bundled model, runtime, font licenses, and artwork credits are documented separately. [Third-party notices and asset credits](./THIRD_PARTY.md)
