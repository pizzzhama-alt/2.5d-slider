const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(options = {}) {
  const listeners = new Map();
  const on = (name, fn) => { const all = listeners.get(name) || []; all.push(fn); listeners.set(name, all); };
  const emit = (name, event = {}) => (listeners.get(name) || []).forEach(fn => fn({ type: name.split(':').pop(), preventDefault() {}, ...event }));
  let pending = new Map(), id = 0, time = 0, draws = 0;
  const navigations = [];
  const gl = new Proxy({}, { get: (_, key) => {
    if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true;
    if (key === 'drawElements') return () => { draws++; };
    return () => ({});
  }});
  function element(name) { return { clientWidth: 1000, clientHeight: 700, hidden: false, textContent: '', style: {},
    addEventListener(type, fn) { on(`${name}:${type}`, fn); }, setPointerCapture() {},
    getBoundingClientRect() { return { left: 0, top: 0 }; }, getContext() { return options.noWebgl ? null : gl; } }; }
  const elements = Object.fromEntries(['#scene', '.rail', '#fallback', '#fallback-image', '#product-name', '#product-price', '#counter', '#previous', '#next', '.hero'].map(name => [name, element(name)]));
  const document = { hidden: false, querySelector: name => elements[name], addEventListener: (type, fn) => on(`document:${type}`, fn) };
  const media = { matches: false, addEventListener: (type, fn) => on(`media:${type}`, fn) };
  const context = { document, matchMedia: () => media, devicePixelRatio: 1, console: options.console || console, Map, Set, Math, Object, String, Float32Array, Uint32Array, Uint16Array, Uint8Array,
    setTimeout, fakeLoadItem: options.loadItem || (async () => ({ vao: {}, count: 6, photo: {}, mask: {}, aspect: 1, hook: [.5, .1], silhouette: { span: 1, width: 1, height: 1, data: [0, 0, 0, 255] } })),
    SLIDER_CONTENT: {}, location: { protocol: 'file:', assign: url => navigations.push(url) }, getComputedStyle: () => ({ transform: 'none', height: '7', left: '0', top: '100' }),
    DOMMatrix: class { constructor() { this.a = 1; this.b = 0; } },
    requestAnimationFrame: fn => { pending.set(++id, fn); return id; }, cancelAnimationFrame: key => pending.delete(key),
    addEventListener: (type, fn) => on(`window:${type}`, fn),
    ResizeObserver: class { constructor(fn) { on('resizeobserver', fn); } observe() {} },
  };
  context.window = context;
  let source = fs.readFileSync('js/slider.js', 'utf8');
  source = source.replace(/async function loadItem\(gl, \{ id, hook \}\) \{[\s\S]*?\n\}\n\nfunction hoveredPhotoU/, `async function loadItem(gl, slide) { return fakeLoadItem(slide); }\n\nfunction hoveredPhotoU`);
  vm.runInNewContext(source, context);
  return { document, elements, media, emit, navigations, get pending() { return pending.size; }, get draws() { return draws; },
    step() { const current = [...pending.values()]; pending.clear(); time += 16.67; current.forEach(fn => fn(time)); },
    settle() { for (let i = 0; i < 1000 && pending.size; i++) this.step(); } };
}
const ready = () => new Promise(resolve => setImmediate(resolve));

test('idle stops drawing and navigation wakes then settles', async () => {
  const app = setup(); await ready(); app.settle();
  assert.equal(app.pending, 0, 'idle scene must not schedule another frame');
  const before = app.draws;
  app.emit('#next:click');
  assert.equal(app.pending, 1, 'navigation must wake the scene');
  app.settle();
  assert.ok(app.draws > before);
  assert.equal(app.pending, 0, 'scene must settle after navigation');
});

test('pointer, resizing, motion setting and visibility wake a settled scene', async () => {
  const app = setup(); await ready(); app.settle();
  for (const [name, event] of [
    ['#scene:pointermove', { pointerType: 'mouse', clientX: 450, clientY: 400 }],
    ['#scene:pointerleave', {}], ['resizeobserver', {}], ['media:change', {}]
  ]) {
    app.emit(name, event); assert.equal(app.pending, 1, `${name} must wake the scene`); app.settle();
  }
  app.emit('#previous:click');
  app.document.hidden = true; app.emit('document:visibilitychange');
  assert.equal(app.pending, 0, 'hidden page must cancel pending frame');
  app.document.hidden = false; app.emit('document:visibilitychange');
  assert.equal(app.pending, 1, 'visible page must redraw'); app.settle();
});

