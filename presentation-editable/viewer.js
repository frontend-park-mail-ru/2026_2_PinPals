const stage = document.querySelector('.slides');
const slides = Array.from(stage.querySelectorAll('.slide'));
const controls = document.querySelector('.controls');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const counter = document.querySelector('#counter');
const fullscreen = document.querySelector('#fullscreen');

let current = -1;
let touchStart;

function showSlide(index) {
  const target = Math.min(Math.max(index, 0), slides.length - 1);
  if (target === current) return;

  const outgoing = slides[current];
  if (outgoing) {
    outgoing.hidden = true;
    outgoing.querySelectorAll('video').forEach((video) => video.pause());
  }

  current = target;
  const incoming = slides[current];
  incoming.hidden = false;
  incoming.querySelectorAll('video').forEach((video) => {
    video.play().catch(() => { video.controls = true; });
  });

  counter.value = `${current + 1} / ${slides.length}`;
  previous.disabled = current === 0;
  next.disabled = current === slides.length - 1;
  history.replaceState(null, '', `#${incoming.id}`);
}

function readHash() {
  const index = slides.findIndex((slide) => `#${slide.id}` === location.hash);
  showSlide(Math.max(index, 0));
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreen.hidden = true;
  }
}

new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  const scale = Math.min(width / 1920, height / 1080);
  stage.style.setProperty('--slide-scale', scale);
}).observe(stage);

previous.addEventListener('click', () => showSlide(current - 1));
next.addEventListener('click', () => showSlide(current + 1));
fullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Выйти из полноэкранного режима' : 'Полноэкранный режим';
  fullscreen.setAttribute('aria-label', label);
  fullscreen.title = `${label} (F)`;
});
window.addEventListener('hashchange', readHash);

document.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && event.target.closest('button, a, video')) return;

  switch (key) {
    case 'arrowright': case 'pagedown': case ' ': showSlide(current + 1); break;
    case 'arrowleft': case 'pageup': showSlide(current - 1); break;
    case 'home': showSlide(0); break;
    case 'end': showSlide(slides.length - 1); break;
    case 'f': if (!fullscreen.hidden) toggleFullscreen(); break;
    default: return;
  }

  event.preventDefault();
});

stage.addEventListener('touchstart', (event) => {
  touchStart = event.touches.length === 1 ? event.touches[0] : null;
}, { passive: true });
stage.addEventListener('touchcancel', () => { touchStart = null; });
stage.addEventListener('touchend', (event) => {
  const origin = touchStart;
  touchStart = null;
  if (!origin || event.touches.length) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - origin.clientX;
  const dy = touch.clientY - origin.clientY;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    showSlide(current + (dx < 0 ? 1 : -1));
  }
}, { passive: true });

for (const slide of slides) slide.hidden = true;
document.body.classList.add('player');
controls.hidden = false;
fullscreen.hidden = !document.fullscreenEnabled;
readHash();
