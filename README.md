# AirStrings

AirStrings turns a webcam into a string instrument you can build while you play. Pinch with both hands, stretch them apart, and release to leave a string hanging in the air. Pluck it with one hand and move its endpoint with the other to bend a note while it rings.

**[Play AirStrings in your browser](https://venktesharma-hue.github.io/AirStrings/)**

![Six glowing strings being strummed, followed by an endpoint being dragged to change its pitch](./src/assets/strum-demo.gif)

*The camera-free pointer demo uses the same strings and synthesizer as hand tracking. This preview is silent.*

## Quick start

Open the live studio on your phone or computer and choose a playing mode. You can send the same link to a friend.

- **Start Camera & Audio** opens the mirrored webcam view. Allow camera access, bring both hands into frame, and pinch to create your first string.
- **Try the demo** opens a six-string instrument. Sweep the pointer or swipe on a touchscreen to play. Drag a ring to tune a string. With a mouse, Shift-drag to add another. After clearing the stage, a regular drag also creates a string.

Use a browser with WebGL and Web Audio. Camera and audio permissions work on localhost or HTTPS. The repository includes the hand model, WebAssembly runtime, and fonts, so the studio can run offline from a local server. Camera frames stay on the device, and all sound is synthesized in the browser.

### Run a downloaded copy

1. Download and extract the project on a computer with Python 3 installed. [Download the source ZIP](https://github.com/venktesharma-hue/AirStrings/archive/refs/heads/main.zip)
2. Open a terminal in the extracted folder containing `index.html`. On Windows, you can open that folder in File Explorer, type `cmd` in its address bar, and press Enter.
3. Start the local server with the command for your system.

   **Windows**

   ```sh
   python -m http.server 8000 --bind 127.0.0.1
   ```

   **macOS or Linux**

   ```sh
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

4. Keep the terminal open and visit the studio on the same computer. Press Ctrl+C in the terminal when you finish. [Open the local studio](http://127.0.0.1:8000/)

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

![AirStrings studio with the camera launch button, pitch controls, audio monitor, and illustrated gesture guide](./src/assets/studio-preview.webp)

</details>

## Project layout

`index.html` opens the studio, and `style.css` styles it. All JavaScript, artwork, tests, and bundled dependencies live in `src/`. To change how the instrument plays, start with [src/stringEngine.js](./src/stringEngine.js).

<details>
<summary>How the instrument works and how to run its tests</summary>

| Component | Implementation |
| --- | --- |
| Studio | Vanilla HTML, CSS, and ES modules. `src/main.js` handles camera permissions, audio activation, input, resizing, and the render loop. |
| Hand tracking | `src/handTracker.js`, `src/trackingWorker.js`, and `src/visionRuntime.js` run MediaPipe Tasks Vision 0.10.32 on-device. The tracker follows 21 landmarks per hand, favors fresh frames, and uses separate pinch and release thresholds to prevent flicker. |
| Strings and graphics | `src/stringEngine.js` intersects each fingertip’s movement segment with every string. A 120 ms cooldown applies independently to each finger and string. Canvas 2D combines the mirrored video, resting strings, pinned vibration waves, and sparks at the exact crossing. |
| Sound | `src/audioEngine.js` and `src/pluckProcessor.js` implement polyphonic Karplus–Strong synthesis. A filtered noise burst circulates through a fractional delay line. Moving an endpoint retunes sounding notes. Stereo reverb, a compressor, and a soft limiter handle overlapping plucks. |

Run the gesture and synthesis tests from the repository root with Node.js 24.

```sh
node --test
```

The tests cover early pinch releases, tracking loss, fast strums, tuning during a pluck, and the pitch and decay of the audio processor. With the local server running, the browser check samples the displayed pixels to verify camera motion, mirrored cropping, and string visibility through plucks and resizing. [Run the local rendering check](http://127.0.0.1:8000/src/tests/rendering.html)

</details>

## Deploy to GitHub Pages

The live AirStrings site publishes from the root of the `gh-pages` branch. To release an update, merge the changes from `main` into `gh-pages` and push that branch. To publish your own fork directly from `main`, use the settings below.

1. Open **Settings → Pages** in your copy of this repository.
2. Select **Deploy from a branch**, choose **main** and **/(root)**, then select **Save**.
3. After deployment, select **Visit site** to open the instrument over HTTPS.

GitHub Pages serves the files directly. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Troubleshooting

- **Camera blocked or busy.** Allow the camera in the browser’s site settings, close any app holding the device, and choose **Retry Camera & Audio**. You can also play the pointer demo.
- **Audio paused.** Open **Controls** and choose **Enable audio** to resume playback.

## License

The original AirStrings code is available under the MIT License. The bundled MediaPipe runtime and model use Apache 2.0, and the fonts use the SIL Open Font License 1.1. [MIT license](./LICENSE) · [Third-party notices and asset credits](./src/vendor/README.md)
