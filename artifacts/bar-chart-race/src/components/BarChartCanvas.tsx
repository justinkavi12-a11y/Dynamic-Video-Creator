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
  const bgColor = isDark ? "#0f0f1a" : "#ffffff";
  const fgColor = isDark ? "#ffffff" : "#111111";
  const subColor = isDark ? "#aaaaaa" : "#666666";
  const gridColor = isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)";

  // --- Background ---
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, W, H);

  // Subtle gradient overlay
  const grad = ctx.createLinearGradient(0, 0, W, H);
  if (isDark) {
    grad.addColorStop(0, "rgba(100,80,200,0.04)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
  } else {
    grad.addColorStop(0, "rgba(240,240,255,0.5)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (snapshots.length === 0) return;

  // Figure out which two snapshots we're between
  const snapshotProgress = (frame / Math.max(totalFrames - 1, 1)) * (snapshots.length - 1);
  const snapshotIdx = Math.min(Math.floor(snapshotProgress), snapshots.length - 2);
  const t = snapshotProgress - snapshotIdx;
  const snap1 = snapshots[snapshotIdx];
  const snap2 = snapshots[Math.min(snapshotIdx + 1, snapshots.length - 1)];

  const currentYear = lerp(snap1.year, snap2.year, t);

  // Build merged entries (interpolate values)
  const allNames = new Set([
    ...snap1.entries.map(e => e.name),
    ...snap2.entries.map(e => e.name),
  ]);

  const interpolated: RankingEntry[] = [];
  for (const name of allNames) {
    const e1 = snap1.entries.find(e => e.name === name);
    const e2 = snap2.entries.find(e => e.name === name);
    if (!e1 && !e2) continue;
    const val1 = e1?.value ?? 0;
    const val2 = e2?.value ?? 0;
    const entry = e1 ?? e2!;
    interpolated.push({
      name,
      value: lerp(val1, val2, t),
      countryCode: entry.countryCode,
      color: entry.color,
    });
  }

  interpolated.sort((a, b) => b.value - a.value);
  const maxVal = interpolated[0]?.value ?? 1;
  const topBars = interpolated.slice(0, 15);

  // --- Layout ---
  const titleH = isVertical ? 70 : 60;
  const footerH = isVertical ? 90 : 70;
  const padLeft = isVertical ? 20 : 24;
  const padRight = isVertical ? 20 : (isDark || settings.decorationEmoji ? W * 0.28 : W * 0.28);
  const barAreaX = padLeft;
  const barAreaW = W - padLeft - padRight;
  const barAreaY = titleH + 8;
  const barAreaH = H - titleH - footerH - 16;

  const numBars = Math.min(topBars.length, 15);
  const barGap = isVertical ? 4 : 5;
  const barH = Math.max(16, (barAreaH - barGap * (numBars + 1)) / numBars);
  const fontSize = Math.max(9, Math.min(14, barH * 0.42));

  // --- Grid lines ---
  const gridSteps = 5;
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let i = 1; i <= gridSteps; i++) {
    const x = barAreaX + (barAreaW * i) / gridSteps;
    ctx.beginPath();
    ctx.moveTo(x, barAreaY);
    ctx.lineTo(x, barAreaY + barAreaH);
    ctx.stroke();
  }

  // --- Draw bars ---
  topBars.slice(0, numBars).forEach((entry, i) => {
    const barW = Math.max(4, (entry.value / maxVal) * barAreaW);
    const y = barAreaY + barGap + i * (barH + barGap);
    const x = barAreaX;
    const isTop3 = i < 3;

    // Bar shadow
    ctx.shadowColor = entry.color + "33";
    ctx.shadowBlur = isTop3 ? 8 : 4;

    // Bar fill
    ctx.fillStyle = entry.color;
    const radius = Math.min(4, barH / 4);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + barW - radius, y);
    ctx.quadraticCurveTo(x + barW, y, x + barW, y + radius);
    ctx.lineTo(x + barW, y + barH - radius);
    ctx.quadraticCurveTo(x + barW, y + barH, x + barW - radius, y + barH);
    ctx.lineTo(x + radius, y + barH);
    ctx.quadraticCurveTo(x, y + barH, x, y + barH - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";

    // Flag emoji on the bar (left side)
    const flagEmoji = getFlagEmoji(entry.countryCode);
    const flagSize = Math.min(fontSize * 1.4, barH - 2);
    ctx.font = `${flagSize}px sans-serif`;
    ctx.textBaseline = "middle";
    const flagX = x + 4;
    const flagY = y + barH / 2;
    ctx.fillText(flagEmoji, flagX, flagY);

    const flagWidth = flagSize * 1.2;

    // Name label — inside bar if wide enough, otherwise outside
    const nameFont = `${isTop3 ? "700" : "600"} ${fontSize}px Inter, sans-serif`;
    ctx.font = nameFont;
    ctx.textBaseline = "middle";
    const nameText = entry.name;
    const nameW = ctx.measureText(nameText).width;

    const minBarForInside = flagWidth + nameW + 12;
    if (barW >= minBarForInside && isTop3) {
      // Draw name inside the bar
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.fillText(nameText, flagX + flagWidth + 2, flagY);
    } else {
      // Draw name outside bar
      ctx.fillStyle = fgColor;
      ctx.fillText(nameText, x + barW + 6, flagY);
    }

    // Value — right of bar
    ctx.font = `700 ${fontSize * 0.95}px Inter, sans-serif`;
    const valText = formatValue(entry.value, unit);
    ctx.textBaseline = "middle";
    const valX = x + barW + 8 + (barW < minBarForInside ? nameW + 8 : 0);
    if (isTop3 && barW >= minBarForInside) {
      ctx.fillStyle = subColor;
      ctx.fillText(valText, x + barW + 8, flagY);
    } else {
      ctx.fillStyle = subColor;
      const nW = ctx.measureText(nameText).width;
      ctx.fillText(valText, x + barW + 8 + nW + 6, flagY);
    }
  });

  // --- Title ---
  ctx.textBaseline = "top";
  const titleFontSize = isVertical ? 22 : 20;
  ctx.font = `700 ${titleFontSize}px Inter, sans-serif`;
  ctx.fillStyle = fgColor;
  const titleLines = wrapText(ctx, topic, W - padLeft - 20 - (isVertical ? 0 : 120));
  titleLines.slice(0, 2).forEach((line, li) => {
    ctx.fillText(line, padLeft, 12 + li * (titleFontSize + 4));
  });

  // --- Year display (large, bottom right) ---
  const yearStr = Math.round(currentYear).toString();
  const yearFontSize = isVertical ? 72 : 64;
  ctx.font = `900 ${yearFontSize}px Inter, sans-serif`;
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const yearX = W - padLeft - (isVertical ? 0 : (isDark || settings.decorationEmoji ? W * 0.26 : W * 0.26));
  const yearY = H - footerH - 8;
  ctx.textAlign = "right";
  ctx.fillText(yearStr, yearX - 10, yearY - yearFontSize);
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.70)";
  ctx.fillText(yearStr, yearX, yearY - yearFontSize - 2);

  // --- Data source ---
  ctx.font = `500 ${isVertical ? 13 : 12}px Inter, sans-serif`;
  ctx.fillStyle = subColor;
  ctx.textAlign = "right";
  ctx.fillText(`source: ${dataSource}`, yearX, yearY - yearFontSize + yearFontSize + 6);

  ctx.textAlign = "left";

  // --- Decoration emoji (right side) ---
  if (settings.decorationEmoji && !isVertical) {
    const decoSize = Math.min(H * 0.28, 160);
    ctx.font = `${decoSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(settings.decorationEmoji, W - padLeft * 2 - decoSize * 0.4, H - footerH - 8);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  // --- Overlay image ---
  if (overlayImage) {
    const imgW = Math.min(W * 0.25 * settings.overlayScale, 200);
    const imgH = imgW * (overlayImage.height / overlayImage.width);
    const imgX = settings.overlayX * W;
    const imgY = settings.overlayY * H;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(overlayImage, imgX, imgY, imgW, imgH);
    ctx.restore();
  }

  // --- Footer bar ---
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)";
  ctx.fillRect(0, H - footerH, W, footerH);
  ctx.font = `500 ${isVertical ? 13 : 12}px Inter, sans-serif`;
  ctx.fillStyle = subColor;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(unit, padLeft, H - footerH / 2);

  // Scrolling name bar at the bottom
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const barScrollY = H - footerH / 2 + 12;
  const scrollNames = topBars.map(e => `${getFlagEmoji(e.countryCode)} ${e.name}`).join("   •   ");
  ctx.font = `400 ${isVertical ? 11 : 10}px Inter, sans-serif`;
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.25)";
  const scrollOffset = (frame * 1.2) % (ctx.measureText(scrollNames).width + W);
  ctx.fillText(scrollNames, padLeft - scrollOffset, barScrollY);
  ctx.fillText(scrollNames, padLeft - scrollOffset + ctx.measureText(scrollNames).width + W * 0.5, barScrollY);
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
  const displayW = isVertical ? 360 : 640;
  const displayH = isVertical ? 640 : 360;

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
