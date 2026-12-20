/**
 * Icônes SVG cohérentes pour les applications VoiceKit Studio.
 * Partagées entre le catalogue Applications et la fenêtre « Voir le code ».
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvgRoot(className = 'vk-app-icon-svg') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(className);
  return svg;
}

function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

export function createAppSvgIcon(iconName, className = 'vk-app-icon-svg') {
  const svg = makeSvgRoot(className);
  if (iconName === 'tts') {
    svg.appendChild(svgEl('path', { d: 'M8 16h5l7-6v20l-7-6H8a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z' }));
    svg.appendChild(svgEl('path', { d: 'M25 14.5a7 7 0 0 1 0 11' }));
    svg.appendChild(svgEl('path', { d: 'M29.5 11a12 12 0 0 1 0 18' }));
    return svg;
  }
  if (iconName === 'stt') {
    svg.appendChild(svgEl('rect', { x: 7, y: 8, width: 8, height: 14, rx: 4 }));
    svg.appendChild(svgEl('path', { d: 'M4.5 18a6.5 6.5 0 0 0 13 0M11 24.5v5.5M7.5 30h7' }));
    svg.appendChild(svgEl('path', { d: 'M22 13h12M22 19h10M22 25h7' }));
    return svg;
  }
  if (iconName === 'commands') {
    svg.appendChild(svgEl('rect', { x: 6, y: 8, width: 28, height: 24, rx: 5 }));
    svg.appendChild(svgEl('circle', { cx: 15, cy: 20, r: 4 }));
    svg.appendChild(svgEl('path', { d: 'M23 16h6M23 20h6M23 24h4' }));
    return svg;
  }
  if (iconName === 'quiz') {
    svg.appendChild(svgEl('rect', { x: 6, y: 6, width: 28, height: 28, rx: 7 }));
    svg.appendChild(svgEl('path', { d: 'M16.5 15.5a3.5 3.5 0 1 1 5.4 2.9c-.9.6-1.9 1.3-1.9 2.6v.5' }));
    svg.appendChild(svgEl('circle', { cx: 20, cy: 26, r: 1.2, fill: 'currentColor' }));
    return svg;
  }
  // Default: assistant (mic + waves)
  svg.appendChild(svgEl('rect', { x: 15, y: 7, width: 10, height: 16, rx: 5 }));
  svg.appendChild(svgEl('path', { d: 'M10 19a10 10 0 0 0 20 0M20 29v5M15 34h10' }));
  svg.appendChild(svgEl('path', { d: 'M6 14v6M34 14v6' }));
  return svg;
}
