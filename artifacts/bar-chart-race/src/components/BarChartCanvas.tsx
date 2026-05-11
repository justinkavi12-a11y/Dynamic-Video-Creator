import { useEffect, useRef, useCallback } from "react";
import { lerp, easeInOut, easeOutCubic, formatValue, FONT_OPTIONS, CANVAS_THEMES, type CanvasTheme } from "@/lib/chartUtils";
import { getCachedFlag, preloadFlags } from "@/lib/flagCache";

export interface RankingEntry {
  name: string;
  value: number;
  countryCode: string;
  color: string;
}

export interface YearSnapshot {
  year: number;
  month: number | null;
  entries: RankingEntry[];
}

export interface CanvasSettings {
  format: "16:9" | "9:16";
  template: string;
  backgroundStyle: string;   // key into CANVAS_THEMES
  fontStyle: string;         // key into FONT_OPTIONS (id field)
  decorationEmoji?: string;
  decorationLabel?: string;
  overlayImageSrc?: string;
  overlayX: number;
  overlayY: number;
  overlayScale: number;
  colorTheme: string;
}

interface Props {
  snapshots: YearSnapshot[];
  unit: string;
  topic: string;
  dataSource: string;
  settings: CanvasSettings;
  currentFrame: number;
  totalFrames: number;
  onFlagsReady?: () => void;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function resolveTheme(backgroundStyle: string): CanvasTheme {
  return CANVAS_THEMES[backgroundStyle] ?? CANVAS_THEMES["white"];
}

function resolveFontFamily(fontStyleId: string): { family: string; weight: string } {
  const opt = FONT_OPTIONS.find(f => f.id === fontStyleId) ?? FONT_OPTIONS[0];
  return { family: opt.family, weight: opt.weight };
}

export function drawFrame(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  snapshots: YearSnapshot[],
  unit: string,
  topic: string,
  dataSource: string,
  settings: CanvasSettings,
  frame: number,
  totalFrames: number,
  overlayImage?: HTMLImageElement | null
) {
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const W = canvas.width;
  const H = canvas.height;
  const isVertical = settings.format === "9:16";

  const theme = resolveTheme(settings.backgroundStyle);
  const { bg1, bg2, fg: fgColor, muted: mutedColor, grid: gridColor, isDark, flagBg, flagBorder } = theme;
  const font = resolveFontFamily(settings.fontStyle);

  // ── Background ────────────────────────────────────────────────────────────
  if (bg2) {
    const grad = ctx.createLinearGradient(0, 0, W * 0.3, H);
    grad.addColorStop(0, bg1);
    grad.addColorStop(1, bg2);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = bg1;
  }
  ctx.fillRect(0, 0, W, H);

  if (snapshots.length === 0) return;

  // ── Interpolate between snapshots ─────────────────────────────────────────
  const snapshotProgress = (frame / Math.max(totalFrames - 1, 1)) * (snapshots.length - 1);
  const snapshotIdx = Math.min(Math.floor(snapshotProgress), snapshots.length - 2);
  const tRaw = Math.max(0, Math.min(1, snapshotProgress - snapshotIdx));

  // Bars always animate in a fixed ~20 frames (~0.67s at 30fps), regardless of video length.
  // framesPerSnapshot tells us how many total frames each year-to-year transition spans.
  // speedMultiplier compresses tRaw so bars finish their move in exactly 20 frames,
  // then lock in place for the remainder of the snapshot window.
  const framesPerSnapshot = totalFrames / Math.max(snapshots.length - 1, 1);
  const RANK_ANIM_FRAMES = 20; // fixed: always 20 frames to complete rank move
  const speedMultiplier = Math.max(1.8, framesPerSnapshot / RANK_ANIM_FRAMES);
  const tRankFast = Math.min(1, tRaw * speedMultiplier);
  const tRank = easeOutCubic(tRankFast);
  const tValue = easeInOut(tRaw);

  const snap1 = snapshots[snapshotIdx];
  const snap2 = snapshots[Math.min(snapshotIdx + 1, snapshots.length - 1)];

  const currentYear = lerp(snap1.year, snap2.year, tRaw);

  const NUM_BARS = 12;
  const RANK_BUFFER = NUM_BARS + 4;

  const rankMap1 = new Map<string, number>();
  const rankMap2 = new Map<string, number>();
  snap1.entries.forEach((e, i) => { if (i < RANK_BUFFER) rankMap1.set(e.name, i); });
  snap2.entries.forEach((e, i) => { if (i < RANK_BUFFER) rankMap2.set(e.name, i); });

  const visibleNames = new Set<string>([...rankMap1.keys(), ...rankMap2.keys()]);

  const renderEntities = [...visibleNames].map(name => {
    const e1 = snap1.entries.find(e => e.name === name);
    const e2 = snap2.entries.find(e => e.name === name);
    const entry = e1 ?? e2!;
    const r1 = rankMap1.has(name) ? rankMap1.get(name)! : RANK_BUFFER;
    const r2 = rankMap2.has(name) ? rankMap2.get(name)! : RANK_BUFFER;
    return {
      name,
      value: lerp(e1?.value ?? 0, e2?.value ?? 0, tValue),
      countryCode: entry.countryCode,
      color: entry.color,
      rankPos: lerp(r1, r2, tRank),
    };
  });

  renderEntities.sort((a, b) => a.rankPos - b.rankPos);

  const maxVal = Math.max(...renderEntities.map(e => e.value), 1);
  const topBars = renderEntities.filter(e => e.rankPos < NUM_BARS);
  const numBars = NUM_BARS;

  // ── Layout constants ──────────────────────────────────────────────────────
  const titleFontSz = isVertical ? 24 : 22;
  const titleH = titleFontSz * 3.0;
  const yearFontSz = isVertical ? 80 : 72;
  const footerH = yearFontSz + 20;
  const padOuter = isVertical ? 28 : 40;

  const labelFont = `600 ${isVertical ? 15 : 14}px ${font.family}`;
  ctx.font = labelFont;
  let maxNameW = 50;
  topBars.forEach(e => {
    const w = ctx.measureText(e.name).width;
    if (w > maxNameW) maxNameW = w;
  });
  const nameColW = Math.min(maxNameW + 8, isVertical ? 150 : 200);

  const barGap = 5;
  const barH = Math.max(
    isVertical ? 30 : 28,
    Math.floor((H - titleH - footerH - padOuter * 2 - barGap * (numBars - 1)) / numBars)
  );
  const flagBoxH = Math.round(barH * 0.72);
  const flagBoxW = Math.round(flagBoxH * (40 / 30));
  const flagGap = 7;
  const valueAreaW = isVertical ? 92 : 100;

  const barAreaX = padOuter + nameColW + 10;
  const barAreaW = W - barAreaX - flagGap - flagBoxW - valueAreaW - padOuter;
  const barAreaY = titleH;
  const totalBarH = numBars * barH + (numBars - 1) * barGap;
  const barsStartY = barAreaY + Math.max(0, (H - titleH - footerH - totalBarH) / 2);

  // ── Grid lines ────────────────────────────────────────────────────────────
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let i = 1; i <= 4; i++) {
    const x = Math.round(barAreaX + (barAreaW * i) / 4);
    ctx.beginPath();
    ctx.moveTo(x, barAreaY + 4);
    ctx.lineTo(x, H - footerH);
    ctx.stroke();
  }

