'use strict';
(() => {
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function paeth(left, above, diagonal) {
  const estimate = left + above - diagonal;
  const dl = Math.abs(estimate - left);
  const da = Math.abs(estimate - above);
  const dd = Math.abs(estimate - diagonal);
  if (dl <= da && dl <= dd) return left;
  return da <= dd ? above : diagonal;
}

async function decodeDepth(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (!PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) {
    throw new Error('Карта глубины должна быть PNG.');
  }

  let width, height;
  const imageData = [];
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    const start = offset + 8;
    if (start + length + 4 > bytes.length) throw new Error('PNG повреждён.');
    if (type === 0x49484452) { // IHDR
      if (length !== 13 || bytes[start + 8] !== 16 || bytes[start + 9] !== 0 ||
          bytes[start + 10] !== 0 || bytes[start + 11] !== 0 || bytes[start + 12] !== 0) {
        throw new Error('Нужен 16-битный PNG в оттенках серого без чересстрочной развёртки.');
      }
      width = view.getUint32(start);
      height = view.getUint32(start + 4);
    }
    if (type === 0x49444154) imageData.push(bytes.subarray(start, start + length)); // IDAT
    if (type === 0x49454e44) break; // IEND
    offset = start + length + 4;
  }
  if (!width || !height || !imageData.length) throw new Error('PNG не содержит данных глубины.');

  const stream = new Blob(imageData).stream().pipeThrough(new DecompressionStream('deflate'));
  const scanlines = new Uint8Array(await new Response(stream).arrayBuffer());
  const stride = width * 2;
  if (scanlines.length !== height * (stride + 1)) throw new Error('Размер данных PNG неверен.');
  const depth = new Uint16Array(width * height);
  let previous = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  let cursor = 0;
  for (let y = 0; y < height; y++) {
    const filter = scanlines[cursor++];
    for (let x = 0; x < stride; x++) {
      const left = x < 2 ? 0 : row[x - 2];
      const above = previous[x];
      const diagonal = x < 2 ? 0 : previous[x - 2];
      let prediction;
      switch (filter) {
        case 0: prediction = 0; break;
        case 1: prediction = left; break;
        case 2: prediction = above; break;
        case 3: prediction = (left + above) >>> 1; break;
        case 4: prediction = paeth(left, above, diagonal); break;
        default: throw new Error('Неизвестный фильтр PNG.');
      }
      row[x] = scanlines[cursor++] + prediction;
    }
    for (let x = 0; x < width; x++) {
      depth[y * width + x] = (row[2 * x] << 8) | row[2 * x + 1];
    }
    [row, previous] = [previous, row];
  }
  return { width, height, depth };
}

function buildMesh({ width, height, depth }, step = 6) {
  const columns = Math.ceil((width - 1) / step);
  const rows = Math.ceil((height - 1) / step);
  const pitch = columns + 1;
  const vertices = new Float32Array(pitch * (rows + 1) * 3);

  for (let row = 0; row <= rows; row++) {
    const y = Math.round(row * (height - 1) / rows);
    for (let column = 0; column <= columns; column++) {
      const x = Math.round(column * (width - 1) / columns);
      const index = row * pitch + column;
      vertices[index * 3] = (x + 0.5) / width;
      vertices[index * 3 + 1] = (y + 0.5) / height;
      vertices[index * 3 + 2] = depth[y * width + x] / 65535;
    }
  }

  const indices = new Uint32Array(rows * columns * 6);
  let offset = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * pitch + column;
      const b = a + 1;
      const c = a + pitch;
      const d = c + 1;
      indices.set([a, c, b, b, c, d], offset);
      offset += 6;
    }
  }
  return { vertices, indices };
}

