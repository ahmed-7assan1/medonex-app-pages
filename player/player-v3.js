/**
 * MedOneX lecture player.
 *
 * Our own chrome drawn over the YouTube IFrame API: no third-party player
 * script, no third-party logo, nothing loaded from anyone else's servers
 * except YouTube itself (which owns the picture).
 *
 *   import { mountPlayer } from './player.js';
 *   const p = mountPlayer(el, { videoId: 'abc12345678' });   // or { url: 'https://youtu.be/...' }
 *   p.destroy();
 *
 * Options
 *   videoId | url     either one; a bare id, watch?v=, youtu.be, /embed/, /shorts/, /live/
 *   title, subtitle   the text at the top of the video (title is fetched from YouTube if omitted)
 *   poster is never passed in: the poster is always the video's own thumbnail,
 *   pulled from its id, so a pasted link shows the right picture immediately.
 *   startAt           seconds
 *   autoplay          boolean, default false
 *   showInput         boolean, default true: the "paste a link" bar above the player
 *   aspect            css aspect ratio, default "16 / 9"
 *   onReady, onStateChange, onProgress, onQualityChange, onVideoChange
 *
 * Quality: on Auto the player asks YouTube for a 360p floor and no ceiling
 * (setPlaybackQualityRange). YouTube treats that as a hint, so the hint is
 * only half of it: when a stream below 360p is actually reported the picture
 * is held (paused, "Buffering in higher quality") and resumed as soon as a
 * higher stream arrives. If none arrives within 6s it resumes anyway, waits
 * 30s before holding again, and stops holding for that video after three
 * give-ups in a row. A quality picked by hand in the menu is never overridden.
 */

const CSS_HREF = new URL('./player-v3.css', import.meta.url).href;
const API_SRC = 'https://www.youtube.com/iframe_api';

const Q_LABEL = {
  highres: '4320p', hd2160: '2160p', hd1440: '1440p', hd1080: '1080p', hd720: '720p',
  large: '480p', medium: '360p', small: '240p', tiny: '144p', auto: 'Auto',
};
const Q_RANK = {
  tiny: 0, small: 1, medium: 2, large: 3, hd720: 4, hd1080: 5, hd1440: 6, hd2160: 7, highres: 8,
};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const HIDE_MS = 2600;

const I = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M7.00 4.30L13.30 8.45L13.30 15.55L7.00 19.70Z" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/><path d="M13.30 8.45L18.70 12.00L13.30 15.55Z" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/></g></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M6.00 6.00L9.00 6.00L9.00 18.00L6.00 18.00Z" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/><path d="M15.00 6.00L18.00 6.00L18.00 18.00L15.00 18.00Z" fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"/></g></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 10.2A8.2 8.2 0 1 1 3.9 14"/><path d="M4.1 4.7v5.4h5.4"/><text x="12.4" y="15.6" text-anchor="middle" font-size="7.2" font-weight="700" fill="currentColor" stroke="none" font-family="inherit">10</text></svg>',
  fwd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.6 10.2A8.2 8.2 0 1 0 20.1 14"/><path d="M19.9 4.7v5.4h-5.4"/><text x="11.6" y="15.6" text-anchor="middle" font-size="7.2" font-weight="700" fill="currentColor" stroke="none" font-family="inherit">10</text></svg>',
  vol: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path clip-rule="evenodd" fill-rule="evenodd" d="M14 22h-2.35l-.275-.219L6.648 18H4.5C2.567 18 1 16.433 1 14.5v-5C1 7.567 2.567 6 4.5 6h2.148l4.727-3.781.274-.219H14v20zM7.625 7.781L7.351 8H4.5C3.672 8 3 8.672 3 9.5v5c0 .828.672 1.5 1.5 1.5h2.85l.275.219 4.375 3.5V4.28l-4.375 3.5z"/><path d="M20.817 5.098C22.192 7.05 23 9.432 23 12c0 2.568-.808 4.95-2.183 6.902l-1.634-1.152C20.328 16.124 21 14.142 21 12s-.672-4.124-1.817-5.75l1.634-1.152zm-3.252 2.33C18.47 8.724 19 10.302 19 12s-.53 3.276-1.435 4.572l-1.64-1.144C16.602 14.456 17 13.276 17 12c0-1.276-.398-2.456-1.075-3.428l1.64-1.144z"/></g></svg>',
  muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M16 22h-2.35l-.275-.219-3.842-3.073 1.424-1.424L14 19.72v-5.477l2-2V22z"/><path clip-rule="evenodd" fill-rule="evenodd" d="M16 6.586l4.293-4.293 1.414 1.414-18 18-1.414-1.414 2.657-2.658C3.795 17.063 3 15.875 3 14.5v-5C3 7.567 4.567 6 6.5 6h2.148l4.727-3.781.274-.219H16v4.586zM9.625 7.78L9.351 8H6.5C5.672 8 5 8.672 5 9.5v5c0 .828.672 1.5 1.5 1.5h.086L14 8.586V4.28l-4.375 3.5z"/></g></svg>',
  voloff: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M16 22h-2.35l-.275-.219-3.842-3.073 1.424-1.424L14 19.72v-5.477l2-2V22z"/><path clip-rule="evenodd" fill-rule="evenodd" d="M16 6.586l4.293-4.293 1.414 1.414-18 18-1.414-1.414 2.657-2.658C3.795 17.063 3 15.875 3 14.5v-5C3 7.567 4.567 6 6.5 6h2.148l4.727-3.781.274-.219H16v4.586zM9.625 7.78L9.351 8H6.5C5.672 8 5 8.672 5 9.5v5c0 .828.672 1.5 1.5 1.5h.086L14 8.586V4.28l-4.375 3.5z"/></g></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M10.54 1.75h2.92l1.57 2.36c.11.17.32.25.53.21l2.53-.59 2.17 2.17-.58 2.54c-.05.2.04.41.21.53l2.36 1.57v2.92l-2.36 1.57c-.17.12-.26.33-.21.53l.58 2.54-2.17 2.17-2.53-.59c-.21-.04-.42.04-.53.21l-1.57 2.36h-2.92l-1.58-2.36c-.11-.17-.32-.25-.52-.21l-2.54.59-2.17-2.17.58-2.54c.05-.2-.03-.41-.21-.53l-2.35-1.57v-2.92L4.1 8.97c.18-.12.26-.33.21-.53L3.73 5.9 5.9 3.73l2.54.59c.2.04.41-.04.52-.21l1.58-2.36zm1.07 2l-.98 1.47C10.05 6.08 9 6.5 7.99 6.27l-1.46-.34-.6.6.33 1.46c.24 1.01-.18 2.07-1.05 2.64l-1.46.98v.78l1.46.98c.87.57 1.29 1.63 1.05 2.64l-.33 1.46.6.6 1.46-.34c1.01-.23 2.06.19 2.64 1.05l.98 1.47h.78l.97-1.47c.58-.86 1.63-1.28 2.65-1.05l1.45.34.61-.6-.34-1.46c-.23-1.01.18-2.07 1.05-2.64l1.47-.98v-.78l-1.47-.98c-.87-.57-1.28-1.63-1.05-2.64l.34-1.46-.61-.6-1.45.34c-1.02.23-2.07-.19-2.65-1.05l-.97-1.47h-.78zM12 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5c.82 0 1.5-.67 1.5-1.5s-.68-1.5-1.5-1.5zM8.5 12c0-1.93 1.56-3.5 3.5-3.5 1.93 0 3.5 1.57 3.5 3.5s-1.57 3.5-3.5 3.5c-1.94 0-3.5-1.57-3.5-3.5z"/></g></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><g><path d="M13 3h8v8h-2V6.41l-5.043 5.05-1.414-1.42L17.586 5H13V3zm-1.543 10.96L6.414 19H11v2H3v-8h2v4.59l5.043-5.05 1.414 1.42z"/></g></svg>',
  exitfull: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v4.2a.8.8 0 0 1-.8.8H4M20 9h-4.2a.8.8 0 0 1-.8-.8V4M15 20v-4.2a.8.8 0 0 1 .8-.8H20M4 15h4.2a.8.8 0 0 1 .8.8V20"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>',
  backche: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 6.5 9 12l5.5 5.5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.6 9.6 17 19 6.8"/></svg>',
  loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.4A4.4 4.4 0 0 1 8.4 5h8.2M18.5 2.8l2.7 2.2-2.7 2.2M20 14.6A4.4 4.4 0 0 1 15.6 19H7.4M5.5 21.2 2.8 19l2.7-2.2"/></svg>',
  speed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 17a8.6 8.6 0 1 1 15.6 0"/><path d="M12 12.6l3.4-3"/><circle cx="12" cy="13.6" r="1.3" fill="currentColor" stroke="none"/></svg>',
  hd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6.5" width="18" height="11" rx="2.6"/><path d="M8 10v4M8 12h2.4M10.4 10v4M14.4 10v4h1.2a2 2 0 0 0 0-4h-1.2Z"/></svg>',
  glow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.1"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.9 1.9M16.7 16.7l1.9 1.9M18.6 5.4l-1.9 1.9M7.3 16.7l-1.9 1.9"/></svg>',
  keys: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.6" y="6.4" width="18.8" height="11.2" rx="2.6"/><path d="M6.4 10h.01M9.6 10h.01M12.8 10h.01M16 10h.01M6.4 13.6h.01M9.6 13.6h4.4M16.6 13.6h.01"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.4 13.6a3.9 3.9 0 0 0 5.5 0l2.7-2.7a3.9 3.9 0 0 0-5.5-5.5l-1.1 1.1"/><path d="M13.6 10.4a3.9 3.9 0 0 0-5.5 0l-2.7 2.7a3.9 3.9 0 0 0 5.5 5.5l1.1-1.1"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path d="M12 7.8v5.1"/><circle cx="12" cy="16.2" r="0.9" fill="currentColor" stroke="none"/></svg>',
  replay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 10.2A8.2 8.2 0 1 1 3.9 14"/><path d="M4.1 4.7v5.4h5.4"/></svg>',
};

