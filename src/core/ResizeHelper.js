export function observeHiDpiContainer(element, onResize) {
  if (typeof ResizeObserver === 'undefined') {
    throw new Error('ResizeObserver is not supported in this environment.');
  }

  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target !== element) continue;
      const boxSize = entry.contentBoxSize?.[0];
      const cssW = Math.max(1, boxSize ? boxSize.inlineSize : entry.contentRect.width);
      const cssH = Math.max(1, boxSize ? boxSize.blockSize : entry.contentRect.height);

      let physW;
      let physH;
      const dpBox = entry.devicePixelContentBoxSize?.[0];
      if (dpBox && dpBox.inlineSize > 0 && dpBox.blockSize > 0) {
        physW = dpBox.inlineSize;
        physH = dpBox.blockSize;
        const scale = Math.max(physW / cssW, physH / cssH);
        if (scale > 2.5) {
          const factor = 2.5 / scale;
          physW = Math.max(1, Math.round(physW * factor));
          physH = Math.max(1, Math.round(physH * factor));
        }
      } else {
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        physW = Math.max(1, Math.round(cssW * dpr));
        physH = Math.max(1, Math.round(cssH * dpr));
      }

      onResize(cssW, cssH, physW, physH, physW / cssW);
    }
  });

  try {
    observer.observe(element, { box: 'device-pixel-content-box' });
  } catch {
    observer.observe(element);
  }

  return () => observer.disconnect();
}
