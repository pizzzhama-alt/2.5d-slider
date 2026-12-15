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

test('loading screen is released after preparation or the 1.6 second deadline', () => {
  const loader = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .find(match => match[1].includes('sliderLoadingDone'));
  assert.ok(loader, 'an early loading controller must exist');
  const classes = new Set();
  let deadline;
  const context = {
    document: { documentElement: { classList: {
      add: value => classes.add(value),
      remove: value => classes.delete(value)
    } } },
    setTimeout: (callback, delay) => { deadline = { callback, delay }; },
    window: {}
  };
  vm.runInNewContext(loader[1], context);
  assert.ok(classes.has('slider-loading'));
  assert.equal(deadline.delay, 1600);
  context.window.sliderLoadingDone();
  assert.ok(!classes.has('slider-loading'));
  classes.add('slider-loading');
  deadline.callback();
  assert.ok(!classes.has('slider-loading'));
});