/* ------------------------------------------------------------------ helpers */

/** "16 / 9" -> 1.7778, for the css that has to size a box by the picture's shape */
function aspectNumber(a) {
  const parts = String(a || '').split('/');
  const n = parseFloat(parts[0]);
  const d = parseFloat(parts[1] || '1');
  if (!isFinite(n) || !isFinite(d) || n <= 0 || d <= 0) return 16 / 9;
  return n / d;
}

export function parseYouTubeId(input) {
  if (!input) return '';
  const s = String(input).trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|\/embed\/|\/shorts\/|\/live\/|\/v\/|[?&]v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

function clock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? h + ':' : '') + mm + ':' + String(r).padStart(2, '0');
}

function injectCss() {
  if (document.querySelector('link[data-mxp3-css]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = CSS_HREF;
  l.dataset.mxp3Css = '1';
  document.head.appendChild(l);
}

let apiPromise = null;
function loadApi() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      try { if (typeof prev === 'function') prev(); } catch (e) { /* ignore */ }
      resolve(window.YT);
    };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement('script');
      s.src = API_SRC;
      s.async = true;
      s.onerror = () => reject(new Error('YouTube player failed to load'));
      document.head.appendChild(s);
    }
    let n = 0;
    const t = setInterval(() => {
      if (window.YT && window.YT.Player) { clearInterval(t); resolve(window.YT); }
      else if (++n > 150) { clearInterval(t); reject(new Error('YouTube player timed out')); }
    }, 100);
  });
  return apiPromise;
}

const metaCache = new Map();

/** One keyless call gives the video's own title and thumbnail. */
async function fetchMeta(id) {
  if (!id) return { title: '', thumbnail: '' };
  if (metaCache.has(id)) return metaCache.get(id);
  let out = { title: '', thumbnail: '' };
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' +
      encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) {
      const j = await r.json();
      out = {
        title: typeof j.title === 'string' ? j.title : '',
        thumbnail: typeof j.thumbnail_url === 'string' ? j.thumbnail_url : '',
      };
    }
  } catch (e) { /* offline or blocked: the id still gives us the poster */ }
  metaCache.set(id, out);
  return out;
}

/* ------------------------------------------------------------------- player */

