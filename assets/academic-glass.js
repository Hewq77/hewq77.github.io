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
  const pen = canvas.getContext('2d');

  function ridge(width, height, right) {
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
    for (let i = 0; i <= 27; i++) {
      const t = i / 27;
      pen.beginPath();
      for (let x = 0; x <= width; x += 2) {
        const u = x / width;
        const a = right ? .42 : .24;
        const y = .56 * t + .13 * Math.sin(u * 8 - t * 3)
          - .47 * peak((u - a - .18 * t) * 6)
          - .24 * peak((u - a - .31 + .15 * t) * 10)
          + .025 * Math.sin(24 * u + t * 4);
        pen.lineTo(x, height * y);
      }
      pen.lineWidth = i === 12 ? 1.35 : .8;
      pen.strokeStyle = i === 12 ? accent : gradient;
      pen.globalAlpha = i === 12 ? .55 : .24 + .25 * Math.sin(t * Math.PI);
      pen.stroke();
    }
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const mobile = w <= 700;
    const width = mobile ? (w - Math.min(208, Math.max(176, w * .49))) / 2 : Math.min(540, (w - 800) / 2);
    const height = Math.min(width * .76, h * .22);
    if (width < 95 && !mobile) return;
    pen.setTransform(ratio, 0, 0, ratio, 0, h * (mobile ? .66 : .69) * ratio);
    ridge(width, height, false);
    pen.setTransform(-ratio, 0, 0, ratio, w * ratio, h * (mobile ? .32 : .23) * ratio);
    ridge(width, height, true);
  }

  new ResizeObserver(draw).observe(canvas);
})();
