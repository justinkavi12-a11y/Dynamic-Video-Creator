import { useEffect, useRef, useCallback } from "react";
import { lerp, formatValue, getFlagEmoji } from "@/lib/chartUtils";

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
  fps?: number;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  r: number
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
  const t = Math.max(0, Math.min(1, snapshotProgress - snapshotIdx));
  const snap1 = snapshots[snapshotIdx];
  const snap2 = snapshots[Math.min(snapshotIdx + 1, snapshots.length - 1)];

  const currentYear = lerp(snap1.year, snap2.year, t);

  const allNames = new Set([
    ...snap1.entries.map(e => e.name),
    ...snap2.entries.map(e => e.name),
  ]);

  const interpolated: RankingEntry[] = [];
  for (const name of allNames) {
    const e1 = snap1.entries.find(e => e.name === name);
    const e2 = snap2.entries.find(e => e.name === name);
    if (!e1 && !e2) continue;
    const entry = e1 ?? e2!;
    interpolated.push({
      name,
      value: lerp(e1?.value ?? 0, e2?.value ?? 0, t),
      countryCode: entry.countryCode,
      color: entry.color,
    });
  }

  interpolated.sort((a, b) => b.value - a.value);
  const maxVal = interpolated[0]?.value ?? 1;
  const numBars = Math.min(interpolated.length, 12);
  const topBars = interpolated.slice(0, numBars);

  // ── Layout constants ──────────────────────────────────────────────────────
  // Title area
  const titleFontSz = isVertical ? 24 : 22;
  const titleH = titleFontSz * 2.8;

  // Footer (year display)
  const yearFontSz = isVertical ? 80 : 72;
  const footerH = yearFontSz + 24;

  // Padding
  const padOuter = isVertical ? 28 : 36;

  // Name column: right-aligned names on the LEFT
  // Measure longest name to set column width
  ctx.font = `600 ${isVertical ? 15 : 14}px Inter, sans-serif`;
  let maxNameW = 60;
  topBars.forEach(e => {
    const w = ctx.measureText(e.name).width;
    if (w > maxNameW) maxNameW = w;
  });
  const nameColW = Math.min(maxNameW + 16, isVertical ? 140 : 180);

  // Flag box dimensions
  const barH = Math.max(isVertical ? 28 : 26, (H - titleH - footerH - padOuter * 2 - (numBars - 1) * 6) / numBars);
  const flagBoxH = Math.round(barH * 0.80);
  const flagBoxW = Math.round(flagBoxH * 1.45); // ~3:2 flag ratio
  const flagGap = 6; // gap between bar end and flag box
  const valueAreaW = isVertical ? 90 : 100; // space for value number after flag

  // Bar area
  const barAreaX = padOuter + nameColW + 8;
  const barAreaW = W - barAreaX - flagGap - flagBoxW - valueAreaW - padOuter;
  const barAreaY = titleH;

  const barGap = 6;
  const totalBarH = numBars * barH + (numBars - 1) * barGap;
  const barsStartY = barAreaY + (H - titleH - footerH - totalBarH) / 2;

  // ── Grid lines ────────────────────────────────────────────────────────────
  const gridSteps = 4;
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let i = 1; i <= gridSteps; i++) {
    const x = Math.round(barAreaX + (barAreaW * i) / gridSteps);
    ctx.beginPath();
    ctx.moveTo(x, barAreaY);
    ctx.lineTo(x, H - footerH);
    ctx.stroke();
  }

  // ── Draw each bar ─────────────────────────────────────────────────────────
  const fontSz = Math.max(isVertical ? 13 : 12, Math.min(isVertical ? 16 : 15, barH * 0.46));
  const barRadius = Math.round(barH * 0.18);

  topBars.forEach((entry, i) => {
    const barW = Math.max(barRadius * 2 + 2, (entry.value / maxVal) * barAreaW);
    const y = barsStartY + i * (barH + barGap);
    const barX = barAreaX;
    const midY = y + barH / 2;

    // ── Country name (right-aligned, left of bar) ─────────────────────────
    ctx.font = `600 ${fontSz}px Inter, sans-serif`;
    ctx.fillStyle = fgColor;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillText(entry.name, barAreaX - 10, midY);

    // ── Colored bar ───────────────────────────────────────────────────────
    ctx.shadowColor = "transparent";
    ctx.fillStyle = entry.color;
    roundedRect(ctx, barX, y, barW, barH, barRadius);
    ctx.fill();

    // ── Flag box at right end of bar ──────────────────────────────────────
    const flagBoxX = barX + barW + flagGap;
    const flagBoxY = y + (barH - flagBoxH) / 2;
    const flagBoxRadius = Math.round(flagBoxH * 0.14);

    // White/dark background for flag box
    ctx.fillStyle = isDark ? "#2a2a2e" : "#f0f0f0";
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.fill();

    // Thin border around flag box
    ctx.strokeStyle = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.12)";
    ctx.lineWidth = 1;
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.stroke();

    // Flag emoji inside box (clipped to box)
    const flagEmoji = getFlagEmoji(entry.countryCode);
    const flagFontSz = flagBoxH * 0.82;
    ctx.save();
    roundedRect(ctx, flagBoxX, flagBoxY, flagBoxW, flagBoxH, flagBoxRadius);
    ctx.clip();
    ctx.font = `${flagFontSz}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(flagEmoji, flagBoxX + flagBoxW / 2, flagBoxY + flagBoxH / 2 + 1);
    ctx.restore();

    // ── Value number (after flag box) ──────────────────────────────────────
    const valText = formatValue(entry.value, unit);
    ctx.font = `700 ${fontSz}px Inter, sans-serif`;
    ctx.fillStyle = fgColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(valText, flagBoxX + flagBoxW + 8, midY);
  });

  // ── Title ────────────────────────────────────────────────────────────────
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const tFontSz = isVertical ? 20 : 18;
  ctx.font = `700 ${tFontSz}px Inter, sans-serif`;
  ctx.fillStyle = fgColor;
  const titleLines = wrapText(ctx, topic, W - padOuter * 2 - (isVertical ? 0 : yearFontSz * 3));
  titleLines.slice(0, 2).forEach((line, li) => {
    ctx.fillText(line, padOuter, 14 + li * (tFontSz + 5));
  });

  // Unit label under title
  ctx.font = `400 ${isVertical ? 13 : 12}px Inter, sans-serif`;
  ctx.fillStyle = mutedColor;
  ctx.fillText(unit, padOuter, 14 + Math.min(titleLines.length, 2) * (tFontSz + 5) + 2);

  // ── Year display (bottom right) ───────────────────────────────────────────
  const yearStr = Math.round(currentYear).toString();
  const yearX = W - padOuter;
  const yearY = H - 16;

  // Shadow year
  ctx.font = `900 ${yearFontSz}px Inter, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";
  ctx.fillText(yearStr, yearX + 4, yearY + 4);
  // Main year
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.70)" : "rgba(0,0,0,0.65)";
  ctx.fillText(yearStr, yearX, yearY);

  ctx.textAlign = "left";

  // ── Decoration emoji (right side, vertical space) ─────────────────────────
  if (settings.decorationEmoji && !isVertical) {
    const decoSz = Math.min(H * 0.22, 120);
    ctx.font = `${decoSz}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.globalAlpha = 0.75;
    ctx.fillText(settings.decorationEmoji, W - padOuter - decoSz * 0.3, H - footerH - 12);
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }

  // ── Overlay image ─────────────────────────────────────────────────────────
  if (overlayImage) {
    const imgW = Math.min(W * 0.2 * settings.overlayScale, 180);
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
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayImageRef = useRef<HTMLImageElement | null>(null);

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
  const W = isVertical ? 720 : 1280;
  const H = isVertical ? 1280 : 720;
  const displayW = isVertical ? 300 : 640;
  const displayH = isVertical ? 533 : 360;

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      style={{ width: displayW, height: displayH }}
      className="rounded-xl shadow-lg border border-border"
      data-testid="canvas-preview"
    />
  );
}
