# Body Physics Simulation

Catch falling shapes with your webcam silhouette or try the pointer demo.

[Live demo](https://www.legoliu.me/lab/body-physics/)

![Body Physics Simulation preview](./cover.webp)

## Run locally

In the repository root, start a static server:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [http://localhost:8000](http://localhost:8000). Camera mode needs browser permission and an internet connection to load the MediaPipe runtime and model. Use HTTPS when hosting remotely.

## How it works

MediaPipe Selfie Segmentation supplies a silhouette mask for collision detection. Based on Amnon Owed’s Kinect Physics example for Processing (2015), as credited in the original Lab page. The original Astro page is included alongside a standalone HTML entry point.
