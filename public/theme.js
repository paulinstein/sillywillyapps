// Light/dark theme, shared by every page. Loaded in <head> so a saved pick
// is applied before the page draws (no flash of the wrong colors).
// Follows the system until the visitor picks a theme, then remembers the
// pick on this device in localStorage (no cookies).
(function () {
  var root = document.documentElement;
  try {
    var saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') root.setAttribute('data-theme', saved);
  } catch (e) {}

  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function current() {
    return root.getAttribute('data-theme') || (media.matches ? 'dark' : 'light');
  }

  function wire() {
    var button = document.querySelector('.theme-toggle');
    if (!button) return;
    function label() {
      var next = current() === 'dark' ? 'light' : 'dark';
      button.setAttribute('aria-label', 'Switch to ' + next + ' mode');
      button.setAttribute('title', 'Switch to ' + next + ' mode');
    }
    label();
    button.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
      label();
    });
    media.addEventListener('change', label);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();

// Holiday theme: falling snow and a string of Christmas lights, on from
// Thanksgiving (4th Thursday of November) through New Year's Day.
// Preview any time with ?holiday=on (or turn it off with ?holiday=off).
(function () {
  function thanksgiving(year) {
    var firstDay = new Date(year, 10, 1).getDay(); // 0 = Sunday
    var firstThursday = 1 + ((4 - firstDay + 7) % 7);
    return new Date(year, 10, firstThursday + 21);
  }
  function isHolidaySeason(date) {
    var m = date.getMonth();
    if (m === 11) return true; // December
    if (m === 0) return date.getDate() === 1; // New Year's Day
    if (m === 10) return date.getDate() >= thanksgiving(date.getFullYear()).getDate();
    return false;
  }
  window.SillyWilly = { thanksgiving: thanksgiving, isHolidaySeason: isHolidaySeason };

  var root = document.documentElement;
  var forced = (location.search.match(/[?&]holiday=(on|off)\b/) || [])[1];
  var on = forced ? forced === 'on' : isHolidaySeason(new Date());
  if (!on) return;
  root.setAttribute('data-holiday', 'christmas');

  var css =
    '.holiday-lights{position:absolute;top:0;left:0;right:0;height:26px;pointer-events:none;z-index:5;overflow:hidden}' +
    '.holiday-lights::before{content:"";position:absolute;left:-10px;right:-10px;top:-14px;height:24px;border-bottom:2px solid #2f5d3a;border-radius:0 0 50% 50%/0 0 100% 100%}' +
    '.holiday-lights span{position:absolute;top:6px;width:9px;height:14px;border-radius:50% 50% 45% 45%;transform-origin:50% 0;animation:holiday-twinkle 2.4s ease-in-out infinite}' +
    '.holiday-lights span::before{content:"";position:absolute;top:-4px;left:2px;width:5px;height:5px;background:#2f5d3a;border-radius:1px}' +
    '@keyframes holiday-twinkle{0%,100%{opacity:1;filter:brightness(1.1)}50%{opacity:.55;filter:brightness(.8)}}' +
    '.holiday-snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4}' +
    ':root[data-holiday] body{padding-top:26px}' +
    '@media (prefers-reduced-motion: reduce){.holiday-lights span{animation:none}}';

  // Added right away (this script runs in <head>) so the page never jumps.
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  function start() {
    if (getComputedStyle(document.body).position === 'static') document.body.style.position = 'relative';

    // A string of lights across the top of the page.
    var lights = document.createElement('div');
    lights.className = 'holiday-lights';
    lights.setAttribute('aria-hidden', 'true');
    var colors = ['#e8604c', '#ffd84d', '#3fae5a', '#4ea3e0'];
    var count = Math.ceil(window.innerWidth / 34);
    for (var i = 0; i < count; i++) {
      var b = document.createElement('span');
      var x = (i + 0.5) / count;
      b.style.left = 'calc(' + (x * 100).toFixed(2) + '% - 4px)';
      b.style.top = (4 + Math.sin(x * Math.PI) * 8).toFixed(1) + 'px';
      b.style.background = colors[i % colors.length];
      b.style.boxShadow = '0 0 8px ' + colors[i % colors.length];
      b.style.animationDelay = ((i % 4) * 0.6) + 's';
      lights.appendChild(b);
    }
    document.body.insertBefore(lights, document.body.firstChild);

    // Falling snow. Skipped for visitors who ask for less motion.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var canvas = document.createElement('canvas');
    canvas.className = 'holiday-snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var flakes = [];
    var w, h, ratio;
    function resize() {
      ratio = window.devicePixelRatio || 1;
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * ratio; canvas.height = h * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      var want = Math.min(120, Math.round(w * h / 12000));
      while (flakes.length < want) flakes.push(flake(true));
      flakes.length = want;
    }
    function flake(anywhere) {
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10,
        r: 1.2 + Math.random() * 2.6,
        speed: 0.4 + Math.random() * 0.9,
        drift: Math.random() * Math.PI * 2,
      };
    }
    function color() {
      var t = root.getAttribute('data-theme') ||
        (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      return t === 'dark' ? 'rgba(255,255,255,0.85)' : 'rgba(150,175,205,0.8)';
    }
    function frame() {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color();
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.speed;
        f.drift += 0.01;
        f.x += Math.sin(f.drift) * 0.4;
        if (f.y > h + 5) flakes[i] = f = flake(false);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!document.hidden) requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) requestAnimationFrame(frame); });
    window.addEventListener('resize', resize);
    resize();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
