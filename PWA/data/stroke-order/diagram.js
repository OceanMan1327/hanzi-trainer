'use strict';

(() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const svg = document.getElementById('diagram');
  const outlines = document.getElementById('outlines');
  const traces = document.getElementById('traces');
  const clips = document.getElementById('clips');
  const transform = HanziWriter.getScalingTransform(256, 256, 22).transform;
  outlines.setAttribute('transform', transform);
  traces.setAttribute('transform', transform);
  let strokes = [];
  let palette;

  function element(tag, attributes) {
    const node = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }

  function extendedMedian(points) {
    // Let the round brush enter just behind the median's first point.
    const [x, y] = points[0];
    const next = points.find(([otherX, otherY]) => otherX !== x || otherY !== y);
    const tail = next
      ? (() => {
          const dx = x - next[0], dy = y - next[1];
          const length = Math.hypot(dx, dy);
          return [x + 80 * dx / length, y + 80 * dy / length];
        })()
      : [x, y];
    return 'M' + [tail, ...points].map(point => point.join(',')).join(' L');
  }

  function load(data) {
    clips.textContent = '';
    outlines.textContent = '';
    traces.textContent = '';
    const radicals = new Set(data.radStrokes || []);
    strokes = data.strokes.map((contour, index) => {
      const id = 'stroke-clip-' + index;
      const clip = element('clipPath', { id });
      clip.append(element('path', { d: contour }));
      clips.append(clip);
      const base = element('path', { d: contour, 'data-radical': radicals.has(index) });
      const trace = element('path', {
        d: extendedMedian(data.medians[index]),
        'clip-path': 'url(#' + id + ')',
        fill: 'none',
        'stroke-width': 200,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        pathLength: 1,
        'stroke-dasharray': '1 1',
        visibility: 'hidden'
      });
      outlines.append(base);
      traces.append(trace);
      return { base, trace };
    });
  }

  function setColors(colors) {
    palette = colors;
    svg.querySelector('#paper').setAttribute('fill', colors.paper);
    svg.querySelector('#guides').setAttribute('stroke', colors.grid);
    svg.querySelector('#border').setAttribute('stroke', colors.border);
  }

  function draw(completed, fraction, manual) {
    strokes.forEach(({ base, trace }, index) => {
      const highlighted = manual && index === completed - 1;
      base.setAttribute('fill', highlighted ? palette.current
        : index < completed ? palette.complete : palette.outline);
      const moving = index === completed && fraction > 0;
      trace.setAttribute('visibility', moving ? 'visible' : 'hidden');
      if (moving) {
        trace.setAttribute('stroke', palette.current);
        trace.setAttribute('stroke-dashoffset', 1 - fraction);
      }
    });
  }

  window.strokeDrawing = { load, setColors, draw };
})();
