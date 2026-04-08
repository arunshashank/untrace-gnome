// generate-icons.js — Run once with: node generate-icons.js
// Generates PNG icons for the Gnome PWA using only pngjs (no native deps).

const { PNG } = require('pngjs');
const fs = require('fs');
const path = require('path');

const SIZES = [72, 152, 180, 192, 512];

// ── Colors ────────────────────────────────────────────────────────────────────
const BG       = [0x4A, 0x7C, 0x59, 255]; // #4A7C59 — deep sage
const LEAF     = [0xF5, 0xF0, 0xE8, 235]; // #F5F0E8 — warm linen
const STEM     = [0x3A, 0x63, 0x47, 255]; // #3A6347 — darker sage

// ── Drawing helpers ───────────────────────────────────────────────────────────

function setPixel(png, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (png.width * y + x) << 2;
  // Simple alpha blend over existing
  const srcA = a / 255;
  const dstA = png.data[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA === 0) return;
  png.data[idx]     = Math.round((r * srcA + png.data[idx]     * dstA * (1 - srcA)) / outA);
  png.data[idx + 1] = Math.round((g * srcA + png.data[idx + 1] * dstA * (1 - srcA)) / outA);
  png.data[idx + 2] = Math.round((b * srcA + png.data[idx + 2] * dstA * (1 - srcA)) / outA);
  png.data[idx + 3] = Math.round(outA * 255);
}

function fillRect(png, x0, y0, x1, y1, color) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      setPixel(png, x, y, ...color);
    }
  }
}

function fillCircle(png, cx, cy, r, color) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
      if (dist <= r) {
        const alpha = dist > r - 1 ? Math.round((r - dist) * 255) : color[3];
        setPixel(png, x, y, color[0], color[1], color[2], alpha);
      }
    }
  }
}

function fillRoundedRect(png, x0, y0, x1, y1, radius, color) {
  const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // Check corner distances
      let inside = true;
      if (x < x0 + r && y < y0 + r) {
        inside = Math.sqrt((x - (x0 + r)) ** 2 + (y - (y0 + r)) ** 2) <= r;
      } else if (x > x1 - r && y < y0 + r) {
        inside = Math.sqrt((x - (x1 - r)) ** 2 + (y - (y0 + r)) ** 2) <= r;
      } else if (x < x0 + r && y > y1 - r) {
        inside = Math.sqrt((x - (x0 + r)) ** 2 + (y - (y1 - r)) ** 2) <= r;
      } else if (x > x1 - r && y > y1 - r) {
        inside = Math.sqrt((x - (x1 - r)) ** 2 + (y - (y1 - r)) ** 2) <= r;
      }
      if (inside) setPixel(png, x, y, ...color);
    }
  }
}

function fillEllipse(png, cx, cy, rx, ry, color) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const v = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (v <= 1) {
        const edge = Math.sqrt(v);
        const alpha = edge > 0.92 ? Math.round(((1 - edge) / 0.08) * color[3]) : color[3];
        setPixel(png, x, y, color[0], color[1], color[2], alpha);
      }
    }
  }
}

// Filled leaf shape: points of a rounded-bottom oval, pointed at top
function fillLeafShape(png, cx, cy, w, h, color) {
  // Approximate the leaf as an ellipse with a pointed top
  for (let y = Math.floor(cy - h * 0.55); y <= Math.ceil(cy + h * 0.5); y++) {
    // Width at this row: narrower near top, full near bottom
    const t = (y - (cy - h * 0.55)) / (h * 1.05); // 0 at top, 1 at bottom
    // The leaf is widest at ~60% down
    const widthFactor = t < 0.6
      ? Math.sqrt(t / 0.6)
      : Math.sqrt(1 - (t - 0.6) / 0.4);
    const halfW = (w / 2) * widthFactor;
    for (let x = Math.floor(cx - halfW); x <= Math.ceil(cx + halfW); x++) {
      const distFromEdge = halfW - Math.abs(x - cx);
      const alpha = distFromEdge < 1 ? Math.round(distFromEdge * color[3]) : color[3];
      setPixel(png, x, y, color[0], color[1], color[2], alpha);
    }
  }
}

function drawLine(png, x0, y0, x1, y1, thickness, color) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.ceil(len * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const lx = x0 + dx * t;
    const ly = y0 + dy * t;
    fillCircle(png, lx, ly, thickness / 2, color);
  }
}

// ── Icon renderer ─────────────────────────────────────────────────────────────

function renderIcon(size) {
  const png = new PNG({ width: size, height: size, filterType: -1 });
  png.data = Buffer.alloc(size * size * 4, 0); // transparent

  const s = size / 512; // scale factor from 512px base

  // Background rounded rectangle
  const r = Math.round(112 * s);
  fillRoundedRect(png, 0, 0, size - 1, size - 1, r, BG);

  // Leaf shape: center at (256,260) in 512px coords, width ~180, height ~260
  const leafCX = Math.round(256 * s);
  const leafCY = Math.round(270 * s);
  const leafW  = Math.round(186 * s);
  const leafH  = Math.round(258 * s);
  fillLeafShape(png, leafCX, leafCY, leafW, leafH, LEAF);

  // Stem: center x, from bottom of leaf up to top
  const stemX = leafCX;
  const stemY0 = Math.round(395 * s);
  const stemY1 = Math.round(188 * s);
  const stemT = Math.max(2, Math.round(13 * s));
  drawLine(png, stemX, stemY0, stemX, stemY1, stemT, STEM);

  // Left branch
  drawLine(
    png,
    Math.round(256 * s), Math.round(295 * s),
    Math.round(196 * s), Math.round(280 * s),
    Math.max(2, Math.round(11 * s)), STEM
  );

  // Right branch
  drawLine(
    png,
    Math.round(256 * s), Math.round(248 * s),
    Math.round(316 * s), Math.round(232 * s),
    Math.max(2, Math.round(11 * s)), STEM
  );

  return png;
}

// ── Generate all sizes ────────────────────────────────────────────────────────

const iconsDir = path.join(__dirname, 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir);

SIZES.forEach(size => {
  const png = renderIcon(size);
  const buffer = PNG.sync.write(png);
  const outPath = path.join(iconsDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, buffer);
  console.log(`✓ icons/icon-${size}.png`);
});

// Also write the badge (72px, just rounded bg with a leaf dot)
console.log('\nAll icons generated.');
