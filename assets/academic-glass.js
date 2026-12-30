// Adapted from Rongsheng Wang, https://github.com/w-r-s/w-r-s.github.io
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const key = document.querySelector('.paper-key');
  if (key && !reduced.matches && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      observer.disconnect();
      key.classList.add('show-symbols');
      setTimeout(() => key.classList.remove('show-symbols'), 950);
    }, { threshold: .75 });
    observer.observe(key);
  }
  // Existing filters keep their logic; animate the resulting visible rows only.
  document.getElementById('tagFilter')?.addEventListener('click', event => {
    if (!event.target.closest('button') || reduced.matches) return;
    requestAnimationFrame(() => {
      document.querySelectorAll('.pub-list-item').forEach(row => {
        if (getComputedStyle(row).display !== 'none') row.animate([
          {opacity:.45,transform:'translateY(6px)'}, {opacity:1,transform:'translateY(0)'}
        ], {duration:260,easing:'cubic-bezier(.2,.8,.2,1)'});
      });
    });
  });
})();

// Layered spectral traces form two ridgelines in the page margins.
(() => {
  const canvas = document.getElementById('spectral-landscape');
  if (!canvas) return;
  const pen = canvas.getContext('2d');
  if (!pen) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame, lastDraw = 0, visible = false;
  const toggle = document.getElementById('spectrum-toggle');
  let optedIn = false;
  try { optedIn = localStorage.getItem('spectrumMotion') === 'on'; } catch {}
  toggle?.addEventListener('click', () => {
    optedIn = !optedIn;
    try { localStorage.setItem('spectrumMotion', optedIn ? 'on' : 'off'); } catch {}
    refresh();
  });

  function ridge(width, height, right, phase, mobile) {
    const gradient = pen.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0, '#4082b6aa');
    gradient.addColorStop(.38, right ? '#438baaab' : '#348f95ab');
    gradient.addColorStop(.76, '#438eae66');
    gradient.addColorStop(1, '#438eae00');
    const accent = pen.createLinearGradient(0, 0, width, 0);
    accent.addColorStop(0, '#c38b55');
    accent.addColorStop(.55, '#c38b55');
    accent.addColorStop(1, '#c38b5500');
    const peak = x => Math.exp(-x * x);
    const bands = mobile || width < 110 ? 14 : 28;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const highlight = i === Math.round(bands * .43);
      const swell = Math.sin(phase + t * 2.2);
      const a = (right ? .42 : .24) + .043 * swell;
      const b = a + .31 + .032 * Math.cos(phase - t);
      pen.beginPath();
      for (let x = 0; x <= width; x += width < 160 ? 1 : 2) {
        const u = x / width;
        const y = .56 * t + .13 * Math.sin(u * 8 - t * 3 + .44 * swell)
          - (.47 + .046 * swell) * peak((u - a - .18 * t) * 6)
          - (.24 - .053 * swell) * peak((u - b + .15 * t) * 10)
          + .025 * Math.sin(24 * u + t * 4 - phase);
        pen.lineTo(x, height * y);
      }
      pen.lineWidth = highlight ? 1.4 : .85;
      pen.strokeStyle = highlight ? accent : gradient;
      pen.globalAlpha = highlight ? .64 : .28 + .27 * Math.sin(t * Math.PI);
      pen.stroke();
    }
  }

  function refresh() {
    cancelAnimationFrame(frame);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    if (!w || !h) return;
    const mobile = matchMedia('(max-width: 700px)').matches;
    const content = document.querySelector(mobile ? '.portrait-frame img' : 'main.page-shell');
    const width = Math.min(540, content.getBoundingClientRect().left);
    const height = Math.min(width * .76, h * .22);
    lastDraw = 0;
    if (toggle) {
      toggle.hidden = !reduced.matches;
      toggle.title = optedIn ? 'Pause spectral animation' : 'Play spectral animation';
      toggle.setAttribute('aria-label', toggle.title);
      toggle.firstElementChild.className = optedIn ? 'fas fa-pause' : 'fas fa-play';
    }
    const animate = visible && !document.hidden && (!reduced.matches || optedIn);
    function draw(now) {
      if (animate) frame = requestAnimationFrame(draw);
      if (now && now - lastDraw < 1000 / 30 - 1) return;
      lastDraw = now;
      // Only repaint the two margins. Offset the peaks so the traces move independently.
      for (const right of [false, true]) {
        const y = right ? (mobile ? .32 : .23) : (mobile ? .66 : .69);
        pen.setTransform(right ? -ratio : ratio, 0, 0, ratio, right ? w * ratio : 0, h * y * ratio);
        pen.clearRect(0, -height, width + 2, 2 * height);
        ridge(width, height, right, right ? 2.4 - now * .00038 : now * .00046, mobile);
      }
    }
    draw(animate ? performance.now() : 0);
  }

  new ResizeObserver(refresh).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    refresh();
  }).observe(canvas);
  reduced.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', refresh);
})();
