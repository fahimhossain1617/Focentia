// Listening pill dots: 3 rows x 10 columns, a light travels left to right.
function createDots(el) {
  el.innerHTML = ""; const d = [];
  for (let i = 0; i < 30; i++) { const s = document.createElement("i"); el.appendChild(s); d.push(s); }
  let level = 0, raf;
  (function f(t = 0) {
    const head = (t / 100) % 13 - 1;
    d.forEach((s, i) => { const col = i % 10, row = Math.floor(i / 10);
      const k = Math.max(0, 1 - Math.abs(head - col - row * 0.6) / 4);
      s.style.opacity = Math.min(1, 0.45 + k * 0.55 + level * 0.35); });
    raf = requestAnimationFrame(f);
  })();
  return { setRms(r) { level = Math.min(1, r * 6); }, stop() { cancelAnimationFrame(raf); } };
}

export { createDots };