// Hook coordinates mark where the rail crosses the upper curve in each source photo.
const slides = [
  { id: 'black-sweatshirt', url: 'https://znwr.by/product/2845-4-2/sweatshirt-ark/', name: 'ARK - СВИТШОТ', price: '280 BYN', hook: [620, 60] },
  { id: 'brown-sweatshirt', url: 'https://znwr.by/product/2408-4-613/longsleeve-star/', name: 'ЗВЕЗДА - ЛОНГСЛИВ', price: '340 BYN', hook: [620, 60] },
  { id: 'coral-zip', url: 'https://znwr.by/product/1750-4-673/sweatshirt-buzz/', name: 'BUZZ LIGHTYEAR - СВИТШОТ', price: '480 BYN', hook: [620, 60] },
  { id: 'gray-hoodie', url: 'https://znwr.by/product/2861-4-685/hoodie-snegurochka/', name: 'СНЕГУРОЧКА - ХУДИ', price: '390 BYN', hook: [620, 60] },
  { id: 'white-zip-hoodie', url: 'https://znwr.by/product/1823-4-3/hoodie-shell/', name: 'SHELL - ХУДИ', price: '1 200 BYN', hook: [532, 125] },
  { id: 'black-hoodie', url: 'https://znwr.by/product/2844-4-2/hoodie-arkmini/', name: 'ARK MINI - ХУДИ', price: '360 BYN', hook: [620, 55] },
  { id: 'black-jacket', url: 'https://znwr.by/product/2345-11-2/windbreaker-white-noise/', name: 'БЕЛЫЙ ШУМ - ВЕТРОВКА', price: '690 BYN', hook: [511, 37] },
  { id: 'blue-sweater', url: 'https://znwr.by/product/2858-7-784/sweater-lyubov-moya/', name: 'ЛЮБОВЬ МОЯ - СВИТЕР', price: '840 BYN', hook: [511, 37] }
];
const slideIndexAt = index => ((index % slides.length) + slides.length) % slides.length;
function contentPath(path) {
  return location.protocol === 'file:' ? SLIDER_CONTENT[path] : `content/${path}`;
}
const itemAt = index => slides[slideIndexAt(index)].id;
const nextIndex = (index, direction) => index + Math.sign(direction);

function createWheelNavigator() {
  let lastTime = -Infinity;
  let accumulated = 0;
  let gestureSwitched = false;
  let previousMovement = 0;
  return event => {
    if (event.ctrlKey || event.metaKey) return { handled: false, direction: 0 };
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return { handled: false, direction: 0 };
    const delta = event.deltaX;
    if (!delta) return { handled: false, direction: 0 };
    if (event.deltaMode !== 0) return { handled: true, direction: Math.sign(delta) };
    if (event.timeStamp - lastTime > 180) {
      accumulated = 0;
      gestureSwitched = false;
      previousMovement = 0;
    }
    lastTime = event.timeStamp;
    const movement = delta * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1);
    if (gestureSwitched) {
      const newImpulse = previousMovement && (Math.sign(movement) !== Math.sign(previousMovement) ||
        (Math.abs(previousMovement) < 20 && Math.abs(movement) > Math.abs(previousMovement) * 3));
      previousMovement = movement;
      if (!newImpulse) return { handled: true, direction: 0 };
      gestureSwitched = false;
    }
    previousMovement = movement;
    if (Math.sign(movement) !== Math.sign(accumulated)) accumulated = 0;
    accumulated += movement;
    if (Math.abs(accumulated) >= 100) {
      const direction = Math.sign(accumulated);
      accumulated = 0;
      gestureSwitched = true;
      return { handled: true, direction };
    }
    return { handled: true, direction: 0 };
  };
}

function stepSpring(state, target, stiffness, damping, dt) {
  state.speed += (stiffness * (target - state.value) - damping * state.speed) * dt;
  state.value += state.speed * dt;
}

function stepHoverYaw(yaw, pointerU, dt) {
  const direction = Math.max(-1, Math.min(1, (pointerU - .5) / .30));
  const target = direction * (14 * Math.PI / 180);
  return yaw + (target - yaw) * (1 - Math.exp(-dt * 8));
}


const canvas = document.querySelector('#scene');
const rail = document.querySelector('.rail');
const fallback = document.querySelector('#fallback');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const spring = () => ({ value: 0, speed: 0 });
let selected = 0;
let position = 0;
let drag = null;
let pointer = null;
let hitItems = [];
function productAt(surface, x, y) {
  if (surface === fallback) {
    const image = document.querySelector('#fallback-image');
    const box = image.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? slides[slideIndexAt(selected)] : null;
  }
  const box = canvas.getBoundingClientRect();
  for (let i = hitItems.length - 1; i >= 0; i--) {
    const hit = hitItems[i];
    if (hoveredPhotoU(hit.item, hit.geometry, box, hit.roll, { x, y }) !== null) return slides[slideIndexAt(hit.index)];
  }
  return null;
}
let requestDraw = () => {};
let selectionChanged = () => {};