export function mountPlayer(host, options = {}) {
  if (!host) throw new Error('mountPlayer(host, options): host element is required');
  injectCss();

  const opts = Object.assign({ showInput: true, autoplay: false, aspect: '16 / 9' }, options || {});
  let videoId = parseYouTubeId(opts.videoId || opts.url || '');
  let title = opts.title || '';
  let subtitle = opts.subtitle || '';
  let yt = null;
  let ready = false;
  let state = -1;            // YT state
  let duration = 0;
  let current = 0;
  let buffered = 0;
  let speed = 1;
  let loop = false;
  let quality = 'auto';
  let wantedQuality = 'auto';
  let dragging = false;
  let hideTimer = 0;
  let tickTimer = 0;
  let started = false;       // first play happened
  let destroyed = false;
  let menuView = 'root';
  /* on by default; the choice outlives the page, so a phone that struggles
     with the glow only has to turn it off once */
  let ambient = true;
  try { if (localStorage.getItem('mxp3:ambient') === '0') ambient = false; } catch (e) { /* private mode */ }
  let holding = false;       // stopped because the stream is below the floor
  let holdStart = 0;
  let holdInt = 0;
  let holdDeadline = 0;
  let lowTimer = 0;
  let holdFails = 0;
  let lowGraceUntil = 0;

  host.classList.add('mxp3-shell');
  host.innerHTML = `
    <form class="mxp3-src" novalidate>
      <span class="mxp3-src-ico">${I.link}</span>
      <input class="mxp3-src-input" type="text" inputmode="url" autocomplete="off" spellcheck="false"
             placeholder="Paste a YouTube link to play it here" aria-label="YouTube link">
      <button class="mxp3-src-btn" type="submit">Play</button>
    </form>
    <div class="mxp3-src-msg" role="status" aria-live="polite"></div>
    <div class="mxp3" tabindex="0" role="region" aria-label="Video player">
      <div class="mxp3-amb" aria-hidden="true"></div>
      <div class="mxp3-stage">
        <div class="mxp3-yt"></div>
        <div class="mxp3-poster" aria-hidden="true"></div>
        <div class="mxp3-empty"><i aria-hidden="true">${I.play}</i><b>Paste a lecture link to play it</b><small>Any YouTube link or video id works. The title and poster come from the link itself.</small></div>
        <div class="mxp3-bigplay" role="button" tabindex="0" aria-label="Play video">
          <span class="mxp3-bigplay-vis" aria-hidden="true">${I.play}</span>
        </div>
        <div class="mxp3-spinner" aria-hidden="true"><i></i></div>
        <div class="mxp3-qhold" aria-hidden="true"><i></i><span>Buffering in higher quality</span></div>
        <div class="mxp3-ripple" aria-hidden="true"></div>
        <div class="mxp3-speed" aria-hidden="true">${I.speed}<span>2× Speed</span></div>
        <div class="mxp3-flash" aria-hidden="true"></div>
      </div>
      <div class="mxp3-ui">
        <div class="mxp3-shade"></div>
        <div class="mxp3-top">
          <div class="mxp3-titles">
            <div class="mxp3-title"></div>
            <div class="mxp3-sub"></div>
          </div>
        </div>
        <div class="mxp3-bar">
          <div class="mxp3-scrub" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuenow="0">
            <div class="mxp3-line">
              <div class="mxp3-buffered"></div>
              <div class="mxp3-hovered"></div>
              <div class="mxp3-played"></div>
              <div class="mxp3-knob"></div>
            </div>
            <div class="mxp3-tip"><span></span></div>
          </div>
          <div class="mxp3-row">
            <div class="mxp3-left">
              <button class="mxp3-btn mxp3-play" type="button" aria-label="Play">${I.play}</button>
              <div class="mxp3-vol">
                <button class="mxp3-btn mxp3-mute" type="button" aria-label="Mute">${I.vol}</button>
                <div class="mxp3-volslide"><input type="range" min="0" max="100" step="1" value="100" aria-label="Volume"></div>
              </div>
              <div class="mxp3-time"><span class="mxp3-cur">0:00</span><span class="mxp3-sep">/</span><span class="mxp3-dur">0:00</span></div>
            </div>
            <div class="mxp3-right">
              <button class="mxp3-btn mxp3-gear" type="button" aria-label="Settings" aria-expanded="false">${I.gear}<span class="mxp3-badge" hidden>HD</span></button>
              <button class="mxp3-btn mxp3-full" type="button" aria-label="Full screen">${I.full}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="mxp3-menu" role="menu" hidden></div>
      <div class="mxp3-over" hidden>
        <div class="mxp3-over-card">
          <div class="mxp3-over-ico">${I.alert}</div>
          <div class="mxp3-over-text"></div>
          <button class="mxp3-over-btn" type="button"></button>
        </div>
      </div>
    </div>`;

  const $ = (sel) => host.querySelector(sel);
  const root = $('.mxp3');
  const stage = $('.mxp3-stage');
  const ytHost = $('.mxp3-yt');
  const poster = $('.mxp3-poster');
  const ambEl = $('.mxp3-amb');
  const bigplay = $('.mxp3-bigplay');
  const spinner = $('.mxp3-spinner');
  const flash = $('.mxp3-flash');
  const rippleEl = $('.mxp3-ripple');
  const titleEl = $('.mxp3-title');
  const subEl = $('.mxp3-sub');
  const scrub = $('.mxp3-scrub');
  const line = $('.mxp3-line');
  const playedEl = $('.mxp3-played');
  const bufferedEl = $('.mxp3-buffered');
  const hoveredEl = $('.mxp3-hovered');
  const knobEl = $('.mxp3-knob');
  const tip = $('.mxp3-tip');
  const tipText = tip.querySelector('span');
  const playBtn = $('.mxp3-play');
  const muteBtn = $('.mxp3-mute');
  const volSlide = $('.mxp3-volslide');
  const volInput = volSlide.querySelector('input');
  const curEl = $('.mxp3-cur');
  const durEl = $('.mxp3-dur');
  const gearBtn = $('.mxp3-gear');
  const badge = $('.mxp3-badge');
  const fullBtn = $('.mxp3-full');
  const menu = $('.mxp3-menu');
  const over = $('.mxp3-over');
  const overText = $('.mxp3-over-text');
  const overBtn = $('.mxp3-over-btn');
  const srcForm = $('.mxp3-src');
  const srcInput = $('.mxp3-src-input');
  const srcMsg = $('.mxp3-src-msg');

  /* through a custom property, not an inline aspect-ratio: the stacked phone
     layout has to be able to switch the aspect ratio off */
  root.style.setProperty('--mxp3-aspect', opts.aspect);
  root.style.setProperty('--mxp3-ar', String(aspectNumber(opts.aspect)));
  if (!opts.showInput) { srcForm.hidden = true; srcMsg.hidden = true; }

  /* When the page around us already has its own "YouTube link or video id"
     field, two fields on one card reads as a bug: hide mine and let theirs
     drive this player directly, in place, with no remount and no flash. */
  const pageInput = (() => {
    try {
      const sel = 'input[aria-label="YouTube link or video id"], input[placeholder*="video id" i]';
      const found = document.querySelector(sel);
      return found && !host.contains(found) ? found : null;
    } catch (e) { return null; }
  })();
  if (pageInput) {
    srcForm.hidden = true;
    srcMsg.hidden = true;
    const fromPage = () => {
      const v = (pageInput.value || '').trim();
      if (parseYouTubeId(v)) load(v, { fromInput: true });
    };
    pageInput.addEventListener('paste', () => setTimeout(fromPage, 0));
    pageInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') fromPage(); });
  }

  /* ---------------------------------------------------------- render state */

  function setTitle(t, s) {
    title = t || '';
    subtitle = s !== undefined ? s : subtitle;
    titleEl.textContent = title;
    subEl.textContent = subtitle;
    titleEl.hidden = !title;
    subEl.hidden = !subtitle;
    root.classList.toggle('has-title', !!title);
  }

  function setPoster(id, remoteThumb) {
    if (!id) { poster.style.backgroundImage = ''; ambEl.style.backgroundImage = ''; host.classList.remove('is-ambient'); return; }
    if (remoteThumb) {
      poster.style.backgroundImage = `url("${remoteThumb}")`;
      ambEl.style.backgroundImage = `url("${remoteThumb}")`;
      applyAmbient();
      return;
    }
    /* maxres first, then the 16:9 720 still, then the 4:3 default. The last
       two are what actually exist for most lectures, and hqdefault carries its
       own black bars, which read as a gap above and below the picture. */
    const chain = ['maxresdefault', 'hq720', 'hqdefault'].map((k) => `https://i.ytimg.com/vi/${id}/${k}.jpg`);
    const use = (u) => { poster.style.backgroundImage = `url("${u}")`; ambEl.style.backgroundImage = `url("${u}")`; };
    let idx = 0;
    const nextStill = () => {
      if (idx >= chain.length) return;
      const u = chain[idx++];
      const img = new Image();
      img.onload = () => use(u);
      img.onerror = nextStill;
      img.src = u;
    };
    nextStill();
  }

  /* YouTube's automatic captions, off at the source: the module is unloaded
     and any active track cleared, which is what actually stops the text being
     drawn. Hiding a control would not: the track keeps painting. Re-asserted
     when a video starts and once more shortly after, because the captions
     module can be pulled in lazily a moment after the player is ready. */
  let capsFor = '';
  function killCaptions() {
    try { yt.setOption('captions', 'track', {}); } catch (e) { /* older builds */ }
    try { yt.unloadModule('captions'); } catch (e) { /* already unloaded */ }
  }

  function setPlayIcon(playing) {
    playBtn.innerHTML = playing ? I.pause : I.play;
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }

  /* one place decides whether the chrome is up, so it can never end up half
     shown: the class, the flag and the idle timer all move together */
  let uiVisible = true;
  function showUi(show) {
    uiVisible = show;
    root.classList.toggle('ui-hidden', !show);
    if (!show) {
      clearTimeout(hideTimer);
      hideTimer = 0;
      const a = document.activeElement;
      if (a && a !== root && root.contains(a) && !menu.contains(a)) a.blur();
    }
  }

  function bumpUi() {
    showUi(true);
    clearTimeout(hideTimer);
    if (state === 1 && !menuOpen() && !dragging) {
      hideTimer = setTimeout(() => showUi(false), HIDE_MS);
    }
  }

  function menuOpen() { return !menu.hidden; }

  function flashSeek(dir) {
    flash.textContent = (dir < 0 ? '« ' : '') + '10s' + (dir > 0 ? ' »' : '');
    flash.classList.remove('on');
    void flash.offsetWidth;
    flash.classList.add('on');
  }

  function paintProgress() {
    const pct = duration ? Math.min(100, (current / duration) * 100) : 0;
    playedEl.style.width = pct + '%';
    knobEl.style.left = pct + '%';
    bufferedEl.style.width = (buffered ? Math.min(100, buffered * 100) : 0) + '%';
    scrub.setAttribute('aria-valuenow', String(Math.round(current)));
    scrub.setAttribute('aria-valuemax', String(Math.round(duration)));
    scrub.setAttribute('aria-valuetext', clock(current) + ' of ' + clock(duration));
    curEl.textContent = clock(current);
    durEl.textContent = duration ? clock(duration) : '0:00';
  }

  function setLoading(on) { root.classList.toggle('is-loading', !!on); }

  function showOver(icon, text, btnText, action, kind) {
    over.classList.toggle('is-end', kind === 'end');
    over.querySelector('.mxp3-over-ico').innerHTML = icon;
    overText.textContent = text;
    overBtn.textContent = btnText;
    overBtn.onclick = action;
    over.hidden = false;
    root.classList.add('is-over');
  }
  function hideOver() { over.hidden = true; root.classList.remove('is-over'); }

  function updateBadge() {
    const label = Q_LABEL[quality] || '';
    const hd = /1080|720|1440|2160|4320/.test(label);
    badge.hidden = !hd;
  }

  /* --------------------------------------------------------------- menu */

  function row(icon, label, value, action, extra) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mxp3-mrow' + (extra || '');
    el.setAttribute('role', 'menuitem');
    el.innerHTML = `<span class="mxp3-mico">${icon}</span><span class="mxp3-mlabel">${label}</span>` +
      (value ? `<span class="mxp3-mval">${value}</span>` : '') +
      `<span class="mxp3-mchev">${I.chev}</span>`;
    el.addEventListener('click', action);
    return el;
  }

  function head(label) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mxp3-mhead';
    el.innerHTML = `<span class="mxp3-mchev">${I.backche}</span><span>${label}</span>`;
    el.addEventListener('click', () => renderMenu('root'));
    return el;
  }

  function optRow(label, selected, action) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mxp3-mrow mxp3-mopt' + (selected ? ' is-on' : '');
    el.setAttribute('role', 'menuitemradio');
    el.setAttribute('aria-checked', selected ? 'true' : 'false');
    el.innerHTML = `<span class="mxp3-mlabel">${label}</span><span class="mxp3-mcheck">${selected ? I.check : ''}</span>`;
    el.addEventListener('click', action);
    return el;
  }

  function renderMenu(view) {
    menuView = view || 'root';
    menu.innerHTML = '';
    if (menuView === 'root') {
      const qLabel = wantedQuality === 'auto'
        ? 'Auto' + (quality && quality !== 'auto' && Q_LABEL[quality] ? ' (' + Q_LABEL[quality] + ')' : '')
        : (Q_LABEL[wantedQuality] || 'Auto');
      menu.append(row(I.hd, 'Quality', qLabel, () => renderMenu('quality')));
      menu.append(row(I.speed, 'Playback speed', speed === 1 ? 'Normal' : speed + '×', () => renderMenu('speed')));
      const loopRow = row(I.loop, 'Loop', '', toggleLoop, ' mxp3-mtoggle');
      const sw = document.createElement('span');
      sw.className = 'mxp3-switch' + (loop ? ' is-on' : '');
      sw.innerHTML = '<i></i>';
      loopRow.querySelector('.mxp3-mchev').replaceWith(sw);
      menu.append(loopRow);
      const ambRow = row(I.glow, 'Ambient colour', '', toggleAmbient, ' mxp3-mtoggle');
      const ambSw = document.createElement('span');
      ambSw.className = 'mxp3-switch' + (ambient ? ' is-on' : '');
      ambSw.innerHTML = '<i></i>';
      ambRow.querySelector('.mxp3-mchev').replaceWith(ambSw);
      menu.append(ambRow);
      menu.append(row(I.keys, 'Keyboard shortcuts', '', () => renderMenu('keys')));
    } else if (menuView === 'quality') {
      menu.append(head('Quality'));
      const levels = (yt && ready && typeof yt.getAvailableQualityLevels === 'function')
        ? yt.getAvailableQualityLevels().filter(Boolean) : [];
      menu.append(optRow('Auto', wantedQuality === 'auto', () => setQuality('auto')));
      const fnote = document.createElement('div');
      fnote.className = 'mxp3-mnote';
      fnote.textContent = wantedQuality === 'auto'
        ? 'Never plays below 360p.'
        : 'Chosen by hand: the 360p floor is off.';
      menu.append(fnote);
      levels.forEach((lv) => {
        if (!Q_LABEL[lv]) return;
        menu.append(optRow(Q_LABEL[lv], wantedQuality === lv, () => setQuality(lv)));
      });
      if (!levels.length) {
        const note = document.createElement('div');
        note.className = 'mxp3-mnote';
        note.textContent = 'YouTube chooses the size for this video.';
        menu.append(note);
      }
    } else if (menuView === 'speed') {
      menu.append(head('Playback speed'));
      SPEEDS.forEach((s) => {
        menu.append(optRow(s === 1 ? 'Normal' : s + '×', speed === s, () => setSpeed(s)));
      });
    } else if (menuView === 'keys') {
      menu.append(head('Keyboard shortcuts'));
      const list = [
        ['Space / K', 'Play or pause'],
        ['J / L', 'Back or forward 10 seconds'],
        ['← / →', 'Back or forward 5 seconds'],
        ['↑ / ↓', 'Volume'],
        ['M', 'Mute'],
        ['F', 'Full screen'],
        ['0 – 9', 'Jump to that part'],
      ];
      const wrap = document.createElement('div');
      wrap.className = 'mxp3-mkeys';
      list.forEach(([k, v]) => {
        const r = document.createElement('div');
        r.className = 'mxp3-mkey';
        r.innerHTML = `<kbd>${k}</kbd><span>${v}</span>`;
        wrap.append(r);
      });
      menu.append(wrap);
    }
  }

  function openMenu() {
    if (menuOpen()) return;
    renderMenu('root');
    menu.hidden = false;
    root.classList.add('menu-open');
    gearBtn.setAttribute('aria-expanded', 'true');
    showUi(true);
    clearTimeout(hideTimer);
  }
  function closeMenu() {
    if (!menuOpen()) return;
    menu.hidden = true;
    root.classList.remove('menu-open');
    gearBtn.setAttribute('aria-expanded', 'false');
    bumpUi();
  }

  /* ------------------------------------------------------------- commands */

  function play() {
    if (holding) endHold({ resume: false });
    hideOver();
    if (videoId) applyAmbient();
    started = true;
    poster.classList.add('is-gone');
    if (yt && ready) { yt.playVideo(); }
    else { root.classList.add('want-play'); }
  }
  function pause() {
    if (holding) endHold({ resume: false });
    if (yt && ready) yt.pauseVideo();
  }
  function toggle() { if (state === 1) pause(); else play(); }

  function seek(t) {
    if (!yt || !ready) return;
    const to = Math.max(0, Math.min(duration || 0, t));
    current = to;
    paintProgress();
    yt.seekTo(to, true);
  }

  function nudge(sec) {
    seek(current + sec);
    flashSeek(sec < 0 ? -1 : 1);
    bumpUi();
  }

  function setVolume(v) {
    if (!yt || !ready) return;
    const val = Math.max(0, Math.min(100, Math.round(v)));
    volInput.value = String(val);
    if (val === 0) { yt.mute(); }
    else { yt.unMute(); yt.setVolume(val); }
    muteBtn.innerHTML = val === 0 ? I.muted : I.vol;
    muteBtn.setAttribute('aria-label', val === 0 ? 'Unmute' : 'Mute');
    root.style.setProperty('--mxp3-vol', val + '%');
  }

  function toggleMute() {
    if (!yt || !ready) return;
    if (yt.isMuted() || Number(volInput.value) === 0) setVolume(Number(volInput.dataset.last || 80));
    else { volInput.dataset.last = volInput.value; setVolume(0); }
  }

  function setSpeed(s) {
    speed = s;
    if (yt && ready) yt.setPlaybackRate(s);
    renderMenu(menuView);
  }

  function toggleLoop() {
    loop = !loop;
    renderMenu(menuView);
  }

  /* off means the blurred layer is taken out of the document, not just faded
     out: no compositing work left behind */
  function applyAmbient() {
    ambEl.style.display = ambient ? '' : 'none';
    host.classList.toggle('is-ambient', ambient && !!videoId);
  }

  function toggleAmbient() {
    ambient = !ambient;
    try { localStorage.setItem('mxp3:ambient', ambient ? '1' : '0'); } catch (e) { /* private mode */ }
    applyAmbient();
    renderMenu(menuView);
  }

  /* A picked level is a locked range: both bounds at the chosen size, which is
     the lever that actually works in the current embedded player (measured:
     setPlaybackQualityRange('hd720','hd720') moved a cued embed from 360p to
     720p inside a second and held it). setPlaybackQuality alone is a no-op in
     that build, so it is kept only as a belt-and-braces call. Auto leaves the
     range open above the 360p floor, so a viewer who never touches the button
     sees no change. */
  let rangeAt = 0;
  function assertRange(level) {
    if (!yt || !ready) return;
    try {
      if (typeof yt.setPlaybackQualityRange === 'function') yt.setPlaybackQualityRange(level, level);
      if (typeof yt.setPlaybackQuality === 'function') yt.setPlaybackQuality(level);
      rangeAt = Date.now();
    } catch (e) { /* YouTube decides */ }
  }

  function setQuality(q) {
    wantedQuality = q;
    if (holding) endHold({ resume: false });
    if (yt && ready) {
      try {
        if (q === 'auto') {
          /* a floor, not a fixed size: YouTube keeps the freedom to go up,
             and we stop the picture if it goes below the floor */
          if (typeof yt.setPlaybackQualityRange === 'function') yt.setPlaybackQualityRange(MIN_QUALITY, 'default');
          else if (typeof yt.setPlaybackQuality === 'function') yt.setPlaybackQuality(MIN_QUALITY);
        } else {
          assertRange(q);
        }
      } catch (e) { /* YouTube decides */ }
    }
    renderMenu(menuView);
  }

  /* ------------------------------------------------------- quality floor */

  /* YouTube treats its quality API as a hint and the adaptive algorithm can
     hand back a lower stream anyway, so the hint is only half of it: when a
     low stream is actually reported we stop and hold the picture until a
     higher one arrives, then resume where it was. */
  const MIN_QUALITY = 'medium';     // 360p
  const MIN_RANK = Q_RANK[MIN_QUALITY];
  const LOW_SETTLE_MS = 1500;       // a low report has to persist this long
  const HOLD_MS = 6000;             // longest we hold before giving up
  const HOLD_PROBE_MS = 2000;       // re-ask while holding
  const HOLD_RETRY_MS = 30000;      // quiet period after a give-up
  const HOLD_MAX_FAILS = 3;         // give-ups in a row before the floor stops holding

  function rankOf(q) {
    const k = String(q || '');
    return Object.prototype.hasOwnProperty.call(Q_RANK, k) ? Q_RANK[k] : -1;
  }

  function applyQualityFloor() {
    if (!yt || !ready || wantedQuality !== 'auto') return;
    try {
      if (typeof yt.setPlaybackQualityRange === 'function') {
        yt.setPlaybackQualityRange(MIN_QUALITY, 'default');
      }
    } catch (e) { /* YouTube decides */ }
  }

  /* both the API event and the 250ms poll land here */
  function watchQuality(q) {
    const name = String(q || '');
    if (name && name !== quality) { quality = name; updateBadge(); }
    if (!ready || destroyed) return;
    const r = rankOf(name);
    /* a picked level: if YouTube reports something below it, put the range
       back. Throttled to one call a second so a stubborn stream cannot turn
       this into a loop. */
    if (wantedQuality !== 'auto') {
      const want = rankOf(wantedQuality);
      if (r >= 0 && want >= 0 && r < want && Date.now() - rangeAt > 1000) {
        assertRange(wantedQuality);
      }
      return;
    }
    if (holding) {
      if (r >= MIN_RANK) endHold({ recovered: true });
      return;
    }
    if (r < 0 || r >= MIN_RANK) { clearTimeout(lowTimer); lowTimer = 0; return; }
    if (state !== 1 || wantedQuality !== 'auto') { clearTimeout(lowTimer); lowTimer = 0; return; }
    if (Date.now() < lowGraceUntil || holdFails >= HOLD_MAX_FAILS) return;
    if (lowTimer) return;
    lowTimer = setTimeout(() => {
      lowTimer = 0;
      if (stillLow()) startHold();
    }, LOW_SETTLE_MS);
  }

  function stillLow() {
    if (!yt || !ready || destroyed || state !== 1 || wantedQuality !== 'auto') return false;
    let q = '';
    try { q = (yt.getPlaybackQuality && yt.getPlaybackQuality()) || quality; } catch (e) { q = quality; }
    const r = rankOf(q);
    return r >= 0 && r < MIN_RANK;
  }

  function startHold() {
    if (holding || !yt || !ready) return;
    holding = true;
    holdStart = Date.now();
    try { yt.pauseVideo(); } catch (e) { /* ignore */ }
    root.classList.add('is-qhold');
    showUi(true);
    clearTimeout(hideTimer);
    probe();
    clearInterval(holdInt);
    holdInt = setInterval(() => { if (holding) probe(); }, HOLD_PROBE_MS);
    clearTimeout(holdDeadline);
    holdDeadline = setTimeout(() => endHold({}), HOLD_MS);
  }

  /* asking for the position we are already on makes the player fetch that
     segment again, which is what can move the pick while we are paused */
  function probe() {
    applyQualityFloor();
    try { if (typeof yt.seekTo === 'function') yt.seekTo(current, true); } catch (e) { /* ignore */ }
  }

  function endHold({ recovered = false, resume = true } = {}) {
    if (!holding) return;
    holding = false;
    clearInterval(holdInt); holdInt = 0;
    clearTimeout(holdDeadline); holdDeadline = 0;
    clearTimeout(lowTimer); lowTimer = 0;
    root.classList.remove('is-qhold');
    if (recovered) {
      holdFails = 0;
    } else {
      holdFails += 1;
      lowGraceUntil = Date.now() + HOLD_RETRY_MS;
    }
    if (resume && yt && ready) { try { yt.playVideo(); } catch (e) { /* ignore */ } }
    bumpUi();
  }

  function resetHold() {
    holding = false;
    clearInterval(holdInt); holdInt = 0;
    clearTimeout(holdDeadline); holdDeadline = 0;
    clearTimeout(lowTimer); lowTimer = 0;
    holdFails = 0;
    lowGraceUntil = 0;
    root.classList.remove('is-qhold');
  }

  let cssFs = false;
  function isFs() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement) || cssFs;
  }
  function toggleFs() {
    if (isFs()) {
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else { cssFs = false; root.classList.remove('mxp3-fs'); syncFs(); }
      return;
    }
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (req) {
      try {
        const p = req.call(root);
        if (p && p.catch) p.catch(() => { cssFs = true; root.classList.add('mxp3-fs'); syncFs(); });
      } catch (e) { cssFs = true; root.classList.add('mxp3-fs'); syncFs(); }
    } else { cssFs = true; root.classList.add('mxp3-fs'); syncFs(); }
  }
  function syncFs() {
    const on = isFs();
    root.classList.toggle('is-fs', on);
    host.classList.toggle('is-fs', on);
    fullBtn.innerHTML = on ? I.exitfull : I.full;
    fullBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  }

  /* ----------------------------------------------------------- YT plumbing */

  function destroyYt() {
    try { if (yt && yt.destroy) yt.destroy(); } catch (e) { /* ignore */ }
    yt = null; ready = false;
    ytHost.innerHTML = '';
  }

  function makeYt(id, startAt, autoplay) {
    return loadApi().then((YT) => {
      if (destroyed) return;
      const target = document.createElement('div');
      ytHost.innerHTML = '';
      ytHost.appendChild(target);
      yt = new YT.Player(target, {
        videoId: id,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          controls: 0, modestbranding: 1, rel: 0, iv_load_policy: 3, disablekb: 1,
          fs: 0, playsinline: 1, cc_load_policy: 0, autoplay: autoplay ? 1 : 0,
          start: Math.max(0, Math.floor(startAt || 0)),
          origin: location.origin,
        },
        events: {
          onReady: () => {
            if (destroyed) return;
            ready = true;
            killCaptions();
            setTimeout(killCaptions, 500);
            setLoading(false);
            /* cued: our poster stays over the frame, so YouTube's own cued
               overlay and its red play button are never on screen, and our own
               button is what sits in the middle until the first play */
            if (!started) root.classList.add('is-cued');
            duration = yt.getDuration() || 0;
            speed = yt.getPlaybackRate() || 1;
            try { yt.setVolume(Number(volInput.value) || 100); } catch (e) { /* ignore */ }
            if (wantedQuality !== 'auto') setQuality(wantedQuality);
            else applyQualityFloor();
            paintProgress();
            if (root.classList.contains('want-play')) { root.classList.remove('want-play'); yt.playVideo(); }
            else if (opts.autoplay) play();
            const fr = ytHost.querySelector('iframe');
            if (fr) { fr.setAttribute('tabindex', '-1'); fr.setAttribute('aria-hidden', 'true'); }
            if (typeof opts.onReady === 'function') opts.onReady(api);
          },
          onStateChange: (e) => {
            state = e.data;
            root.classList.toggle('is-playing', state === 1);
            root.classList.toggle('is-paused', state === 2 && started);
            if (state === 1) {
              if (capsFor !== videoId) { capsFor = videoId; killCaptions(); setTimeout(killCaptions, 600); }
              started = true;
              setLoading(false);
              poster.classList.add('is-gone');
              /* from the first playing frame our own centre button is gone for
                 good: a pause or a seek must not bring it back, and YouTube's
                 own play/pause is what the middle shows */
              root.classList.remove('is-cued');
            }
            if (state === 3) setLoading(true);
            if (state === 0) {
              setLoading(false);
              endHold({ resume: false });
              host.classList.remove('is-ambient');
              if (loop) { yt.seekTo(0, true); yt.playVideo(); return; }
              showOver(I.replay, 'Lecture finished', 'Watch again', () => { hideOver(); seek(0); play(); }, 'end');
              showUi(true);
            }
            setPlayIcon(state === 1);
            if (state === 1) bumpUi(); else { showUi(true); clearTimeout(hideTimer); }
            if (typeof opts.onStateChange === 'function') opts.onStateChange(state, api);
          },
          onPlaybackQualityChange: (e) => {
            if (destroyed) return;
            watchQuality(e && e.data);
            if (typeof opts.onQualityChange === 'function') opts.onQualityChange(e && e.data);
          },
          onError: (e) => {
            setLoading(false);
            endHold({ resume: false });
            const code = e && e.data;
            const blocked = code === 101 || code === 150;
            showOver(I.alert,
              blocked ? 'The video owner does not allow this video on other sites.'
                : code === 100 ? 'This video is private or has been removed.'
                  : code === 2 ? 'That link is not a playable video.'
                    : 'This video cannot play here right now.',
              'Try again', () => { hideOver(); reload(); });
            if (typeof opts.onError === 'function') opts.onError(code);
          },
        },
      });
    }).catch(() => {
      showOver(I.alert, 'YouTube could not be reached.', 'Try again', () => { hideOver(); reload(); });
    });
  }

  function tick() {
    if (!yt || !ready || destroyed) return;
    try {
      const d = yt.getDuration();
      if (d && Math.abs(d - duration) > 0.3) { duration = d; }
      if (!dragging) current = yt.getCurrentTime() || 0;
      buffered = yt.getVideoLoadedFraction() || 0;
      const q = yt.getPlaybackQuality ? yt.getPlaybackQuality() : '';
      if (q) watchQuality(q);   // every tick, not only on change: a stream that
                                // starts low and never reports again still counts
      paintProgress();
      if (typeof opts.onProgress === 'function') opts.onProgress({ current, duration, buffered, quality });
    } catch (e) { /* ignore */ }
  }

  function reload() {
    resetHold();
    resetZoom();
    if (!videoId) { showOver(I.alert, 'Paste a YouTube link to play a lecture.', 'Close', hideOver); return; }
    root.classList.remove('is-empty');
    destroyYt();
    setLoading(true);
    hideOver();
    poster.classList.remove('is-gone');
    setPoster(videoId);
    setTitle(title || '');
    makeYt(videoId, opts.startAt, opts.autoplay).then(() => {
      tickTimer = tickTimer || setInterval(tick, 250);
    });
  }

  function load(input, { fromInput } = {}) {
    const id = parseYouTubeId(input);
    if (!id) {
      srcMsg.textContent = 'That does not look like a YouTube link.';
      srcMsg.classList.add('is-bad');
      srcInput.classList.add('is-bad');
      return false;
    }
    srcMsg.textContent = '';
    srcMsg.classList.remove('is-bad');
    srcInput.classList.remove('is-bad');
    const changed = id !== videoId;
    videoId = id;
    resetHold();
    resetZoom();
    root.classList.remove('is-empty');
    started = false;
    hideOver();
    closeMenu();
    poster.classList.remove('is-gone');
    setPoster(id);
    if (changed) { setTitle(opts.title && !fromInput ? opts.title : '', opts.subtitle); }
    if (fromInput) srcInput.value = '';
    fetchMeta(id).then((m) => {
      if (id !== videoId) return;
      if (m.thumbnail) setPoster(id, m.thumbnail);
      if (m.title && !(opts.title && !fromInput)) setTitle(m.title, subtitle);
    });
    destroyYt();
    setLoading(true);
    state = -1;
    setPlayIcon(false);
    current = 0; duration = 0; buffered = 0; paintProgress();
    makeYt(id, fromInput ? 0 : opts.startAt, true);
    tickTimer = tickTimer || setInterval(tick, 250);
    if (typeof opts.onVideoChange === 'function') opts.onVideoChange({ videoId: id });
    return true;
  }

  /* --------------------------------------------------------------- events */

  playBtn.addEventListener('click', () => { toggle(); bumpUi(); });
  bigplay.addEventListener('click', (e) => { e.stopPropagation(); play(); });
  bigplay.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } });
  /* this skin has no -10/+10 buttons; the double-tap seek and J/L still work */
  muteBtn.addEventListener('click', toggleMute);
  volInput.addEventListener('input', () => setVolume(Number(volInput.value)));
  gearBtn.addEventListener('click', (e) => { e.stopPropagation(); if (menuOpen()) closeMenu(); else openMenu(); });
  fullBtn.addEventListener('click', () => { toggleFs(); bumpUi(); });

  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);

  root.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    bumpUi();
  });
  /* only a mouse leaving hides the chrome: a touch pointer fires pointerleave
     when the finger lifts, which would undo the very tap that just showed it */
  root.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (state === 1 && !menuOpen()) showUi(false);
  });
  root.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') bumpUi(); });

  /* ------------------------------------------------------------- gestures */

  const ZOOM_MAX = 3;
  const PRESS_MS = 420;
  const DOUBLE_MS = 300;
  /* the chrome state before the press, so a tap toggles what the finger found
     rather than what the press itself just changed */
  let pressUiHidden = false;

  let zoom = 1;
  let panTx = 0, panTy = 0;
  const pointers = new Map();
  let pinch = null;
  let panFrom = null;
  let pressTimer = 0;
  let holdingSpeed = false;
  let rateBeforeHold = 1;
  let tapTimer = 0, tapAt = 0, tapX = 0, tapWasHidden = false;
  let lastPointerTouch = false;
  let suppressUntilEmpty = false;

  function stageBox() { return stage.getBoundingClientRect(); }

  function setZoom(z, cx, cy) {
    const r = stageBox();
    const next = Math.max(1, Math.min(ZOOM_MAX, z));
    if (cx != null) {
      const lr = ytHost.getBoundingClientRect();   /* the scaled layer, not the window */
      root.style.setProperty('--mxp3-zx', (((cx - lr.left) / lr.width) * 100).toFixed(2) + '%');
      root.style.setProperty('--mxp3-zy', (((cy - lr.top) / lr.height) * 100).toFixed(2) + '%');
    }
    zoom = next;
    root.style.setProperty('--mxp3-zoom', zoom <= 1.001 ? '1' : zoom.toFixed(3));
    root.classList.toggle('is-zoomed', zoom > 1.001);
    if (zoom <= 1.001) setPan(0, 0); else setPan(panTx, panTy);
  }

  function setPan(tx, ty) {
    const r = stageBox();
    const maxX = ((zoom - 1) * r.width) / 2;
    const maxY = ((zoom - 1) * r.height) / 2;
    panTx = Math.max(-maxX, Math.min(maxX, tx));
    panTy = Math.max(-maxY, Math.min(maxY, ty));
    root.style.setProperty('--mxp3-tx', panTx.toFixed(1) + 'px');
    root.style.setProperty('--mxp3-ty', panTy.toFixed(1) + 'px');
  }

  function resetZoom() {
    zoom = 1; panTx = 0; panTy = 0; pinch = null; panFrom = null;
    root.classList.remove('zooming', 'is-zoomed');
    root.style.setProperty('--mxp3-zoom', '1');
    root.style.setProperty('--mxp3-tx', '0px');
    root.style.setProperty('--mxp3-ty', '0px');
  }

  function ripple(x, y) {
    const r = stageBox();
    const size = Math.max(r.width, r.height) * 0.85;
    rippleEl.style.width = rippleEl.style.height = size + 'px';
    rippleEl.style.left = (x - r.left - size / 2) + 'px';
    rippleEl.style.top = (y - r.top - size / 2) + 'px';
    rippleEl.classList.remove('on');
    void rippleEl.offsetWidth;
    rippleEl.classList.add('on');
  }

  function seekBy(sec, x, y) {
    nudge(sec);
    if (x != null) ripple(x, y);
  }

  function startHoldSpeed() {
    if (holdingSpeed || !yt || !ready || state !== 1) return;
    holdingSpeed = true;
    rateBeforeHold = speed || 1;
    try { yt.setPlaybackRate(2); } catch (e) { /* ignore */ }
    root.classList.add('is-speedup');
    bumpUi();
  }

  function endHoldSpeed() {
    if (!holdingSpeed) return;
    holdingSpeed = false;
    try { if (yt && ready) yt.setPlaybackRate(rateBeforeHold); } catch (e) { /* ignore */ }
    root.classList.remove('is-speedup');
  }

  function cancelPress() { clearTimeout(pressTimer); pressTimer = 0; }

  function twoPointers() {
    const it = pointers.values();
    return [it.next().value, it.next().value];
  }

  stage.addEventListener('pointerdown', (e) => {
    lastPointerTouch = e.pointerType !== 'mouse';
    pressUiHidden = root.classList.contains('ui-hidden');
    if (e.target.closest('.mxp3-bigplay') || e.target.closest('.mxp3-over')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    if (pointers.size === 2) {
      cancelPress();
      endHoldSpeed();
      const [a, b] = twoPointers();
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      root.classList.add('zooming');
      return;
    }
    if (pointers.size > 2) return;
    panFrom = zoom > 1 ? { x: e.clientX, y: e.clientY, tx: panTx, ty: panTy } : null;
    if (e.pointerType === 'mouse') return;
    pressTimer = setTimeout(() => { pressTimer = 0; startHoldSpeed(); }, PRESS_MS);
  });

  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size >= 2) {
      const [a, b] = twoPointers();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      setZoom(pinch.z0 * (d / pinch.d0), pinch.cx, pinch.cy);
      return;
    }
    if (panFrom && zoom > 1) {
      setPan(panFrom.tx + (e.clientX - panFrom.x), panFrom.ty + (e.clientY - panFrom.y));
      return;
    }
    if (pressTimer && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 10) cancelPress();
  });

  function finishPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    const rec = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    cancelPress();
    if (pinch) {
      if (pointers.size < 2) {
        pinch = null;
        root.classList.remove('zooming');
        if (zoom < 1.08) resetZoom();
      }
      /* the fingers left over from a pinch are not a tap */
      suppressUntilEmpty = pointers.size > 0;
      return;
    }
    if (suppressUntilEmpty) {
      if (pointers.size === 0) suppressUntilEmpty = false;
      return;
    }
    const panned = panFrom && (Math.abs(e.clientX - panFrom.x) > 6 || Math.abs(e.clientY - panFrom.y) > 6);
    /* a press that travelled is a drag or a swipe, never a click, whatever
       pointer made it */
    const dragged = rec && (Math.abs(e.clientX - rec.sx) > 6 || Math.abs(e.clientY - rec.sy) > 6);
    panFrom = null;
    if (panned || dragged) return;
    if (holdingSpeed) { endHoldSpeed(); return; }
    /* while zoomed, a tap is the way back to the whole picture */
    if (zoom > 1.001) { resetZoom(); return; }
    onTap(e);
  }

  stage.addEventListener('pointerup', finishPointer);
  stage.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    cancelPress();
    endHoldSpeed();
    if (pinch && pointers.size < 2) { pinch = null; root.classList.remove('zooming'); }
    panFrom = null;
  });

  /* What a press on the picture does follows YouTube, per input type:
     a mouse click plays and pauses and leaves the chrome alone, a touch tap
     shows and hides the chrome and leaves playback alone. A second touch tap
     inside 300ms is a 10s seek instead, and puts the chrome back up. */
  function onTap(e) {
    const r = stageBox();
    const x = e.clientX - r.left;
    const touch = e.pointerType !== 'mouse';
    const now = Date.now();
    if (touch && tapTimer && now - tapAt < DOUBLE_MS) {
      clearTimeout(tapTimer); tapTimer = 0;
      showUi(true);
      bumpUi();
      seekBy(x < r.width / 2 ? -10 : 10, e.clientX, e.clientY);
      return;
    }
    if (!touch) { toggle(); bumpUi(); return; }
    const hidden = pressUiHidden;
    if (hidden) {
      showUi(true);
      bumpUi();
    } else {
      if (menuOpen()) closeMenu();
      showUi(false);
    }
    tapWasHidden = hidden;
    tapAt = now; tapX = x;
    tapTimer = setTimeout(() => { tapTimer = 0; }, DOUBLE_MS + 20);
  }

  stage.addEventListener('dblclick', (e) => {
    /* a touch double-tap also produces a dblclick; that one belongs to the
       seek above, not to fullscreen */
    if (lastPointerTouch) return;
    if (e.target.closest('.mxp3-bigplay') || e.target.closest('.mxp3-over')) return;
    if (zoom > 1.001) { resetZoom(); return; }
    toggleFs();
    showUi(true);
    bumpUi();
  });

  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;            /* trackpad pinch arrives as ctrl+wheel */
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.08 : 0.93), e.clientX, e.clientY);
  }, { passive: false });

  // progress bar
  function timeFromEvent(e) {
    const r = line.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, e.clientX - r.left));
    return (r.width ? x / r.width : 0) * (duration || 0);
  }
  scrub.addEventListener('pointerdown', (e) => {
    if (!duration) return;
    dragging = true;
    scrub.setPointerCapture(e.pointerId);
    current = timeFromEvent(e);
    paintProgress();
    showUi(true);
  });
  scrub.addEventListener('pointermove', (e) => {
    if (!duration) return;
    const t = timeFromEvent(e);
    if (dragging) {
      current = t;
      paintProgress();
      root.style.setProperty('--mxp3-hover', (line.getBoundingClientRect().width ? (e.clientX - line.getBoundingClientRect().left) / line.getBoundingClientRect().width * 100 : 0) + '%');
    } else {
      const r = line.getBoundingClientRect();
      const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      hoveredEl.style.width = pct * 100 + '%';
      tip.style.left = pct * 100 + '%';
      tip.classList.add('on');
      tipText.textContent = clock(pct * duration);
    }
  });
  scrub.addEventListener('pointerleave', () => { tip.classList.remove('on'); hoveredEl.style.width = '0%'; });
  scrub.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    try { scrub.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    seek(timeFromEvent(e));
  });
  scrub.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); seek(current + 5); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); seek(current - 5); }
    if (e.key === 'Home') { e.preventDefault(); seek(0); }
    if (e.key === 'End') { e.preventDefault(); seek(duration - 1); }
  });

  root.addEventListener('keydown', (e) => {
    if (e.target === srcInput) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
    else if (k === 'j') { e.preventDefault(); nudge(-10); }
    else if (k === 'l') { e.preventDefault(); nudge(10); }
    else if (k === 'arrowleft') { e.preventDefault(); seek(current - 5); }
    else if (k === 'arrowright') { e.preventDefault(); seek(current + 5); }
    else if (k === 'arrowup') { e.preventDefault(); setVolume(Number(volInput.value) + 5); }
    else if (k === 'arrowdown') { e.preventDefault(); setVolume(Number(volInput.value) - 5); }
    else if (k === 'm') { e.preventDefault(); toggleMute(); }
    else if (k === 'f') { e.preventDefault(); toggleFs(); }
    else if (k === 'escape') { closeMenu(); }
    else if (/^[0-9]$/.test(k) && duration) { seek((Number(k) / 10) * duration); }
    bumpUi();
  });

  document.addEventListener('pointerdown', (e) => {
    if (menuOpen() && !menu.contains(e.target) && !gearBtn.contains(e.target)) closeMenu();
  });

  // source bar
  srcForm.addEventListener('submit', (e) => { e.preventDefault(); load(srcInput.value, { fromInput: true }); });
  srcInput.addEventListener('paste', () => {
    setTimeout(() => { if (parseYouTubeId(srcInput.value)) load(srcInput.value, { fromInput: true }); }, 0);
  });
  srcInput.addEventListener('input', () => { srcInput.classList.remove('is-bad'); srcMsg.textContent = ''; });

  /* ------------------------------------------------------------- lifecycle */

  const api = {
    el: root,
    host,
    get player() { return yt; },
    get videoId() { return videoId; },
    play, pause, toggle, seek, setVolume,
    setVideo: (input) => load(input, { fromInput: false }),
    destroy() {
      destroyed = true;
      clearInterval(tickTimer);
      clearTimeout(hideTimer);
      resetHold();
      resetZoom();
      destroyYt();
      host.classList.remove('mxp3-shell');
      host.innerHTML = '';
    },
  };

  setTitle(title, subtitle);
  applyAmbient();
  setPoster(videoId);
  if (videoId) {
    fetchMeta(videoId).then((m) => {
      if (videoId !== api.videoId) return;
      if (m.thumbnail) setPoster(videoId, m.thumbnail);
      if (m.title && !title) setTitle(m.title, subtitle);
    });
    setLoading(true);
    makeYt(videoId, opts.startAt, opts.autoplay).then(() => { tickTimer = setInterval(tick, 250); });
  } else {
    poster.style.backgroundImage = '';
    root.classList.add('is-empty');
  }
  paintProgress();
  updateBadge();
  showUi(true);

  return api;
}

export default mountPlayer;