  // ── Draw bars ─────────────────────────────────────────────────────────────
  const fontSz = Math.max(isVertical ? 13 : 12, Math.min(isVertical ? 16 : 15, barH * 0.44));
  const barRadius = Math.round(barH * 0.16);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, barAreaY, W, H - barAreaY - footerH);
  ctx.clip();

  topBars.forEach((entry) => {
    const barW = Math.max(barRadius * 2 + 4, (entry.value / maxVal) * barAreaW);
    const y = barsStartY + entry.rankPos * (barH + barGap);
    const midY = y + barH / 2;

    // Country name
    ctx.font = `600 ${fontSz}px ${font.family}`;
    ctx.fillStyle = fgColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillText(entry.name, barAreaX - 10, midY);

    // Bar
    ctx.fillStyle = entry.color;
    roundedRect(ctx, barAreaX, y, barW, barH, barRadius);
    ctx.fill();

    // ── Flag box ──────────────────────────────────────────────────────────
    const flagBoxX = barAreaX + barW + flagGap;
    const flagBoxY = y + (barH - flagBoxH) / 2;
    const flagBoxRadius = Math.round(flagBoxH * 0.12);

    ctx.fillStyle = flagBg;
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.fill();

    ctx.strokeStyle = flagBorder;
    ctx.lineWidth = 1;
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.stroke();

    const flagImg = getCachedFlag(entry.countryCode);
    if (flagImg) {
      ctx.save();
      roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
      ctx.clip();
      ctx.drawImage(flagImg, flagBoxX, flagBoxY, flagBoxW, flagBoxH);
      ctx.restore();
    } else {
      ctx.font = `700 ${Math.round(flagBoxH * 0.42)}px ${font.family}`;
      ctx.fillStyle = mutedColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        (entry.countryCode ?? "??").toUpperCase().slice(0, 2),
        flagBoxX + flagBoxW / 2,
        flagBoxY + flagBoxH / 2
      );
    }

    // Value
    ctx.font = `${font.weight} ${fontSz}px ${font.family}`;
    ctx.fillStyle = fgColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(formatValue(entry.value, unit), flagBoxX + flagBoxW + 7, midY);
  });

  ctx.restore();

  // ── Title ─────────────────────────────────────────────────────────────────
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const tFontSz = isVertical ? 20 : 19;
  ctx.font = `${font.weight} ${tFontSz}px ${font.family}`;
  ctx.fillStyle = fgColor;
  const titleLines = wrapText(ctx, topic, W - padOuter * 2 - 120);
  titleLines.slice(0, 2).forEach((line, li) => {
    ctx.fillText(line, padOuter, 14 + li * (tFontSz + 5));
  });

  // Unit label
  ctx.font = `400 ${isVertical ? 13 : 12}px ${font.family}`;
  ctx.fillStyle = mutedColor;
  ctx.fillText(unit, padOuter, 14 + Math.min(titleLines.length, 2) * (tFontSz + 5) + 3);

  // ── Year display ──────────────────────────────────────────────────────────
  const yearStr = Math.round(currentYear).toString();
  const yearX = W - padOuter;
  const yearY = H - 12;

  ctx.font = `900 ${yearFontSz}px ${font.family}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)";
  ctx.fillText(yearStr, yearX + 4, yearY + 4);
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.68)" : "rgba(0,0,0,0.60)";
  ctx.fillText(yearStr, yearX, yearY);
  ctx.textAlign = "left";

  // ── Decoration emoji ──────────────────────────────────────────────────────
  if (settings.decorationEmoji && !isVertical) {
    const decoSz = Math.min(H * 0.20, 110);
    ctx.font = `${decoSz}px 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.globalAlpha = 0.7;
    ctx.fillText(settings.decorationEmoji, W - padOuter - decoSz * 0.3, H - footerH - 8);
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }

  // ── Overlay image ─────────────────────────────────────────────────────────
  if (overlayImage) {
    const imgW = W * 0.12 * settings.overlayScale;
    const imgH = imgW * (overlayImage.height / overlayImage.width);
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(overlayImage, settings.overlayX * W, settings.overlayY * H, imgW, imgH);
    ctx.restore();
  }

  // ── Data source label removed per user request ─────────────────────────
  void dataSource;
}