let textTransition = 0;
let textAnimations = [];
function updateSlideText(name, price, counter) {
  const elements = [document.querySelector('#product-name'), document.querySelector('#product-price'), document.querySelector('#counter')];
  const values = [name, price || '', counter];
  const version = ++textTransition;
  textAnimations.forEach(animation => animation.cancel());
  textAnimations = [];
  const update = () => elements.forEach((element, index) => { if (element) element.textContent = values[index]; });
  if (reducedMotion.matches || elements.some(element => element && typeof element.animate !== 'function')) {
    update();
    return;
  }
  const visible = elements.filter(Boolean);
  textAnimations = visible.map(element => element.animate(
    [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-5px)' }],
    { duration: 180, easing: 'ease-in', fill: 'forwards' }
  ));
  Promise.all(textAnimations.map(animation => animation.finished)).then(() => {
    if (version !== textTransition) return;
    update();
    textAnimations.forEach(animation => animation.cancel());
    textAnimations = visible.map((element, index) => element.animate(
      [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 440, delay: index * 35, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }
    ));
  }).catch(() => {});
}

function select(nextSelected) {
  selected = nextSelected;
  const index = slideIndexAt(selected);
  const { id, name, price } = slides[index];
  const format = number => String(number).padStart(2, '0');
  updateSlideText(name, price, `${format(index + 1)} / ${format(slides.length)}`);
  document.querySelector('#fallback-image').src = contentPath(`slides/${id}/${id}.webp`);
  selectionChanged();
  requestDraw();
}

function change(direction) {
  select(nextIndex(selected, direction));
}

document.querySelector('#previous').addEventListener('click', () => change(-1));
document.querySelector('#next').addEventListener('click', () => change(1));
const wheelNavigator = createWheelNavigator();
document.querySelector('.hero').addEventListener('wheel', event => {
  if (drag) return;
  const { handled, direction } = wheelNavigator(event);
  if (!handled) return;
  event.preventDefault();
  if (direction) change(direction);
}, { passive: false });
document.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  change(event.key === 'ArrowLeft' ? -1 : 1);
});
canvas.tabIndex = 0;
function attachPointerControls(surface) {
  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, horizontal: null, product: productAt(surface, event.clientX, event.clientY) };
    pointer = null;
    requestDraw();
    surface.setPointerCapture(event.pointerId);
  });

  surface.addEventListener('pointermove', event => {
    if (!drag) {
      if (event.pointerType === 'mouse') {
        pointer = { x: event.clientX, y: event.clientY };
        surface.style.cursor = productAt(surface, event.clientX, event.clientY) ? 'pointer' : 'grab';
        requestDraw();
      }
      return;
    }

    if (event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (drag.horizontal === null && Math.hypot(dx, dy) > 5) {
      drag.horizontal = Math.abs(dx) > Math.abs(dy);
    }
    if (drag.horizontal && !drag.switched) {
      drag.switched = true;
      change(-Math.sign(dx));
    }
  });

  function endDrag(event) {
    if (event.pointerId !== drag?.id) return;
    if (event.type === 'pointerup') {
      if (event.pointerType === 'mouse') pointer = { x: event.clientX, y: event.clientY };
      const product = productAt(surface, event.clientX, event.clientY);
      if (drag.product && product === drag.product && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <= 5) {
        window.location.assign(product.url);
      }
    }
    drag = null;
    requestDraw();
  }

  surface.addEventListener('pointerup', endDrag);
  surface.addEventListener('pointercancel', endDrag);
  surface.addEventListener('lostpointercapture', endDrag);
  surface.addEventListener('pointerleave', () => { pointer = null; requestDraw(); });
}
attachPointerControls(canvas);
attachPointerControls(fallback);

