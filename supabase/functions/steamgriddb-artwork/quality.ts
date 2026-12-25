// Pixel checks for square cover candidates. Provider metadata carries no usable quality signal
// (scores are almost always 0), so obvious defects are found in the image itself.
export type Quality = "clean" | "plain" | "rejected";
export interface Verdict { quality: Quality; reason?: "seam" | "banner" }

const median3 = (px: ArrayLike<number>, offsets: number[]) => {
  const out = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const hist = new Uint32Array(256);
    for (const o of offsets) hist[px[o + ch]]++;
    let seen = 0; const half = offsets.length / 2;
    for (let v = 0; v < 256; v++) { seen += hist[v]; if (seen >= half) { out[ch] = v; break; } }
  }
  return out;
};
const near = (px: ArrayLike<number>, o: number, c: number[], tol: number) =>
  Math.abs(px[o] - c[0]) + Math.abs(px[o + 1] - c[1]) + Math.abs(px[o + 2] - c[2]) < tol;

/**
 * Rejects straight full-width seams near an edge (letterbox bars, packaging spines, platform frames)
 * and flat colour banners; a flat edge band without a seam is only "plain" (ranked below clean art).
 * `px` is RGBA, row-major.
 */
export function inspectSquare(px: ArrayLike<number>, width: number, height: number): Verdict {
  if (width < 64 || height < 64 || px.length < width * height * 4) return { quality: "plain" };
  let plain = false;
  for (const axis of [0, 1]) {
    const n = axis === 0 ? height : width, m = axis === 0 ? width : height;
    const at = (line: number, i: number) => (axis === 0 ? line * width + i : i * width + line) * 4;
    const contrast = (line: number) => {
      if (line < 2 || line + 2 >= n) return 0;
      let hits = 0;
      for (let i = 0; i < m; i++) {
        const a = at(line - 2, i), b = at(line + 2, i);
        if (Math.abs(px[a] - px[b]) + Math.abs(px[a + 1] - px[b + 1]) + Math.abs(px[a + 2] - px[b + 2]) > 90) hits++;
      }
      return hits / m;
    };
    const flatStrip = (from: number, to: number) => {
      const offsets: number[] = [];
      for (let line = Math.max(0, from); line < Math.min(n, to); line++) for (let i = 0; i < m; i++) offsets.push(at(line, i));
      if (!offsets.length) return 0;
      const c = median3(px, offsets);
      let ok = 0; for (const o of offsets) if (near(px, o, c, 45)) ok++;
      return ok / offsets.length;
    };
    // 1. A hard straight seam in the outer 30% with a flat strip on one side.
    for (let line = 2; line + 2 < n; line++) {
      const pos = line / n;
      if (pos >= 0.3 && pos <= 0.7) continue;
      if (contrast(line) >= 0.7 && Math.max(flatStrip(line - 8, line - 1), flatStrip(line + 2, line + 9)) >= 0.6) return { quality: "rejected", reason: "seam" };
    }
    // 2. A flat band (same colour at both ends of each line) that touches an edge.
    const edge = Math.max(4, Math.floor(m * 0.12));
    const colours: (number[] | null)[] = [];
    for (let line = 0; line < n; line++) {
      const left: number[] = [], right: number[] = [];
      for (let i = 0; i < edge; i++) { left.push(at(line, i)); right.push(at(line, m - 1 - i)); }
      const l = median3(px, left), r = median3(px, right);
      const flat = (offsets: number[], c: number[]) => offsets.filter((o) => near(px, o, c, 20)).length / offsets.length > 0.9;
      colours.push(flat(left, l) && flat(right, r) && Math.abs(l[0] - r[0]) + Math.abs(l[1] - r[1]) + Math.abs(l[2] - r[2]) < 20 ? l : null);
    }
    let start = -1;
    for (let line = 0; line <= n; line++) {
      const c = line < n ? colours[line] : null, first = start >= 0 ? colours[start]! : null;
      if (c && (!first || Math.abs(c[0] - first[0]) + Math.abs(c[1] - first[1]) + Math.abs(c[2] - first[2]) < 20)) { if (start < 0) start = line; continue; }
      if (start >= 0) {
        const length = line - start, touchesStart = start <= n * 0.01, touchesEnd = line >= n * 0.99;
        if (length / n >= 0.1 && (touchesStart || touchesEnd)) {
          const boundary = touchesEnd ? start : line;
          let seam = 0;
          for (let d = -4; d <= 4; d++) seam = Math.max(seam, contrast(boundary + d));
          if (seam >= 0.4) return { quality: "rejected", reason: "banner" };
          plain = true;
        }
        start = c ? line : -1;
      }
    }
  }
  return { quality: plain ? "plain" : "clean" };
}
