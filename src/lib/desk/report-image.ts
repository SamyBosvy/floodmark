/** What a drill leaves behind: the same content for the image and for the printed page. */
export interface DrillReport {
  /** File name, without the ending. */
  file: string;
  title: string;
  lines: string[];
  pictures: Array<{ caption: string; exposure: number; reserve: number }>;
  figures: Array<{ label: string; value: string; strong?: boolean }>;
  table?: { head: string[]; rows: string[][] };
  listTitle?: string;
  list?: string[];
  foot: string;
}

const WIDTH = 1200;
const PAD = 48;
const INNER = WIDTH - 2 * PAD;
const GAP = 32;
/** Twice the size it is drawn at, so it stays sharp in a slide. */
const SCALE = 2;
const PAINT = ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity"] as const;

/** The picture without its words, with every colour written out: an image file cannot read the page's styles. */
function plainSvg(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const [from, to] = [svg.querySelectorAll("*"), copy.querySelectorAll("*")];
  from.forEach((el, i) => {
    const style = getComputedStyle(el);
    const out = to[i];
    for (const k of PAINT) {
      const v = style.getPropertyValue(k);
      // A pattern is referred to by name, which the copy keeps.
      if (v && !(k === "fill" && el.getAttribute("fill")?.startsWith("url("))) out?.setAttribute(k, v);
    }
  });
  copy.querySelectorAll("text, animateTransform").forEach((el) => el.remove());
  copy.removeAttribute("class");
  const [, , w, h] = (svg.getAttribute("viewBox") ?? "0 0 600 328").split(" ");
  copy.setAttribute("width", String(w));
  copy.setAttribute("height", String(h));
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return new XMLSerializer().serializeToString(copy);
}

const load = (src: string) =>
  new Promise<HTMLImageElement>((done, stop) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => stop(new Error("The picture could not be drawn."));
    img.src = src;
  });

