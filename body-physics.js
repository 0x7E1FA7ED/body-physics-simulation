function initBodyPhysics() {
  const stage = document.querySelector("#body-stage");
  if (!stage || stage.dataset.ready) return;
  stage.dataset.ready = "true";
  const video = document.querySelector("#body-camera");
  const start = document.querySelector("#body-start");
  const status = document.querySelector("#body-status");
  const pen = stage.getContext("2d");
  const { width, height } = stage;
  const cell = 4;
  const cols = width / cell;
  const rows = height / cell;
  const mask = Object.assign(document.createElement("canvas"), {
    width: cols,
    height: rows,
  });
  const maskPen = mask.getContext("2d", { willReadFrequently: true });
  const solid = new Uint8Array(cols * rows);
  const pointer = { x: width / 2, y: height * 0.65 };
  const shapes = [];
  const palettes = [
    ["#201c30", "#70557e", "#f48b9c", "#a5b8ff", "#f2d182"],
    ["#132d35", "#2f6f69", "#9ed39d", "#eb956f", "#f5dc9c"],
    ["#202631", "#527880", "#eb7b69", "#f6cb85", "#f5e8c5"],
  ];
  const demoMessage =
    "Move your pointer across the canvas to catch falling shapes.";
  let edges = [];
  let mode = "demo";
  let stream;
  let model;
  let modelLoad;
  let generation = 0;
  let busy = false;
  let frameId;
  let lastFrame = performance.now();
  let elapsed = 0;
  let spawnTime = 0;
  let currentMessage = demoMessage;

  function message(text) {
    if (currentMessage === text) return;
    currentMessage = text;
    status.textContent = text;
  }

  function readMask(result) {
    const scale = Math.min(cols / video.videoWidth, rows / video.videoHeight);
    const w = Math.floor(video.videoWidth * scale);
    const h = Math.floor(video.videoHeight * scale);
    const left = Math.floor((cols - w) / 2);
    const top = Math.floor((rows - h) / 2);
    maskPen.clearRect(0, 0, cols, rows);
    maskPen.save();
    maskPen.translate(left + w, top);
    maskPen.scale(-1, 1);
    maskPen.drawImage(result.segmentationMask, 0, 0, w, h);
    maskPen.restore();
    const pixels = maskPen.getImageData(0, 0, cols, rows).data;

    // An opaque mask carries confidence in grayscale; a transparent one uses alpha.
    let transparent = false;
    for (let y = top; y < top + h && !transparent; y++) {
      for (let x = left; x < left + w; x++) {
        if (pixels[(y * cols + x) * 4 + 3] < 240) {
          transparent = true;
          break;
        }
      }
    }
    solid.fill(0);
    let personPixels = 0;
    for (let y = top; y < top + h; y++) {
      for (let x = left; x < left + w; x++) {
        const i = y * cols + x;
        solid[i] = pixels[i * 4 + (transparent ? 3 : 0)] > 128 ? 1 : 0;
        personPixels += solid[i];
      }
    }
    edges = [];
    if (personPixels < 30) {
      solid.fill(0);
      message("No silhouette yet. Make sure your upper body is in view.");
      return;
    }
    message("Silhouette detected. Hold out an arm to catch the shapes.");
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (!solid[i]) continue;
        if (x === 0 || !solid[i - 1]) edges.push([x * cell, y * cell, -1, 0]);
        if (x === cols - 1 || !solid[i + 1])
          edges.push([(x + 1) * cell, y * cell, 1, 0]);
        if (y === 0 || !solid[i - cols])
          edges.push([x * cell, y * cell, 0, -1]);
        if (y === rows - 1 || !solid[i + cols])
          edges.push([x * cell, (y + 1) * cell, 0, 1]);
      }
    }
  }

  function bounce(shape, nx, ny) {
    const toward = shape.vx * nx + shape.vy * ny;
    if (toward >= 0) return;
    shape.vx -= 1.38 * toward * nx;
    shape.vy -= 1.38 * toward * ny;
  }

  function collideWithSilhouette(shape) {
    const x = Math.floor(shape.x / cell);
    const y = Math.floor(shape.y / cell);
    const inside =
      x >= 0 && x < cols && y >= 0 && y < rows && solid[y * cols + x];
    let hit;
    let closest = inside ? Infinity : shape.radius ** 2;
    for (const [ex, ey, nx, ny] of edges) {
      const px = nx ? ex : Math.max(ex, Math.min(ex + cell, shape.x));
      const py = ny ? ey : Math.max(ey, Math.min(ey + cell, shape.y));
      const dx = shape.x - px;
      const dy = shape.y - py;
      const distance = dx * dx + dy * dy;
      if (distance < closest && (inside || dx * nx + dy * ny >= 0)) {
        closest = distance;
        hit = [px, py, nx, ny];
      }
    }
    if (!hit) return;
    const [px, py, nx, ny] = hit;
    shape.x = px + nx * (shape.radius + 0.3);
    shape.y = py + ny * (shape.radius + 0.3);
    bounce(shape, nx, ny);
  }

  function collideWithPointer(shape) {
    const dx = shape.x - pointer.x;
    const dy = shape.y - pointer.y;
    const distance = Math.hypot(dx, dy);
    const radius = shape.radius + 48;
    if (distance >= radius) return;
    const nx = distance ? dx / distance : 0;
    const ny = distance ? dy / distance : -1;
    shape.x = pointer.x + nx * radius;
    shape.y = pointer.y + ny * radius;
    bounce(shape, nx, ny);
  }

  function movePointer(event) {
    const rect = stage.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) * width) / rect.width;
    pointer.y = ((event.clientY - rect.top) * height) / rect.height;
  }
  stage.addEventListener("pointerdown", movePointer);
  stage.addEventListener("pointermove", movePointer);

  function addShape(sides) {
    shapes.push({
      x: width / 2 + (Math.random() - 0.5) * 160,
      y: -24,
      vx: (Math.random() - 0.5) * 260,
      vy: -30,
      radius: 7 + Math.random() * 13,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 7,
      sides,
      color: 2 + Math.floor(Math.random() * 3),
    });
  }

  function drawShape(shape, palette) {
    pen.save();
    pen.translate(shape.x, shape.y);
    pen.rotate(shape.angle);
    pen.fillStyle = palette[shape.color];
    pen.beginPath();
    if (!shape.sides) pen.arc(0, 0, shape.radius, 0, Math.PI * 2);
    else {
      for (let i = 0; i < shape.sides; i++) {
        const angle = (i * Math.PI * 2) / shape.sides;
        const x = Math.cos(angle) * shape.radius;
        const y = Math.sin(angle) * shape.radius;
        if (i === 0) pen.moveTo(x, y);
        else pen.lineTo(x, y);
      }
    }
    pen.closePath();
    pen.fill();
    pen.restore();
  }

  function draw(now) {
    const dt = Math.min(0.04, (now - lastFrame) / 1000);
    lastFrame = now;
    elapsed += dt;
    spawnTime += dt;
    if (spawnTime >= 0.07 && shapes.length < 99) {
      spawnTime = 0;
      addShape(0);
      addShape(3 + Math.floor(Math.random() * 3));
    }
    const palette = palettes[Math.floor(elapsed / 8) % palettes.length];
    pen.fillStyle = palette[0];
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = palette[1];
    pen.beginPath();
    if (mode === "demo") pen.arc(pointer.x, pointer.y, 48, 0, Math.PI * 2);
    else {
      for (let y = 0; y < rows; y++) {
        let x = 0;
        while (x < cols) {
          if (!solid[y * cols + x]) {
            x++;
            continue;
          }
          const from = x;
          while (x < cols && solid[y * cols + x]) x++;
          pen.rect(from * cell, y * cell, (x - from) * cell, cell);
        }
      }
    }
    pen.fill();
    for (let i = shapes.length - 1; i >= 0; i--) {
      const shape = shapes[i];
      const steps = Math.max(
        2,
        Math.ceil((Math.hypot(shape.vx, shape.vy) * dt) / cell)
      );
      const tick = dt / steps;
      for (let j = 0; j < steps; j++) {
        shape.vy += 530 * tick;
        shape.x += shape.vx * tick;
        shape.y += shape.vy * tick;
        shape.angle += shape.spin * tick;
        if (mode === "camera") collideWithSilhouette(shape);
        else collideWithPointer(shape);
      }
      if (shape.y > height + 40 || shape.x < -160 || shape.x > width + 160)
        shapes.splice(i, 1);
      else drawShape(shape, palette);
    }
    frameId = requestAnimationFrame(draw);
  }

  function loadModel() {
    if (modelLoad) return modelLoad;
    const cdn =
      "https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation@0.1.1675465747/";
    modelLoad = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = cdn + "selfie_segmentation.js";
      script.crossOrigin = "anonymous";
      script.onerror = reject;
      script.onload = () => {
        try {
          model = new window.SelfieSegmentation({
            locateFile: file => cdn + file,
          });
          model.setOptions({ modelSelection: 1 });
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      document.head.append(script);
    }).catch(error => {
      modelLoad = undefined;
      throw error;
    });
    return modelLoad;
  }

  function stopCamera(text = demoMessage) {
    generation++;
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    video.srcObject = null;
    solid.fill(0);
    edges = [];
    mode = "demo";
    start.disabled = false;
    message(text);
  }

  async function segment(token) {
    if (token !== generation) return;
    if (!busy && video.readyState >= 2) {
      busy = true;
      try {
        model.onResults(result => {
          if (token === generation) readMask(result);
        });
        await model.send({ image: video });
      } catch {
        if (token === generation)
          stopCamera(
            "Silhouette model failed. Check your connection and try again."
          );
      } finally {
        busy = false;
      }
    }
    if (token === generation) setTimeout(() => segment(token), 32);
  }

  start.onclick = async () => {
    start.disabled = true;
    const token = ++generation;
    message("Waiting for camera permission…");
    try {
      const camera = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (token !== generation) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      stream = camera;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (token === generation)
          stopCamera("Camera disconnected. Pointer demo is available.");
      });
      video.srcObject = stream;
      await video.play();
      message("Loading the silhouette model…");
      await loadModel();
      if (token !== generation) return;
      mode = "camera";
      message("Camera active. Waiting for the first silhouette frame…");
      segment(token);
    } catch (error) {
      if (token === generation) {
        stopCamera(
          error.name === "NotAllowedError"
            ? "Camera permission was denied. Pointer demo is available."
            : "Could not start the camera or model. Check your connection and try again."
        );
      }
    }
  };

  document.querySelector("#body-demo").onclick = () => stopCamera();
  document.querySelector("#body-clear").onclick = () => {
    shapes.length = 0;
  };
  const onPageHide = () => stopCamera();
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener(
    "astro:before-swap",
    () => {
      stopCamera();
      window.removeEventListener("pagehide", onPageHide);
      cancelAnimationFrame(frameId);
    },
    { once: true }
  );
  frameId = requestAnimationFrame(draw);
}
document.addEventListener("astro:page-load", initBodyPhysics);
initBodyPhysics();
