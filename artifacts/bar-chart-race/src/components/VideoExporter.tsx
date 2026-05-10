import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { drawFrame } from "@/components/BarChartCanvas";
import type { YearSnapshot, CanvasSettings } from "@/components/BarChartCanvas";

interface Props {
  snapshots: YearSnapshot[];
  unit: string;
  topic: string;
  dataSource: string;
  settings: CanvasSettings;
  totalFrames: number;
  overlayImageSrc?: string;
}

export function VideoExporter({ snapshots, unit, topic, dataSource, settings, totalFrames, overlayImageSrc }: Props) {
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const isVertical = settings.format === "9:16";
  const W = isVertical ? 720 : 1280;
  const H = isVertical ? 1280 : 720;
  const FPS = 30;

  async function handleExport() {
    if (!("VideoEncoder" in window)) {
      setError("Your browser does not support WebCodecs VideoEncoder. Try Chrome 94+ or Edge 94+.");
      return;
    }

    setExporting(true);
    setError(null);
    setProgress(0);
    cancelRef.current = false;

    try {
      let overlayImage: HTMLImageElement | null = null;
      if (overlayImageSrc) {
        overlayImage = await new Promise<HTMLImageElement>((res, rej) => {
          const img = new Image();
          img.src = overlayImageSrc;
          img.onload = () => res(img);
          img.onerror = rej;
        });
      }

      const chunks: EncodedVideoChunk[] = [];
      const encoder = new (window as unknown as { VideoEncoder: typeof VideoEncoder }).VideoEncoder({
        output: (chunk) => chunks.push(chunk),
        error: (e) => { throw e; },
      });

      encoder.configure({
        codec: "vp8",
        width: W,
        height: H,
        bitrate: 3_000_000,
        framerate: FPS,
      });

      const offscreen = new OffscreenCanvas(W, H);

      for (let frame = 0; frame < totalFrames; frame++) {
        if (cancelRef.current) break;

        drawFrame(offscreen as unknown as HTMLCanvasElement, snapshots, unit, topic, dataSource, settings, frame, totalFrames, overlayImage);

        const bitmap = await createImageBitmap(offscreen);
        const videoFrame = new VideoFrame(bitmap, {
          timestamp: (frame / FPS) * 1_000_000,
          duration: (1 / FPS) * 1_000_000,
        });

        const isKeyFrame = frame % (FPS * 2) === 0;
        encoder.encode(videoFrame, { keyFrame: isKeyFrame });
        videoFrame.close();
        bitmap.close();

        setProgress(Math.round((frame / totalFrames) * 90));
        await new Promise(r => setTimeout(r, 0));
      }

      await encoder.flush();
      encoder.close();

      setProgress(95);

      const muxedBlob = createWebMBlob(chunks, W, H, FPS, totalFrames);
      const url = URL.createObjectURL(muxedBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${topic.slice(0, 40).replace(/\s+/g, "_")}.webm`;
      a.click();
      URL.revokeObjectURL(url);

      setProgress(100);
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  }

  function createWebMBlob(chunks: EncodedVideoChunk[], w: number, h: number, fps: number, totalFrames: number): Blob {
    const duration = (totalFrames / fps) * 1000;
    const parts: Uint8Array[] = [];

    function writeEBML(id: number[], size: number | null, data?: Uint8Array): Uint8Array {
      const idBytes = new Uint8Array(id);
      let sizeBytes: Uint8Array;
      if (size === null || data === undefined) {
        sizeBytes = new Uint8Array([0x01, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
      } else {
        if (size < 127) sizeBytes = new Uint8Array([size | 0x80]);
        else if (size < 16383) sizeBytes = new Uint8Array([(size >> 7) | 0x40, size & 0x7F]);
        else sizeBytes = new Uint8Array(4).map((_, i) => (size >> ((3 - i) * 8)) & 0xFF);
      }
      const result = new Uint8Array(idBytes.length + sizeBytes.length + (data?.length ?? 0));
      result.set(idBytes, 0);
      result.set(sizeBytes, idBytes.length);
      if (data) result.set(data, idBytes.length + sizeBytes.length);
      return result;
    }

    function num2bytes(n: number, len: number): Uint8Array {
      const arr = new Uint8Array(len);
      for (let i = len - 1; i >= 0; i--) { arr[i] = n & 0xFF; n >>= 8; }
      return arr;
    }

    function str2bytes(s: string): Uint8Array {
      return new TextEncoder().encode(s);
    }

    const ebmlHeader = writeEBML([0x1A, 0x45, 0xDF, 0xA3], null,
      new Uint8Array([
        ...writeEBML([0x42, 0x86], 1, new Uint8Array([0x01])),
        ...writeEBML([0x42, 0xF7], 1, new Uint8Array([0x01])),
        ...writeEBML([0x42, 0xF2], 4, new Uint8Array([0x04, 0x00, 0x00, 0x00])),
        ...writeEBML([0x42, 0xF3], 8, new Uint8Array([0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])),
        ...writeEBML([0x42, 0x82], 4, str2bytes("webm")),
        ...writeEBML([0x42, 0x87], 1, new Uint8Array([0x04])),
        ...writeEBML([0x42, 0x85], 1, new Uint8Array([0x02])),
      ])
    );
    parts.push(ebmlHeader);

    const trackEntry = new Uint8Array([
      ...writeEBML([0xAE], null, new Uint8Array([
        ...writeEBML([0xD7], 1, new Uint8Array([0x01])),
        ...writeEBML([0x73, 0xC5], 8, num2bytes(1, 8)),
        ...writeEBML([0x83], 1, new Uint8Array([0x01])),
        ...writeEBML([0x86], 4, str2bytes("V_VP8")),
        ...writeEBML([0x22, 0xB5, 0x9C], 3, str2bytes("und")),
        ...writeEBML([0xE0], null, new Uint8Array([
          ...writeEBML([0xB0], 2, num2bytes(w, 2)),
          ...writeEBML([0xBA], 2, num2bytes(h, 2)),
        ])),
      ])),
    ]);

    const segmentInfo = new Uint8Array([
      ...writeEBML([0x15, 0x49, 0xA9, 0x66], null, new Uint8Array([
        ...writeEBML([0x2A, 0xD7, 0xB1], 4, num2bytes(1000000, 4)),
        ...writeEBML([0x44, 0x89], 8, num2bytes(Math.round(duration), 8)),
        ...writeEBML([0x4D, 0x80], 7, str2bytes("barrace")),
        ...writeEBML([0x57, 0x41], 7, str2bytes("barrace")),
      ])),
    ]);

    const clusterFrames: Uint8Array[] = [];
    chunks.forEach((chunk, idx) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const timecode = Math.round(chunk.timestamp / 1000);
      const relTime = timecode & 0x7FFF;
      const simpleBlock = new Uint8Array([
        0x81,
        (relTime >> 8) & 0xFF, relTime & 0xFF,
        chunk.type === "key" ? 0x80 : 0x00,
        ...data,
      ]);
      clusterFrames.push(writeEBML([0xA3], simpleBlock.length, simpleBlock));
    });

    const cluster = writeEBML([0x1F, 0x43, 0xB6, 0x75], null, new Uint8Array([
      ...writeEBML([0xE7], 4, num2bytes(0, 4)),
      ...clusterFrames.reduce((acc, f) => { const combined = new Uint8Array(acc.length + f.length); combined.set(acc); combined.set(f, acc.length); return combined; }, new Uint8Array()),
    ]));

    const segment = writeEBML([0x18, 0x53, 0x80, 0x67], null, new Uint8Array([
      ...segmentInfo,
      ...writeEBML([0x16, 0x54, 0xAE, 0x6B], null, trackEntry),
      ...cluster,
    ]));

    parts.push(segment);

    const totalLen = parts.reduce((s, p) => s + p.length, 0);
    const output = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) { output.set(p, offset); offset += p.length; }
    return new Blob([output], { type: "video/webm" });
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-lg">
          {error}
        </div>
      )}
      {exporting && (
        <div className="space-y-1">
          <Progress value={progress} className="h-2" />
          <p className="text-xs text-muted-foreground">Rendering frames... {progress}%</p>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          onClick={handleExport}
          disabled={exporting}
          className="flex-1"
          data-testid="button-export-video"
        >
          {exporting ? "Rendering..." : "Export Video (.webm)"}
        </Button>
        {exporting && (
          <Button variant="outline" onClick={() => { cancelRef.current = true; }} data-testid="button-cancel-export">
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