export function BarChartCanvas({
  snapshots,
  unit,
  topic,
  dataSource,
  settings,
  currentFrame,
  totalFrames,
  onFlagsReady,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayImageRef = useRef<HTMLImageElement | null>(null);
  const flagsLoadedRef = useRef(false);

  useEffect(() => {
    if (snapshots.length === 0) return;
    const codes = new Set<string>();
    snapshots.forEach(snap => snap.entries.forEach(e => codes.add(e.countryCode)));
    flagsLoadedRef.current = false;
    preloadFlags([...codes]).then(() => {
      flagsLoadedRef.current = true;
      onFlagsReady?.();
      const canvas = canvasRef.current;
      if (canvas) {
        drawFrame(canvas, snapshots, unit, topic, dataSource, settings, currentFrame, totalFrames, overlayImageRef.current);
      }
    });
  }, [snapshots]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (settings.overlayImageSrc) {
      const img = new Image();
      img.src = settings.overlayImageSrc;
      img.onload = () => { overlayImageRef.current = img; };
    } else {
      overlayImageRef.current = null;
    }
  }, [settings.overlayImageSrc]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawFrame(canvas, snapshots, unit, topic, dataSource, settings, currentFrame, totalFrames, overlayImageRef.current);
  }, [snapshots, unit, topic, dataSource, settings, currentFrame, totalFrames]);

  useEffect(() => { draw(); }, [draw]);

  const isVertical = settings.format === "9:16";
  const displayW = isVertical ? 300 : 640;
  const displayH = isVertical ? 533 : 360;

  return (
    <canvas
      ref={canvasRef}
      width={isVertical ? 720 : 1280}
      height={isVertical ? 1280 : 720}
      style={{ width: displayW, height: displayH }}
      className="rounded-xl shadow-lg border border-border"
      data-testid="canvas-preview"
    />
  );
}
