import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { drawFrame } from "@/components/BarChartCanvas";
import type { YearSnapshot, CanvasSettings } from "@/components/BarChartCanvas";
import { preloadFlags } from "@/lib/flagCache";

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
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const isVertical = settings.format === "9:16";
  const W = isVertical ? 720 : 1280;
  const H = isVertical ? 1280 : 720;
  const FPS = 30;

  const filename = `${topic.slice(0, 50).replace(/\s+/g, "_")}.webm`;

  // ── Load helpers ──────────────────────────────────────────────────────────
  async function loadOverlay(): Promise<HTMLImageElement | null> {
    if (!overlayImageSrc) return null;
    return new Promise<HTMLImageElement>((res, rej) => {
      const img = new Image();
      img.src = overlayImageSrc;
      img.onload = () => res(img);
      img.onerror = rej;
    });
  }

  async function loadFlags() {
    const codes = new Set<string>();
    snapshots.forEach(snap => snap.entries.forEach(e => codes.add(e.countryCode)));
    await preloadFlags([...codes]);
  }

  // ── Fast export: MediaRecorder records the canvas while animation plays ───
  async function handleFastExport() {
    if (!("MediaRecorder" in window)) {
      setError("MediaRecorder not supported. Use the Standard export instead.");
      return;
    }

    setExporting(true);
    setError(null);
    setProgress(0);
    setStatusMsg("Loading flags…");
    cancelRef.current = false;

    try {
      const [overlayImage] = await Promise.all([loadOverlay(), loadFlags()]);

      // Create a canvas that MediaRecorder can capture
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      canvas.style.position = "fixed";
      canvas.style.opacity = "0";
      canvas.style.pointerEvents = "none";
      document.body.appendChild(canvas);

      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
        ? "video/webm;codecs=vp8"
        : "video/webm";

      const stream = canvas.captureStream(FPS);
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 6_000_000,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };

      await new Promise<void>((resolve, reject) => {
        recorder.onerror = () => reject(new Error("MediaRecorder error"));
        recorder.onstop = () => resolve();
        recorder.start(100); // collect chunks every 100ms

        setStatusMsg("Recording…");

        let frame = 0;
        const FRAME_MS = 1000 / FPS;

        const tick = () => {
          if (cancelRef.current || frame >= totalFrames) {
            recorder.stop();
            return;
          }

          drawFrame(canvas, snapshots, unit, topic, dataSource, settings, frame, totalFrames, overlayImage);
          frame++;
          setProgress(Math.round((frame / totalFrames) * 100));

          setTimeout(tick, FRAME_MS);
        };

        setTimeout(tick, 0);
      });

      document.body.removeChild(canvas);

      if (!cancelRef.current) {
        setStatusMsg("Saving…");
        const blob = new Blob(chunks, { type: "video/webm" });
        triggerDownload(blob, filename);
        setProgress(100);
        setStatusMsg("");
      }
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  }

  // ── Standard export: WebCodecs, faster than real-time but needs Chrome ────
  async function handleWebCodecsExport() {
    if (!("VideoEncoder" in window)) {
      setError("WebCodecs not supported. Please use Chrome 94+ or Edge 94+.");
      return;
    }

    setExporting(true);
    setError(null);
    setProgress(0);
    setStatusMsg("Loading flags…");
    cancelRef.current = false;

    try {
      const [overlayImage] = await Promise.all([loadOverlay(), loadFlags()]);

      const chunks: EncodedVideoChunk[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const VE = (window as any).VideoEncoder as typeof VideoEncoder;
      const encoder = new VE({
        output: (chunk: EncodedVideoChunk) => chunks.push(chunk),
        error: (e: Error) => { throw e; },
      });

      encoder.configure({
        codec: "vp8",
        width: W,
        height: H,
        bitrate: 5_000_000,
        framerate: FPS,
      });

      const offscreen = new OffscreenCanvas(W, H);
      setStatusMsg("Rendering frames…");

      for (let frame = 0; frame < totalFrames; frame++) {
        if (cancelRef.current) break;

        drawFrame(
          offscreen as unknown as HTMLCanvasElement,
          snapshots, unit, topic, dataSource, settings,
          frame, totalFrames, overlayImage
        );

        // VideoFrame can take OffscreenCanvas directly — no createImageBitmap needed
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const videoFrame = new (window as any).VideoFrame(offscreen, {
          timestamp: Math.round((frame / FPS) * 1_000_000),
          duration: Math.round((1 / FPS) * 1_000_000),
        });

        encoder.encode(videoFrame, { keyFrame: frame % (FPS * 2) === 0 });
        videoFrame.close();

        setProgress(Math.round((frame / totalFrames) * 88));

        // Yield to UI every 30 frames to keep browser responsive
        if (frame % 30 === 0) await new Promise(r => setTimeout(r, 0));
      }

      await encoder.flush();
      encoder.close();

      setProgress(95);
      setStatusMsg("Muxing…");

      const blob = buildWebM(chunks, W, H, FPS, totalFrames);
      triggerDownload(blob, filename);
      setProgress(100);
      setStatusMsg("");
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(false);
    }
  }

  function triggerDownload(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-lg">{error}</div>
      )}
      {exporting && (
        <div className="space-y-1">
          <Progress value={progress} className="h-2" />
          <p className="text-xs text-muted-foreground">
            {statusMsg} {progress > 0 && progress < 100 ? `${progress}%` : ""}
          </p>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          onClick={handleFastExport}
          disabled={exporting}
          className="flex-1"
          data-testid="button-export-fast"
        >
          {exporting ? "Exporting…" : "Download Video"}
        </Button>
        <Button
          variant="outline"
          onClick={handleWebCodecsExport}
          disabled={exporting}
          title="Higher quality, renders all frames at once (Chrome/Edge only)"
          data-testid="button-export-hq"
        >
          HQ
        </Button>
        {exporting && (
          <Button variant="outline" onClick={() => { cancelRef.current = true; }} data-testid="button-cancel-export">
            Cancel
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Download Video records in real-time. HQ renders all frames at once (Chrome/Edge).
      </p>
    </div>
  );
}

// Minimal WebM muxer (used by HQ/WebCodecs path)
function buildWebM(chunks: EncodedVideoChunk[], w: number, h: number, fps: number, totalFrames: number): Blob {
  function vi(n: number, len: number): Uint8Array {
    const a = new Uint8Array(len);
    for (let i = len - 1; i >= 0; i--) { a[i] = n & 0xff; n >>= 8; }
    return a;
  }
  function vs(s: string): Uint8Array { return new TextEncoder().encode(s); }
  function el(id: number[], data: Uint8Array): Uint8Array {
    const idB = new Uint8Array(id);
    let szB: Uint8Array;
    const len = data.length;
    if (len < 127) szB = new Uint8Array([len | 0x80]);
    else if (len < 16383) szB = new Uint8Array([(len >> 7) | 0x40, len & 0x7f]);
    else {
      szB = new Uint8Array(4);
      let tmp = len;
      for (let i = 3; i >= 0; i--) { szB[i] = tmp & 0xff; tmp >>= 8; }
    }
    const out = new Uint8Array(idB.length + szB.length + data.length);
    out.set(idB); out.set(szB, idB.length); out.set(data, idB.length + szB.length);
    return out;
  }
  function elUnknown(id: number[], data: Uint8Array): Uint8Array {
    const idB = new Uint8Array(id);
    const szB = new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    const out = new Uint8Array(idB.length + szB.length + data.length);
    out.set(idB); out.set(szB, idB.length); out.set(data, idB.length + szB.length);
    return out;
  }
  function cat(...arrays: Uint8Array[]): Uint8Array {
    const len = arrays.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(len);
    let off = 0;
    for (const a of arrays) { out.set(a, off); off += a.length; }
    return out;
  }

  const duration = Math.round((totalFrames / fps) * 1000);
  const header = elUnknown([0x1a,0x45,0xdf,0xa3], cat(
    el([0x42,0x86], new Uint8Array([0x01])),
    el([0x42,0xf7], new Uint8Array([0x01])),
    el([0x42,0xf2], vi(4,4)),
    el([0x42,0xf3], vi(8,8)),
    el([0x42,0x82], vs("webm")),
    el([0x42,0x87], new Uint8Array([0x04])),
    el([0x42,0x85], new Uint8Array([0x02])),
  ));

  const info = el([0x15,0x49,0xa9,0x66], cat(
    el([0x2a,0xd7,0xb1], vi(1000000,4)),
    el([0x44,0x89], vi(duration,8)),
    el([0x4d,0x80], vs("barrace")),
    el([0x57,0x41], vs("barrace")),
  ));

  const trackEntry = elUnknown([0xae], cat(
    el([0xd7], new Uint8Array([0x01])),
    el([0x73,0xc5], vi(1,8)),
    el([0x83], new Uint8Array([0x01])),
    el([0x86], vs("V_VP8")),
    el([0x22,0xb5,0x9c], vs("und")),
    el([0xe0], cat(
      el([0xb0], vi(w,2)),
      el([0xba], vi(h,2)),
    )),
  ));

  const tracks = el([0x16,0x54,0xae,0x6b], trackEntry);

  const simpleBlocks: Uint8Array[] = chunks.map((chunk) => {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    const tc = Math.round(chunk.timestamp / 1000) & 0x7fff;
    const hdr = new Uint8Array([0x81, (tc >> 8) & 0xff, tc & 0xff, chunk.type === "key" ? 0x80 : 0x00]);
    return el([0xa3], cat(hdr, data));
  });

  const clusterData = cat(el([0xe7], vi(0,4)), ...simpleBlocks);
  const cluster = elUnknown([0x1f,0x43,0xb6,0x75], clusterData);
  const segment = elUnknown([0x18,0x53,0x80,0x67], cat(info, tracks, cluster));
  return new Blob([header, segment], { type: "video/webm" });
}
