import { useEffect, useRef, useCallback } from "react";
import { lerp, easeInOut, formatValue } from "@/lib/chartUtils";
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
  backgroundStyle: string;
  decorationEmoji?: string;
  decorationLabel?: string;
  overlayImageSrc?: string;
  overlayX: number;
  overlayY: number;
  overlayScale: number;
  colorTheme: string;
  fontStyle: string;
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

  const isDark = settings.backgroundStyle === "dark" || settings.backgroundStyle === "dark-neon";
  const bgColor = isDark ? "#18181b" : "#ffffff";
  const fgColor = isDark ? "#f4f4f5" : "#111111";
  const mutedColor = isDark ? "#71717a" : "#888888";
  const gridColor = isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.04)";

  // ── Background ────────────────────────────────────────────────────────────
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, W, H);

  if (snapshots.length === 0) return;

  // ── Interpolate between snapshots ─────────────────────────────────────────
  const snapshotProgress = (frame / Math.max(totalFrames - 1, 1)) * (snapshots.length - 1);
  const snapshotIdx = Math.min(Math.floor(snapshotProgress), snapshots.length - 2);
  const tRaw = Math.max(0, Math.min(1, snapshotProgress - snapshotIdx));
  // Apply easing so bars accelerate/decelerate smoothly instead of moving linearly
  const t = easeInOut(tRaw);

  const snap1 = snapshots[snapshotIdx];
  const snap2 = snapshots[Math.min(snapshotIdx + 1, snapshots.length - 1)];

  const currentYear = lerp(snap1.year, snap2.year, tRaw);

  // How many bars are visible on screen at once
  const NUM_BARS = 12;
  // Allow a buffer of extra bars that can slide in/out from below
  const RANK_BUFFER = NUM_BARS + 4;

  // Build rank maps for each snapshot (only within buffer zone)
  const rankMap1 = new Map<string, number>();
  const rankMap2 = new Map<string, number>();
  snap1.entries.forEach((e, i) => { if (i < RANK_BUFFER) rankMap1.set(e.name, i); });
  snap2.entries.forEach((e, i) => { if (i < RANK_BUFFER) rankMap2.set(e.name, i); });

  // Collect all entities visible in either snapshot
  const visibleNames = new Set<string>([...rankMap1.keys(), ...rankMap2.keys()]);

  // For each entity: interpolate both VALUE and RANK POSITION
  const renderEntities = [...visibleNames].map(name => {
    const e1 = snap1.entries.find(e => e.name === name);
    const e2 = snap2.entries.find(e => e.name === name);
    const entry = e1 ?? e2!;
    // Entities not present in a snapshot start/end just below the visible area
    const r1 = rankMap1.has(name) ? rankMap1.get(name)! : RANK_BUFFER;
    const r2 = rankMap2.has(name) ? rankMap2.get(name)! : RANK_BUFFER;
    return {
      name,
      value: lerp(e1?.value ?? 0, e2?.value ?? 0, t),
      countryCode: entry.countryCode,
      color: entry.color,
      // Smooth rank position: this IS the Y coordinate driver
      rankPos: lerp(r1, r2, t),
    };
  });

  // Sort by interpolated rank for correct draw order (painters algorithm)
  renderEntities.sort((a, b) => a.rankPos - b.rankPos);

  // Max value among the visible entities for bar width scaling
  const maxVal = Math.max(...renderEntities.map(e => e.value), 1);

  // Only draw entities within the visible window (rankPos < NUM_BARS)
  const topBars = renderEntities.filter(e => e.rankPos < NUM_BARS);
  const numBars = NUM_BARS;

  // ── Layout constants ──────────────────────────────────────────────────────
  const titleFontSz = isVertical ? 24 : 22;
  const titleH = titleFontSz * 3.0;
  const yearFontSz = isVertical ? 80 : 72;
  const footerH = yearFontSz + 20;
  const padOuter = isVertical ? 28 : 40;

  // Measure names for left column width
  ctx.font = `600 ${isVertical ? 15 : 14}px Inter, sans-serif`;
  let maxNameW = 50;
  topBars.forEach(e => {
    const w = ctx.measureText(e.name).width;
    if (w > maxNameW) maxNameW = w;
  });
  const nameColW = Math.min(maxNameW + 8, isVertical ? 150 : 200);

  // Flag box: 40×30 pixel ratio (3:2)
  const barGap = 5;
  const barH = Math.max(
    isVertical ? 30 : 28,
    Math.floor((H - titleH - footerH - padOuter * 2 - barGap * (numBars - 1)) / numBars)
  );
  const flagBoxH = Math.round(barH * 0.72);
  const flagBoxW = Math.round(flagBoxH * (40 / 30)); // keep 4:3 flag ratio
  const flagGap = 7;    // gap between bar right edge and flag box left edge
  const valueAreaW = isVertical ? 88 : 96;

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

  // Clip drawing to the visible bar area so bars that are sliding in/out below don't overflow
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, barAreaY, W, H - barAreaY - footerH);
  ctx.clip();

  topBars.forEach((entry) => {
    // Use rankPos (smoothly interpolated fractional rank) for Y — this is the key to smooth motion
    const barW = Math.max(barRadius * 2 + 4, (entry.value / maxVal) * barAreaW);
    const y = barsStartY + entry.rankPos * (barH + barGap);
    const midY = y + barH / 2;

    // Country name — right-aligned to bar left edge
    ctx.font = `600 ${fontSz}px Inter, sans-serif`;
    ctx.fillStyle = fgColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillText(entry.name, barAreaX - 10, midY);

    // Colored bar with rounded right corners only
    ctx.fillStyle = entry.color;
    roundedRect(ctx, barAreaX, y, barW, barH, barRadius);
    ctx.fill();

    // ── Flag box: sits just outside the bar's right edge ─────────────────
    const flagBoxX = barAreaX + barW + flagGap;
    const flagBoxY = y + (barH - flagBoxH) / 2;
    const flagBoxRadius = Math.round(flagBoxH * 0.12);

    // Flag box background
    ctx.fillStyle = isDark ? "#27272a" : "#f4f4f5";
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.fill();

    // Subtle border
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)";
    ctx.lineWidth = 1;
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.stroke();

    // Draw real flag image (loaded from flagcdn.com)
    const flagImg = getCachedFlag(entry.countryCode);
    if (flagImg) {
      // Clip to flag box shape, draw image, restore
      ctx.save();
      roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
      ctx.clip();
      ctx.drawImage(flagImg, flagBoxX, flagBoxY, flagBoxW, flagBoxH);
      ctx.restore();
    } else {
      // Fallback: show 2-letter country code inside box
      ctx.font = `700 ${Math.round(flagBoxH * 0.42)}px Inter, sans-serif`;
      ctx.fillStyle = mutedColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        (entry.countryCode ?? "??").toUpperCase().slice(0, 2),
        flagBoxX + flagBoxW / 2,
        flagBoxY + flagBoxH / 2
      );
    }

    // Value number — right of flag box
    ctx.font = `700 ${fontSz}px Inter, sans-serif`;
    ctx.fillStyle = fgColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(formatValue(entry.value, unit), flagBoxX + flagBoxW + 7, midY);
  });

  // End clipping region for bar area
  ctx.restore();

  // ── Title ─────────────────────────────────────────────────────────────────
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const tFontSz = isVertical ? 20 : 19;
  ctx.font = `700 ${tFontSz}px Inter, sans-serif`;
  ctx.fillStyle = fgColor;
  const titleLines = wrapText(ctx, topic, W - padOuter * 2 - 120);
  titleLines.slice(0, 2).forEach((line, li) => {
    ctx.fillText(line, padOuter, 14 + li * (tFontSz + 5));
  });

  // Unit label
  ctx.font = `400 ${isVertical ? 13 : 12}px Inter, sans-serif`;
  ctx.fillStyle = mutedColor;
  ctx.fillText(unit, padOuter, 14 + Math.min(titleLines.length, 2) * (tFontSz + 5) + 3);

  // ── Year display — bottom right ───────────────────────────────────────────
  const yearStr = Math.round(currentYear).toString();
  const yearX = W - padOuter;
  const yearY = H - 12;

  ctx.font = `900 ${yearFontSz}px Inter, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  // shadow
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)";
  ctx.fillText(yearStr, yearX + 4, yearY + 4);
  // main
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.68)" : "rgba(0,0,0,0.62)";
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
    const imgW = Math.min(W * 0.20 * settings.overlayScale, 180);
    const imgH = imgW * (overlayImage.height / overlayImage.width);
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(overlayImage, settings.overlayX * W, settings.overlayY * H, imgW, imgH);
    ctx.restore();
  }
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

  // Collect all country codes from snapshots and preload flags
  useEffect(() => {
    if (snapshots.length === 0) return;
    const codes = new Set<string>();
    snapshots.forEach(snap => snap.entries.forEach(e => codes.add(e.countryCode)));
    flagsLoadedRef.current = false;
    preloadFlags([...codes]).then(() => {
      flagsLoadedRef.current = true;
      onFlagsReady?.();
      // Trigger a re-draw once flags are loaded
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