/** Draws the report as one PNG. `paper` is the printed page, which holds the same pictures in their final state. */
export async function reportImage(report: DrillReport, paper: HTMLElement): Promise<Blob> {
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  const svgs = Array.from(paper.querySelectorAll<SVGSVGElement>("svg[data-picture]"));
  // Colours are read in the light theme, whatever the screen shows. Nothing is painted in between.
  root.classList.remove("dark");
  const body = getComputedStyle(document.body);
  const ink = body.color;
  const muted = getComputedStyle(paper.querySelector("[data-muted]") ?? document.body).color;
  const alarm = getComputedStyle(paper.querySelector("[data-act]") ?? document.body).color;
  const sans = body.fontFamily;
  const mono = getComputedStyle(root).getPropertyValue("--font-mono") || "monospace";
  const sources = svgs.map(plainSvg);
  const words = svgs.map((svg) =>
    Array.from(svg.querySelectorAll("text")).map((el) => {
      const s = getComputedStyle(el);
      const at = (k: string) => Number(el.getAttribute(k) ?? 0);
      return { text: el.textContent ?? "", x: at("x"), y: at("y"), anchor: el.getAttribute("text-anchor") ?? "start", size: parseFloat(s.fontSize) || 16, weight: s.fontWeight, family: s.fontFamily, fill: s.fill, halo: el.hasAttribute("stroke-width") ? s.stroke : null };
    }),
  );
  if (dark) root.classList.add("dark");
  await document.fonts?.ready;
  const images = await Promise.all(sources.map((x) => load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(x)}`)));

  const canvas = document.createElement("canvas");
  const c = canvas.getContext("2d");
  if (!c) throw new Error("No canvas.");
  const font = (size: number, weight = 400, family = sans) => {
    c.font = `${weight} ${size}px ${family}`;
  };
  const wrap = (text: string, width: number): string[] => {
    const out: string[] = [];
    let line = "";
    for (const w of text.split(" ")) {
      const next = line ? `${line} ${w}` : w;
      if (line && c.measureText(next).width > width) {
        out.push(line);
        line = w;
      } else line = next;
    }
    return line ? [...out, line] : out;
  };
  let y = 0;
  /** With `real` off it only measures, so the height is known before anything is drawn. */
  const draw = (real: boolean) => {
    y = PAD;
    const write = (text: string, size: number, o: { weight?: number; family?: string; color?: string; x?: number; width?: number; lead?: number } = {}) => {
      font(size, o.weight, o.family);
      for (const line of wrap(text, o.width ?? INNER)) {
        y += size * (o.lead ?? 1.4);
        if (real) {
          c.fillStyle = o.color ?? ink;
          c.fillText(line, o.x ?? PAD, y);
        }
      }
    };
    write(report.title, 34, { weight: 600, lead: 1.1 });
    y += 6;
    for (const line of report.lines) write(line, 19, { color: muted });
    y += 28;

    const n = Math.max(1, images.length);
    const w = n === 1 ? 820 : (INNER - GAP * (n - 1)) / n;
    const h = (w * 328) / 600;
    const caption = n > 1 ? 34 : 0;
    images.forEach((img, i) => {
      if (!real) return;
      const x = PAD + i * (w + GAP);
      if (caption) {
        font(19, 600);
        c.fillStyle = ink;
        c.fillText(wrap(report.pictures[i]?.caption ?? "", w)[0] ?? "", x, y + 18);
      }
      const top = y + caption;
      const k = w / 600;
      c.drawImage(img, x, top, w, h);
      for (const t of words[i] ?? []) {
        font(t.size * k, Number(t.weight) || 400, t.family);
        c.textAlign = t.anchor === "end" ? "right" : t.anchor === "middle" ? "center" : "left";
        if (t.halo) {
          c.strokeStyle = t.halo;
          c.lineWidth = 6 * k;
          c.lineJoin = "round";
          c.strokeText(t.text, x + t.x * k, top + t.y * k);
        }
        c.fillStyle = t.fill;
        c.fillText(t.text, x + t.x * k, top + t.y * k);
      }
      c.textAlign = "left";
    });
    // One picture leaves room for the figures beside it; two do not.
    const beside = n === 1;
    const top = y;
    if (!beside) y += caption + h + 28;
    const cols = beside ? 1 : report.figures.length;
    const width = beside ? INNER - w - GAP : INNER / cols;
    const start = y;
    let low = y;
    report.figures.forEach((g, i) => {
      const x = beside ? PAD + w + GAP : PAD + i * width;
      if (!beside) y = start;
      write(g.label, 17, { color: muted, x, width: width - 12 });
      write(g.value, g.strong ? 34 : 24, { weight: 500, family: mono, x, width, color: g.strong ? alarm : ink, lead: 1.25 });
      y += 16;
      low = Math.max(low, y);
    });
    y = beside ? Math.max(low, top + h) : low;
    y += 20;

    if (report.table) {
      const { head, rows } = report.table;
      const first = 360;
      const rest = (INNER - first) / Math.max(1, head.length - 1);
      const row = (cells: string[], strong: boolean) => {
        const base = y + 24;
        if (real) {
          cells.forEach((cell, i) => {
            font(18, strong ? 600 : 400, i > 0 && !strong ? mono : sans);
            c.fillStyle = strong ? muted : ink;
            c.textAlign = i > 0 ? "right" : "left";
            c.fillText(i > 0 ? cell : (wrap(cell, first - 12)[0] ?? ""), i > 0 ? PAD + first + i * rest : PAD, base);
          });
          c.textAlign = "left";
          c.fillStyle = muted;
          c.globalAlpha = 0.35;
          c.fillRect(PAD, y + 36, INNER, 1);
          c.globalAlpha = 1;
        }
        y += 37;
      };
      row(head, true);
      for (const x of rows) row(x, false);
      y += 24;
    }
    if (report.list?.length) {
      if (report.listTitle) write(report.listTitle, 19, { weight: 600 });
      report.list.forEach((x, i) => write(`${i + 1}. ${x}`, 18, { lead: 1.5 }));
      y += 20;
    }
    write(report.foot, 15, { color: muted });
    y += PAD;
  };
  draw(false);
  canvas.width = WIDTH * SCALE;
  canvas.height = Math.ceil(y) * SCALE;
  c.scale(SCALE, SCALE);
  c.fillStyle = "white";
  c.fillRect(0, 0, WIDTH, Math.ceil(y));
  draw(true);
  return new Promise((done, stop) => canvas.toBlob((b) => (b ? done(b) : stop(new Error("No image."))), "image/png"));
}
