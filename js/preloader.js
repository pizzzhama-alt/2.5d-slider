'use strict';
(() => {
  const root = document.documentElement;
  const bar = document.querySelector('.loading-progress');
  const screen = document.querySelector('.loading-screen');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const started = performance.now();
  let progress = 0;
  let finished = false;
  const showProgress = () => { bar.style.transform = `scaleX(${progress})`; };
  const progressStart = setTimeout(showProgress, reduced ? 0 : 770);

  window.sliderLoadingProgress = value => {
    progress = Math.max(progress, Math.min(1, value));
    if (reduced || performance.now() - started >= 770) showProgress();
  };
  window.sliderLoadingDone = () => {
    if (finished) return;
    finished = true;
    clearTimeout(progressStart);
    const delay = reduced ? 0 : Math.max(0, 1870 - (performance.now() - started));
    setTimeout(() => {
      progress = 1;
      showProgress();
      setTimeout(() => {
        root.classList.add('loading-finished');
        setTimeout(() => {
          root.classList.remove('slider-loading', 'loading-finished');
          screen.remove();
        }, reduced ? 0 : 900);
      }, reduced ? 0 : 440);
    }, delay);
  };
})();
