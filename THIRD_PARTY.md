# Third-party notices and asset credits

## MediaPipe

The JavaScript runtime and both WASM loader/binary pairs in `vendor/mediapipe` come from Google’s `@mediapipe/tasks-vision` release 0.10.32. Their Apache License 2.0 text is included. [Pinned distribution](https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/) · [License](./licenses/mediapipe.txt)

The bundled hand task is Google’s float16 model, version 1, containing the palm detector and landmark estimator. SHA-256 for `hand_landmarker.task` is `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`. [Model download](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) · [Hand Landmarker documentation](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) · [Model card and license](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Hand%20Tracking%20%28Lite_Full%29%20with%20Fairness%20Oct%202021.pdf)

## Typography

The locally bundled Latin variable fonts are Bricolage Grotesque and DM Sans from Google Fonts, distributed under SIL Open Font License 1.1. [Bricolage Grotesque license](./licenses/bricolage-grotesque.txt) · [DM Sans license](./licenses/dm-sans.txt)

## Camera-off illustration

The artwork in `assets/instrument.webp` was created for AirStrings with the built-in ImageGen tool. The README screenshot shows the running studio, and its animation was recorded in the camera-free pointer demo. [Illustration](./assets/instrument.webp)

<details>
<summary>Illustration prompt</summary>

Use case: stylized-concept. Create a finished, very wide landscape editorial 3D illustration for the camera-off view of a virtual harp instrument. Deep almost-black evergreen background (#0b1712). The LEFT 45 percent is very dark quiet negative space, the artwork is concentrated on the RIGHT half. A luminous anatomically beautiful human hand sculpted entirely out of very fine acid-lime wireframe quadrilateral mesh lines; genuine 3D depth, gently curved fingers and visible topology, small bright dots at select joints. Its wrist enters from the bottom RIGHT and its fingertips reach diagonally upwards and to the left, lightly plucking a set of four hair-thin parallel taut musical strings running diagonally upward across the composition from low left to upper right. Show a delicate sinusoidal string vibration, a small flare where fingertip meets string and a few dustlike yellow-green particles. Elegant scientific musical instrument artwork, high-end audio hardware art direction, restrained linework, soft optical bloom, subtle green haze, refined evocative gesture. The hand should be clearly legible, well-lit and relatively large, covering the right half. No text, type, lettering, UI, borders, logo, labels, photographed skin, solid glove or colorful background. Wide landscape 3:2 or 16:9 cropped with all important hand details centered vertically within the right side.

</details>