const vertex = `#version 300 es
layout(location = 0) in vec3 point;
uniform vec2 viewport;
uniform vec2 anchor;
uniform vec2 hook;
uniform vec2 dimensions;
uniform float yaw;
uniform float roll;
uniform float flex;
uniform sampler2D mobility;
out vec2 uv;
out vec2 fromAnchor;

void main() {
  uv = point.xy;
  vec2 local = (uv - hook) * dimensions;
  float hangs = smoothstep(0.035, 0.21, uv.y - hook.y);
  float weight = texture(mobility, uv).r * hangs;
  float z = .18 * (point.z - .42) * dimensions.y * hangs;
  vec3 p = vec3(local.x + flex * weight * dimensions.y, local.y,
                z + flex * weight * dimensions.y * .55);
  float turn = yaw * hangs;
  float cy = cos(turn), sy = sin(turn);
  p = vec3(cy * p.x + sy * p.z, p.y, cy * p.z - sy * p.x);
  float swing = roll * smoothstep(.025, .13, uv.y - hook.y);
  float cr = cos(swing), sr = sin(swing);
  p.xy = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y);
  float perspective = 1.0 / (1.0 - p.z / (viewport.y * 2.7));
  fromAnchor = p.xy * perspective;
  vec2 pixel = anchor + fromAnchor;
  gl_Position = vec4(pixel.x / viewport.x * 2.0 - 1.0, 1.0 - pixel.y / viewport.y * 2.0, 0, 1);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform float shade;
uniform float opacity;
uniform vec2 hook;
uniform vec2 railProfile;
in vec2 uv;
in vec2 fromAnchor;
out vec4 color;

void main() {
  vec4 texel = texture(photo, uv);
  if (texel.a < .012) discard;
  // The return tip goes behind the rail; the right side wraps in front of it.
  float heightFromRail = fromAnchor.y - fromAnchor.x * railProfile.x;
  float edge = fwidth(heightFromRail) * .5;
  float outsideRail = smoothstep(railProfile.y - edge, railProfile.y + edge, abs(heightFromRail));
  float visible = uv.x < hook.x ? outsideRail : 1.0;
  color = vec4(texel.rgb * shade, texel.a) * (opacity * visible);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}

function createProgram(gl) {
  const program = gl.createProgram();
  const shaders = [
    compile(gl, gl.VERTEX_SHADER, vertex),
    compile(gl, gl.FRAGMENT_SHADER, fragment)
  ];
  for (const shader of shaders) gl.attachShader(program, shader);
  gl.linkProgram(program);
  for (const shader of shaders) gl.deleteShader(shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  return program;
}

function loadImage(path) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error(`Не удалось загрузить ${path}`));
    image.src = path;
  });
}

function readSilhouette(image) {
  const bitmap = document.createElement('canvas');
  bitmap.width = 160;
  bitmap.height = Math.round(bitmap.width / image.naturalWidth * image.naturalHeight);
  const ctx = bitmap.getContext('2d');
  ctx.drawImage(image, 0, 0, bitmap.width, bitmap.height);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  let top = bitmap.height;
  let bottom = 0;
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      if (data[(y * bitmap.width + x) * 4 + 3] <= 25) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { data, width: bitmap.width, height: bitmap.height, span: (bottom - top + 1) / bitmap.height };
}

function smoothMobility(mask, silhouette) {
  const { width, height, data: alpha } = silhouette;
  const bitmap = document.createElement('canvas');
  bitmap.width = width;
  bitmap.height = height;
  const ctx = bitmap.getContext('2d');
  ctx.drawImage(mask, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  const samples = pixels.data.slice();
  const radius = 6;
  // Extend the mobility field past the cutout so the mesh cannot buckle along the photo edge.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let total = 0;
      let count = 0;
      for (let sy = Math.max(0, y - radius); sy <= Math.min(height - 1, y + radius); sy++) {
        for (let sx = Math.max(0, x - radius); sx <= Math.min(width - 1, x + radius); sx++) {
          const index = (sy * width + sx) * 4;
          if (alpha[index + 3] < 235) continue;
          total += samples[index];
          count++;
        }
      }
      const index = (y * width + x) * 4;
      pixels.data[index] = count ? Math.round(total / count) : 0;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return bitmap;
}

function textureFor(gl, image, mipmap) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (mipmap) gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

async function loadItem(gl, { id, hook }) {
  const base = `slides/${id}/${id}`;
  const [image, mask, depth] = await Promise.all([
    loadImage(contentPath(base + '.webp')),
    loadImage(contentPath(base + '-mask.png')),
    fetch(contentPath(base + '-relief.png')).then(response => {
      if (!response.ok) throw Error(`Не найдена карта рельефа ${id}`);
      return response.arrayBuffer();
    }).then(decodeDepth)
  ]);
  const { vertices, indices } = buildMesh(depth, 8);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  const silhouette = readSilhouette(image);
  return {
    vao, count: indices.length,
    photo: textureFor(gl, image, true),
    mask: textureFor(gl, smoothMobility(mask, silhouette), false),
    aspect: image.naturalWidth / image.naturalHeight,
    hook: [hook[0] / image.naturalWidth, hook[1] / image.naturalHeight],
    silhouette
  };
}

function hoveredPhotoU(item, geometry, box, roll, point = pointer) {
  const x = point.x - box.left - geometry.x;
  const y = point.y - box.top - geometry.y;
  const u = item.hook[0] + (x * Math.cos(roll) + y * Math.sin(roll)) / geometry.width;
  const v = item.hook[1] + (y * Math.cos(roll) - x * Math.sin(roll)) / geometry.height;
  const { data, width, height } = item.silhouette;
  if (u < 0 || u >= 1 || v < item.hook[1] || v >= 1) return null;
  if (data[(Math.floor(v * height) * width + Math.floor(u * width)) * 4 + 3] < 60) return null;
  return u;
}

async function start() {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) throw Error('WebGL 2 недоступен');
  const program = createProgram(gl);
  gl.useProgram(program);
  const uniforms = ['viewport', 'anchor', 'hook', 'dimensions', 'yaw', 'roll', 'flex', 'shade', 'opacity', 'railProfile'];
  const loc = Object.fromEntries(uniforms.map(name => [name, gl.getUniformLocation(program, name)]));
  const items = Object.create(null);
  const remaining = new Set(slides.map(slide => slide.id));
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1i(gl.getUniformLocation(program, 'photo'), 0);
  gl.uniform1i(gl.getUniformLocation(program, 'mobility'), 1);

  const motion = new Map();
  let timeBefore;
  let frame;
  let contextLost = false;
  let pace = 0;
  let slope;
  let railLeft;
  let railCenter;
  let viewWidth;
  let viewHeight;

  selectionChanged = () => {
    fallback.hidden = !contextLost && Boolean(items[itemAt(selected)]);
  };

  async function loadNext() {
    if (contextLost || !remaining.size) return;
    const preferred = itemAt(selected);
    const id = remaining.has(preferred) ? preferred : remaining.values().next().value;
    remaining.delete(id);
    try {
      items[id] = await loadItem(gl, slides.find(slide => slide.id === id));
    } catch (error) {
      console.error(`Не удалось подготовить ${id}:`, error);
    }
    if (contextLost) return;
    window.sliderLoadingProgress?.((slides.length - remaining.size) / slides.length);
    requestDraw();
    if (remaining.size) setTimeout(loadNext, 0);
    else requestAnimationFrame(() => window.sliderLoadingDone?.());
  }

  requestDraw = () => {
    if (frame == null && !document.hidden && !contextLost) {
      timeBefore = undefined;
      frame = requestAnimationFrame(draw);
    }
  };

  function draw(time) {
    frame = undefined;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) {
      return;
    }

    if (w !== viewWidth || h !== viewHeight) {
      const style = getComputedStyle(rail);
      const matrix = new DOMMatrix(style.transform);
      const halfHeight = parseFloat(style.height) / 2;
      slope = matrix.b / matrix.a;
      railLeft = parseFloat(style.left);
      railCenter = parseFloat(style.top) + halfHeight;
      gl.uniform2f(loc.railProfile, slope, halfHeight / matrix.a);
      viewWidth = w;
      viewHeight = h;
    }

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(w * dpr);
    const pixelHeight = Math.round(h * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc.viewport, w, h);

    const mobile = w <= 700;
    const reduced = reducedMotion.matches;
    const dt = clamp((time - (timeBefore ?? time - 16.67)) / 1000, .001, .034);
    timeBefore = time;
    const target = selected;
    const previousPosition = position;
    position = reduced ? target : position + (target - position) * (1 - Math.exp(-dt * (drag ? 23 : 8)));
    const velocity = (position - previousPosition) / dt;
    pace += (velocity - pace) * (1 - Math.exp(-dt * 10));
    const box = pointer && !drag && !reduced ? canvas.getBoundingClientRect() : null;
    const currentItems = new Set();
    const nextHitItems = [];
    let moving = !reduced && (Math.abs(target - position) > .0001 || Math.abs(pace) > .001);

    for (let index = Math.floor(position) + 9; index >= Math.floor(position) - 1; index--) {
      const distance = index - position;
      if (distance < -1.05) continue;
      currentItems.add(index);
      const item = items[itemAt(index)];
      if (!item) continue;
      const far = Math.max(0, distance);
      const fraction = distance < 0
        ? .43 + distance * (mobile ? 1.05 : .95)
        : .43 + (mobile ? .62 : .6) * (1 - Math.exp(-far * .46));
      const scale = distance < 0 ? 1 + distance * .18 : Math.max(.29, Math.exp(-far * .19));
      const x = fraction * w;
      const height = h * (mobile ? .60 : .72) * scale / item.silhouette.span;
      const geometry = { x, y: railCenter + (x - railLeft) * slope, width: height * item.aspect, height };

      if (!motion.has(index)) motion.set(index, { roll: spring(), flex: spring(), turn: spring(), hoverYaw: 0 });
      const state = motion.get(index);
      if (reduced) {
        for (const control of [state.roll, state.flex, state.turn]) {
          control.value = 0;
          control.speed = 0;
        }
        state.hoverYaw = 0;
      } else {
        const pointerU = box && index === selected && Math.abs(distance) < .22
          ? hoveredPhotoU(item, geometry, box, state.roll.value) : null;
        const previousHoverYaw = state.hoverYaw;
        state.hoverYaw = stepHoverYaw(state.hoverYaw, pointerU ?? .5, dt);
        if (Math.abs(state.hoverYaw - previousHoverYaw) > .00001) moving = true;
        // The hanger reacts to acceleration and braking. Fabric follows with a softer spring.
        const impulse = clamp((velocity - pace) * .075 + pace * .021, -.23, .23);
        const influence = scale * (.94 + .06 * Math.cos(index * 2));
        for (let substep = 0; substep < 3; substep++) {
          stepSpring(state.roll, -impulse * influence, 72, 7.5, dt / 3);
          stepSpring(state.flex, -state.roll.value * .37, 53, 6, dt / 3);
          stepSpring(state.turn, impulse * influence * .75, 64, 9, dt / 3);
        }
        for (const control of [state.roll, state.flex, state.turn]) {
          if (Math.abs(control.value) > .0001 || Math.abs(control.speed) > .001) moving = true;
        }
      }

      nextHitItems.push({ index, item, geometry, roll: state.roll.value });
      gl.uniform2f(loc.anchor, geometry.x, geometry.y);
      gl.uniform2fv(loc.hook, item.hook);
      gl.uniform2f(loc.dimensions, geometry.width, height);
      gl.uniform1f(loc.yaw, -.20 * Math.min(far, 1) + state.turn.value + state.hoverYaw);
      gl.uniform1f(loc.roll, state.roll.value);
      gl.uniform1f(loc.flex, state.flex.value);
      gl.uniform1f(loc.shade, Math.max(.42, 1 - far * .09));
      gl.uniform1f(loc.opacity, clamp((distance + 1.05) / .31, 0, 1));
      gl.bindVertexArray(item.vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, item.photo);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, item.mask);
      gl.drawElements(gl.TRIANGLES, item.count, gl.UNSIGNED_INT, 0);
    }
    hitItems = nextHitItems;
    for (const index of motion.keys()) {
      if (!currentItems.has(index)) motion.delete(index);
    }
    selectionChanged();
    if (moving) frame = requestAnimationFrame(draw);
  }

  const resizeObserver = new ResizeObserver(requestDraw);
  resizeObserver.observe(canvas);
  window.addEventListener('resize', requestDraw);
  reducedMotion.addEventListener('change', requestDraw);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = undefined;
    } else {
      requestDraw();
    }
  });
  requestDraw();
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    fallback.hidden = false;
    window.sliderLoadingDone?.();
  });
  loadNext();
}

start().catch(error => {
  console.error(error);
  canvas.hidden = true;
  fallback.hidden = false;
  window.sliderLoadingDone?.();
});
})();