test('keyboard, wheel and drag wake the scene and update selection', async () => {
  const app = setup(); await ready(); app.settle();
  app.emit('document:keydown', { key: 'ArrowRight' });
  assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  assert.equal(app.pending, 1); app.settle();
  app.emit('.hero:wheel', { deltaX: 120, deltaY: 0, deltaMode: 0, timeStamp: 1000 });
  assert.equal(app.elements['#product-name'].textContent, 'BUZZ LIGHTYEAR - СВИТШОТ');
  assert.equal(app.pending, 1); app.settle();
  app.emit('#scene:pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 500, clientY: 300 });
  app.emit('#scene:pointermove', { pointerId: 1, clientX: 250, clientY: 300 });
  assert.equal(app.pending, 1);
  app.emit('#scene:pointerup', { pointerId: 1, pointerType: 'touch', clientX: 250, clientY: 300 });
  assert.equal(app.elements['#product-name'].textContent, 'СНЕГУРОЧКА - ХУДИ');
  app.settle(); assert.equal(app.pending, 0);
});

test('trackpad inertia does not advance again, but a new impulse works immediately', async () => {
  const app = setup(); await ready();
  for (const [timeStamp, deltaX] of [[1000, 120], [1010, 70], [1020, 30], [1030, 8]]) {
    app.emit('.hero:wheel', { deltaX, deltaY: 0, deltaMode: 0, timeStamp });
  }
  assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  app.emit('.hero:wheel', { deltaX: 120, deltaY: 0, deltaMode: 0, timeStamp: 1040 });
  assert.equal(app.elements['#product-name'].textContent, 'BUZZ LIGHTYEAR - СВИТШОТ');
});

test('a long drag moves only one slide and another drag works immediately', async () => {
  const app = setup(); await ready();
  for (const pointerId of [1, 2]) {
    app.emit('#scene:pointerdown', { isPrimary: true, button: 0, pointerId, clientX: 500, clientY: 300 });
    app.emit('#scene:pointermove', { pointerId, clientX: 0, clientY: 300 });
    app.emit('#scene:pointerup', { pointerId, pointerType: 'touch', clientX: 0, clientY: 300 });
    assert.equal(app.elements['#product-name'].textContent, pointerId === 1 ? 'ЗВЕЗДА - ЛОНГСЛИВ' : 'BUZZ LIGHTYEAR - СВИТШОТ');
  }
});

test('a short horizontal movement switches immediately only once per press', async () => {
  for (const surface of ['#scene', '#fallback']) {
    const app = setup(); await ready();
    app.emit(`${surface}:pointerdown`, { isPrimary: true, button: 0, pointerId: 1, clientX: 500, clientY: 300 });
    app.emit(`${surface}:pointermove`, { pointerId: 1, clientX: 492, clientY: 300 });
    assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
    app.emit(`${surface}:pointermove`, { pointerId: 1, clientX: 100, clientY: 300 });
    app.emit(`${surface}:pointermove`, { pointerId: 1, clientX: 700, clientY: 300 });
    app.emit(`${surface}:pointerup`, { pointerId: 1, pointerType: 'touch', clientX: 700, clientY: 300 });
    assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
    app.emit(`${surface}:pointerdown`, { isPrimary: true, button: 0, pointerId: 2, clientX: 500, clientY: 300 });
    app.emit(`${surface}:pointermove`, { pointerId: 2, clientX: 508, clientY: 300 });
    assert.equal(app.elements['#product-name'].textContent, 'ARK - СВИТШОТ');
  }
});

test('horizontal wheel steps work in both directions without a delay', async () => {
  const app = setup(); await ready();
  app.emit('.hero:wheel', { deltaX: 3, deltaY: 0, deltaMode: 1, timeStamp: 1000 });
  assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  app.emit('.hero:wheel', { deltaX: -3, deltaY: 0, deltaMode: 1, timeStamp: 1050 });
  assert.equal(app.elements['#product-name'].textContent, 'ARK - СВИТШОТ');
});

test('vertical wheel movement does not switch slides or block scrolling', async () => {
  const app = setup(); await ready();
  app.emit('#next:click');
  for (const deltaY of [-120, 120]) {
    let prevented = false;
    app.emit('.hero:wheel', { deltaX: 0, deltaY, deltaMode: 0, timeStamp: 1000, preventDefault() { prevented = true; } });
    assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
    assert.equal(prevented, false);
  }
});

test('reduced motion redraws once for a selection', async () => {
  const app = setup(); await ready(); app.settle();
  app.media.matches = true; app.emit('media:change'); app.settle();
  app.emit('#next:click'); assert.equal(app.pending, 1);
  app.step(); assert.equal(app.pending, 0);
  assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
});

test('first item draws without waiting for other items, and selection prioritizes loading', async () => {
  const loads = [];
  const item = { vao: {}, count: 6, photo: {}, mask: {}, aspect: 1, hook: [.5, .1], silhouette: { span: 1, width: 1, height: 1, data: [0, 0, 0, 255] } };
  const app = setup({ console: { error() {} }, loadItem: slide => new Promise((resolve, reject) => loads.push({ id: slide.id, resolve, reject })) });
  await ready();
  assert.deepEqual(loads.map(x => x.id), ['black-sweatshirt']);
  loads[0].resolve(item); await ready();
  app.step(); assert.ok(app.draws > 0, 'first item should render before other items finish');
  assert.equal(app.elements['#fallback'].hidden, true);
  app.emit('#next:click');
  app.step();
  assert.equal(app.elements['#fallback'].hidden, false, 'selected unloaded item should use photo');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(loads[1].id, 'brown-sweatshirt');
  loads[1].reject(new Error('missing item')); await ready();
  app.step();
  assert.equal(app.elements['#fallback'].hidden, false, 'failed item should keep photo');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(loads.length >= 3, 'other items should continue loading after failure');
});

test('selection during startup keeps its own photo and loads before other queued items', async () => {
  const loads = [];
  const item = { vao: {}, count: 6, photo: {}, mask: {}, aspect: 1, hook: [.5, .1], silhouette: { span: 1, width: 1, height: 1, data: [0, 0, 0, 255] } };
  const app = setup({ loadItem: slide => new Promise(resolve => loads.push({ id: slide.id, resolve })) });
  app.emit('#next:click'); app.emit('#next:click');
  assert.equal(app.elements['#product-name'].textContent, 'BUZZ LIGHTYEAR - СВИТШОТ');
  assert.equal(app.elements['#fallback'].hidden, false);
  loads[0].resolve(item); await ready(); app.step();
  assert.equal(app.elements['#fallback'].hidden, false);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(loads[1].id, 'coral-zip');
  loads[1].resolve(item); await ready(); app.step();
  assert.equal(app.elements['#fallback'].hidden, true);
});

test('drag switches items when WebGL is unavailable or lost', async () => {
  for (const noWebgl of [true, false]) {
    const app = setup({ noWebgl, console: { error() {} } });
    await ready();
    if (!noWebgl) app.emit('#scene:webglcontextlost');
    assert.equal(app.elements['#scene'].hidden, true);
    assert.equal(app.elements['#fallback'].hidden, false);
    app.emit('#fallback:pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 500, clientY: 300 });
    app.emit('#fallback:pointermove', { pointerId: 1, clientX: 250, clientY: 300 });
    app.emit('#fallback:pointerup', { pointerId: 1, pointerType: 'touch', clientX: 250, clientY: 300 });
    assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  }
});

test('fallback ignores vertical or cancelled gestures and keeps buttons usable', async () => {
  const app = setup({ noWebgl: true, console: { error() {} } }); await ready();
  app.emit('#fallback:pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 500, clientY: 300 });
  app.emit('#fallback:pointermove', { pointerId: 1, clientX: 490, clientY: 550 });
  app.emit('#fallback:pointerup', { pointerId: 1, pointerType: 'touch' });
  assert.notEqual(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  app.emit('#fallback:pointerdown', { isPrimary: true, button: 0, pointerId: 2, clientX: 500, clientY: 300 });
  app.emit('#fallback:pointermove', { pointerId: 2, clientX: 498, clientY: 300 });
  app.emit('#fallback:pointercancel', { pointerId: 2, pointerType: 'touch' });
  assert.notEqual(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
  app.emit('#next:click');
  assert.equal(app.elements['#product-name'].textContent, 'ЗВЕЗДА - ЛОНГСЛИВ');
});


test('each slide displays its matching product name and price', async () => {
  const app = setup(); await ready();
  const products = [
    ['ARK - СВИТШОТ', '280 BYN'], ['ЗВЕЗДА - ЛОНГСЛИВ', '340 BYN'],
    ['BUZZ LIGHTYEAR - СВИТШОТ', '480 BYN'], ['СНЕГУРОЧКА - ХУДИ', '390 BYN'],
    ['SHELL - ХУДИ', '1 200 BYN'], ['ARK MINI - ХУДИ', '360 BYN'],
    ['БЕЛЫЙ ШУМ - ВЕТРОВКА', '690 BYN'], ['ЛЮБОВЬ МОЯ - СВИТЕР', '840 BYN']
  ];
  app.emit('#previous:click');
  app.emit('#next:click');
  for (const [name, price] of products) {
    assert.equal(app.elements['#product-name'].textContent, name);
    assert.equal(app.elements['#product-price'].textContent, price);
    app.emit('#next:click');
  }
  assert.equal(app.elements['#product-name'].textContent, products[0][0]);
  assert.equal(app.elements['#product-price'].textContent, products[0][1]);
});


test('click opens the visible product and dragging does not navigate', async () => {
  const app = setup(); await ready(); app.settle();
  const point = { pointerId: 1, pointerType: 'mouse', clientX: 430, clientY: 150 };
  app.emit('#scene:pointerdown', { ...point, isPrimary: true, button: 0 });
  app.emit('#scene:pointerup', point);
  assert.deepEqual(app.navigations, ['https://znwr.by/product/2845-4-2/sweatshirt-ark/']);
  app.emit('#scene:pointerdown', { ...point, isPrimary: true, button: 0 });
  app.emit('#scene:pointermove', { ...point, clientX: 350 });
  app.emit('#scene:pointerup', { ...point, clientX: 350 });
  assert.equal(app.navigations.length, 1);
  await ready(); app.settle();
  app.emit('#scene:pointerdown', { ...point, isPrimary: true, button: 0 });
  app.emit('#scene:pointerup', point);
  assert.equal(app.navigations[1], 'https://znwr.by/product/2408-4-613/longsleeve-star/');
});
