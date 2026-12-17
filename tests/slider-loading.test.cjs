const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const source = fs.readFileSync('js/slider.js', 'utf8');

test('embedded content is loaded only for local file access', () => {
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  const loader = scripts.find(match => match[1].includes('content.js'));
  assert.ok(loader, 'a conditional local content loader must exist');
  for (const [protocol, expected] of [['file:', true], ['http:', false], ['https:', false]]) {
    const inserted = [];
    vm.runInNewContext(loader[1], { location: { protocol }, document: { write: html => inserted.push(html) } });
    assert.equal(inserted.some(value => value.includes('js/content.js')), expected, protocol);
  }
});

test('resource paths use embedded data locally and individual files on a server', () => {
  const match = source.match(/function contentPath\(path\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'content path resolver must exist');
  const path = 'slides/black-sweatshirt/black-sweatshirt-relief.png';
  for (const [protocol, expected] of [['file:', 'data:image/png;base64,test'], ['http:', `content/${path}`], ['https:', `content/${path}`]]) {
    const resolve = vm.runInNewContext(`(${match[0]})`, { location: { protocol }, SLIDER_CONTENT: { [path]: 'data:image/png;base64,test' } });
    assert.equal(resolve(path), expected, protocol);
  }
});

test('photo assets use WebP while 16-bit relief remains PNG', () => {
  assert.match(source, /contentPath\(base \+ '\.webp'\)/);
  assert.match(source, /contentPath\(base \+ '-relief\.png'\)/);
  assert.match(html, /content\/slides\/black-sweatshirt\/black-sweatshirt\.webp/);
  for (const id of ['black-sweatshirt', 'brown-sweatshirt', 'coral-zip', 'gray-hoodie']) {
    const bytes = fs.readFileSync(`content/slides/${id}/${id}.webp`);
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  }
});

test('offline bundle contains WebP photos and PNG relief with correct media types', () => {
  const bundle = fs.readFileSync('js/content.js', 'utf8');
  for (const id of ['black-sweatshirt', 'brown-sweatshirt', 'coral-zip', 'gray-hoodie']) {
    assert.ok(bundle.includes(`"slides/${id}/${id}.webp":"data:image/webp;base64,`));
    assert.ok(bundle.includes(`"slides/${id}/${id}-relief.png":"data:image/png;base64,`));
  }
});

test('preloader waits for completion and reports actual slide progress', () => {
  const loader = fs.readFileSync('js/preloader.js', 'utf8');
  const classes = new Set(['slider-loading']);
  const timers = [];
  const bar = { style: {} };
  const screen = { remove() { this.removed = true; } };
  const context = {
    document: { documentElement: { classList: {
      add: value => classes.add(value),
      remove: (...values) => values.forEach(value => classes.delete(value))
    } }, querySelector: selector => selector === '.loading-progress' ? bar : screen },
    setTimeout: callback => { timers.push(callback); return timers.length; },
    clearTimeout: () => {}, matchMedia: () => ({ matches: false }),
    performance: { now: () => 2000 }, window: {}
  };
  vm.runInNewContext(loader, context);
  context.window.sliderLoadingProgress(0.5);
  while (timers.length) timers.shift()();
  assert.ok(classes.has('slider-loading'), 'loading must not finish on a timer alone');
  assert.equal(bar.style.transform, 'scaleX(0.5)');
  context.window.sliderLoadingDone();
  while (timers.length) timers.shift()();
  assert.ok(!classes.has('slider-loading'));
  assert.ok(screen.removed);
  assert.match(source, /sliderLoadingProgress\?\.\(\(slides\.length - remaining\.size\) \/ slides\.length\)/);
  assert.match(source, /else requestAnimationFrame\(\(\) => window\.sliderLoadingDone\?\.\(\)\)/);
});
