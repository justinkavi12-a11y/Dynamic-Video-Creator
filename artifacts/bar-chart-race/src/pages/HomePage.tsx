import { useState, useEffect, useRef, useCallback } from "react";
import { useAnalyzeTopic, useFetchTopicData, useGetTopicSuggestions, useListTemplates } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { BarChartCanvas, type CanvasSettings, type YearSnapshot } from "@/components/BarChartCanvas";
import { VideoExporter } from "@/components/VideoExporter";
import { FONT_OPTIONS, CANVAS_THEMES, CATEGORY_THEME, CATEGORY_FONT } from "@/lib/chartUtils";

type Step = "input" | "analyzing" | "analyzed" | "fetching" | "style" | "preview";

const EXAMPLE_TOPICS = [
  "Top 30 largest rice exporters in the world",
  "Top 20 richest billionaires in India",
  "Top goal scorers in Premier League history",
  "Largest car manufacturers by production volume",
  "Most powerful militaries in the world",
];

const FPS = 30;

const THEME_LABELS: Record<string, { label: string; swatch: string }> = {
  "white":             { label: "White",         swatch: "#ffffff" },
  "dark":              { label: "Dark",           swatch: "#18181b" },
  "sports-dark":       { label: "Sports",         swatch: "#0d3023" },
  "tech-dark":         { label: "Tech",           swatch: "#06101f" },
  "wealth-dark":       { label: "Wealth",         swatch: "#150e02" },
  "military-dark":     { label: "Military",       swatch: "#131810" },
  "nature-light":      { label: "Nature",         swatch: "#d1fae5" },
  "health-light":      { label: "Health",         swatch: "#e0f2fe" },
  "entertainment-dark":{ label: "Entertainment",  swatch: "#1a0530" },
  "ocean-dark":        { label: "Ocean",          swatch: "#071929" },
  "warm-light":        { label: "Warm",           swatch: "#fef3c7" },
};

export default function HomePage() {
  const [step, setStep] = useState<Step>("input");
  const [topic, setTopic] = useState("");
  const [analysis, setAnalysis] = useState<{
    topic: string; category: string; unit: string; entities: string[];
    dataSource: string; yearRange: { start: number; end: number }; description: string;
  } | null>(null);
  const [chartData, setChartData] = useState<{ topic: string; unit: string; dataSource: string; snapshots: YearSnapshot[] } | null>(null);
  const [suggestions, setSuggestions] = useState<{ suggestions: Array<{ id: string; label: string; emoji: string; description: string }>; layouts: string[]; colorThemes: string[] } | null>(null);
  const [templates, setTemplates] = useState<Array<{ id: string; name: string; description: string; preview: string; barStyle: string; fontStyle: string; backgroundStyle: string }>>([]);

  const [selectedDecorations, setSelectedDecorations] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<CanvasSettings>({
    format: "16:9",
    template: "classic-white",
    backgroundStyle: "white",
    colorTheme: "Vibrant",
    fontStyle: "inter",
    overlayX: 0.7,
    overlayY: 0.5,
    overlayScale: 1,
  });
  const [durationSecs, setDurationSecs] = useState(30);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [overlayImageSrc, setOverlayImageSrc] = useState<string | undefined>();

  const animRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  const analyzeMutation = useAnalyzeTopic();
  const fetchDataMutation = useFetchTopicData();
  const suggestionsMutation = useGetTopicSuggestions();
  const { data: templatesData } = useListTemplates();

  useEffect(() => {
    if (templatesData) setTemplates(templatesData);
  }, [templatesData]);

  const totalFrames = durationSecs * FPS;

  const animate = useCallback((time: number) => {
    if (!isPlaying) return;
    const dt = time - lastTimeRef.current;
    lastTimeRef.current = time;
    setCurrentFrame(prev => {
      const next = prev + (dt / 1000) * FPS;
      if (next >= totalFrames) {
        setIsPlaying(false);
        return 0;
      }
      return next;
    });
    animRef.current = requestAnimationFrame(animate);
  }, [isPlaying, totalFrames]);

  useEffect(() => {
    if (isPlaying) {
      lastTimeRef.current = performance.now();
      animRef.current = requestAnimationFrame(animate);
    } else if (animRef.current) {
      cancelAnimationFrame(animRef.current);
    }
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, [isPlaying, animate]);

  async function handleAnalyze() {
    if (!topic.trim()) return;
    setStep("analyzing");
    try {
      const result = await new Promise<typeof analysis>((res, rej) =>
        analyzeMutation.mutate({ data: { topic } }, { onSuccess: res, onError: rej })
      );
      setAnalysis(result);
      setStep("analyzed");

      // Auto-apply theme + font based on category
      if (result?.category) {
        const themeKey = CATEGORY_THEME[result.category] ?? "white";
        const fontKey = CATEGORY_FONT[result.category] ?? "inter";
        setSettings(s => ({ ...s, backgroundStyle: themeKey, fontStyle: fontKey }));
      }

      setSuggestions(null);
      if (result) {
        suggestionsMutation.mutate({ data: { topic: result.topic, category: result.category } }, {
          onSuccess: setSuggestions,
        });
      }
    } catch {
      setStep("input");
    }
  }

  async function handleFetchData() {
    if (!analysis) return;
    setStep("fetching");
    try {
      const result = await new Promise<typeof chartData>((res, rej) =>
        fetchDataMutation.mutate({
          data: {
            topic: analysis.topic,
            category: analysis.category,
            yearStart: analysis.yearRange.start,
            yearEnd: analysis.yearRange.end,
            topN: 15,
          }
        }, { onSuccess: res, onError: rej })
      );
      setChartData(result);
      setStep("style");
    } catch {
      setStep("analyzed");
    }
  }

  function handleDecorationToggle(id: string, emoji: string, label: string) {
    setSelectedDecorations(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setSettings(s => ({ ...s, decorationEmoji: undefined, decorationLabel: undefined }));
      } else {
        next.clear();
        next.add(id);
        setSettings(s => ({ ...s, decorationEmoji: emoji, decorationLabel: label }));
      }
      return next;
    });
  }

  function handleOverlayUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setOverlayImageSrc(ev.target?.result as string);
    reader.readAsDataURL(file);
  }

  const progressPercent = currentFrame / Math.max(totalFrames - 1, 1) * 100;

  const livePreviewCanvas = (
    <BarChartCanvas
      snapshots={chartData?.snapshots ?? []}
      unit={chartData?.unit ?? ""}
      topic={chartData?.topic ?? ""}
      dataSource={chartData?.dataSource ?? ""}
      settings={{ ...settings, overlayImageSrc }}
      currentFrame={Math.round(currentFrame)}
      totalFrames={totalFrames}
    />
  );

  const playbackControls = (compact = false) => (
    <div className="flex items-center gap-3 w-full max-w-[640px]">
      {!compact && (
        <Button variant="outline" size="sm" onClick={() => { setCurrentFrame(0); setIsPlaying(false); }} data-testid="button-restart">
          Reset
        </Button>
      )}
      <Button size="sm" variant={compact ? "outline" : "default"} onClick={() => setIsPlaying(p => !p)} data-testid="button-play-pause">
        {isPlaying ? "Pause" : "Play"}
      </Button>
      <div
        className="flex-1 cursor-pointer"
        onClick={e => {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const ratio = (e.clientX - rect.left) / rect.width;
          setCurrentFrame(Math.round(ratio * totalFrames));
        }}
      >
        <Progress value={progressPercent} className={compact ? "h-1.5" : "h-2"} />
      </div>
      <span className={`text-muted-foreground w-20 text-right font-mono ${compact ? "text-xs" : "text-sm"}`}>
        {Math.round(currentFrame / FPS)}s / {durationSecs}s
      </span>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-primary rounded-lg flex items-center justify-center">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="white">
                <rect x="1" y="10" width="4" height="5" rx="1"/>
                <rect x="6" y="6" width="4" height="9" rx="1"/>
                <rect x="11" y="2" width="4" height="13" rx="1"/>
              </svg>
            </div>
            <span className="font-bold text-base tracking-tight">BarRace Studio</span>
          </div>
          <div className="flex items-center gap-2">
            {(["input", "analyzing", "analyzed", "fetching", "style", "preview"] as Step[]).map((s, i) => (
              <div key={s} className="flex items-center gap-1">
                <div className={`w-6 h-6 rounded-full text-xs flex items-center justify-center font-semibold transition-colors
                  ${step === s ? "bg-primary text-primary-foreground" :
                    ["input","analyzing","analyzed","fetching","style","preview"].indexOf(step) > i
                      ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"}`}>
                  {i + 1}
                </div>
                {i < 5 && <div className="w-4 h-px bg-border hidden sm:block" />}
              </div>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">

        {/* STEP 1: INPUT */}
        {step === "input" && (
          <div className="max-w-2xl mx-auto space-y-8" data-testid="step-input">
            <div className="text-center space-y-3">
              <h1 className="text-4xl font-black tracking-tight">Create a Bar Chart Race</h1>
              <p className="text-muted-foreground text-lg">Enter a topic and let AI build your animated video</p>
            </div>
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={topic}
                  onChange={e => setTopic(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleAnalyze()}
                  placeholder="e.g. Top 30 largest rice exporters in the world"
                  className="flex-1 h-12 text-base"
                  data-testid="input-topic"
                />
                <Button onClick={handleAnalyze} disabled={!topic.trim()} className="h-12 px-6 font-semibold" data-testid="button-analyze">
                  Analyze
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_TOPICS.map(t => (
                  <button
                    key={t}
                    onClick={() => setTopic(t)}
                    className="text-xs px-3 py-1.5 rounded-full border border-border hover:border-primary hover:text-primary bg-card transition-colors"
                    data-testid={`chip-example-${t.slice(0, 20)}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 mt-4">
              {[
                { icon: "🌍", title: "Real data", desc: "AI fetches accurate historical statistics" },
                { icon: "🎨", title: "Custom styles", desc: "Themed backgrounds, fonts, decorations" },
                { icon: "🎬", title: "Export video", desc: "WebCodecs renders smooth 30fps video" },
              ].map(f => (
                <div key={f.title} className="bg-card border rounded-xl p-4 text-center space-y-2">
                  <div className="text-2xl">{f.icon}</div>
                  <div className="font-semibold text-sm">{f.title}</div>
                  <div className="text-xs text-muted-foreground">{f.desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STEP 2: ANALYZING */}
        {step === "analyzing" && (
          <div className="max-w-xl mx-auto text-center space-y-6 py-16" data-testid="step-analyzing">
            <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <h2 className="text-2xl font-bold">Analyzing your topic</h2>
            <p className="text-muted-foreground">AI is determining data structure, entities, and sources...</p>
            <div className="space-y-2 text-sm text-left max-w-xs mx-auto">
              {["Identifying category", "Finding relevant entities", "Checking data sources", "Determining year range"].map((s, i) => (
                <div key={s} className="flex items-center gap-2 text-muted-foreground animate-pulse" style={{ animationDelay: `${i * 0.3}s` }}>
                  <div className="w-1.5 h-1.5 bg-primary rounded-full" />
                  {s}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STEP 3: ANALYZED */}
        {step === "analyzed" && analysis && (
          <div className="max-w-2xl mx-auto space-y-6" data-testid="step-analyzed">
            <div>
              <h2 className="text-2xl font-bold">Topic Analyzed</h2>
              <p className="text-muted-foreground mt-1">Review the analysis and confirm to fetch data</p>
            </div>
            <div className="bg-card border rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-bold text-lg">{analysis.topic}</h3>
                  <p className="text-muted-foreground text-sm mt-1">{analysis.description}</p>
                </div>
                <Badge variant="secondary" className="shrink-0">{analysis.category}</Badge>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Unit", value: analysis.unit },
                  { label: "Source", value: analysis.dataSource },
                  { label: "Year range", value: `${analysis.yearRange.start}–${analysis.yearRange.end}` },
                ].map(item => (
                  <div key={item.label} className="bg-muted/50 rounded-xl p-3">
                    <div className="text-xs text-muted-foreground">{item.label}</div>
                    <div className="font-semibold text-sm mt-0.5">{item.value}</div>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-xs text-muted-foreground mb-2">Entities ({analysis.entities.length})</div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {analysis.entities.map(e => (
                    <Badge key={e} variant="outline" className="text-xs">{e}</Badge>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep("input")} data-testid="button-back-input">Edit topic</Button>
              <Button onClick={handleFetchData} className="flex-1 font-semibold" data-testid="button-fetch-data">
                Fetch Data & Continue
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: FETCHING */}
        {step === "fetching" && (
          <div className="max-w-xl mx-auto text-center space-y-6 py-16" data-testid="step-fetching">
            <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <h2 className="text-2xl font-bold">Fetching historical data</h2>
            <p className="text-muted-foreground">Building time-series rankings for each year...</p>
            <Progress value={undefined} className="h-2 max-w-xs mx-auto" />
          </div>
        )}

        {/* STEP 5: STYLE */}
        {step === "style" && chartData && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6" data-testid="step-style">
            <div className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold">Choose Style</h2>
                <p className="text-muted-foreground mt-1">Customize your video before exporting</p>
              </div>

              {/* Format */}
              <div>
                <label className="text-sm font-semibold mb-2 block">Video Format</label>
                <div className="flex gap-2">
                  {(["16:9", "9:16"] as const).map(f => (
                    <button
                      key={f}
                      onClick={() => setSettings(s => ({ ...s, format: f }))}
                      className={`flex-1 py-2.5 px-4 rounded-xl border text-sm font-semibold transition-colors
                        ${settings.format === f ? "border-primary bg-primary/5 text-primary" : "border-border hover:border-primary/50"}`}
                      data-testid={`button-format-${f}`}
                    >
                      {f === "16:9" ? "Long (YouTube 16:9)" : "Short (9:16 Vertical)"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Duration */}
              <div>
                <label className="text-sm font-semibold mb-3 block">
                  Duration: <span className="text-primary font-bold">{durationSecs}s</span>
                  <span className="text-muted-foreground font-normal ml-2">
                    ({durationSecs >= 60 ? `${Math.floor(durationSecs / 60)}m ${durationSecs % 60}s` : ""})
                  </span>
                </label>
                <Slider
                  min={10} max={800} step={5} value={[durationSecs]}
                  onValueChange={([v]) => { setDurationSecs(v); setCurrentFrame(0); }}
                  data-testid="slider-duration"
                />
                <div className="flex justify-between text-xs text-muted-foreground mt-1">
                  <span>10s</span><span>2min</span><span>5min</span><span>10min</span><span>13min</span>
                </div>
              </div>

              {/* Background Theme */}
              <div>
                <label className="text-sm font-semibold mb-2 block">Background Theme</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {Object.entries(THEME_LABELS).map(([key, { label, swatch }]) => {
                    const theme = CANVAS_THEMES[key];
                    const isSelected = settings.backgroundStyle === key;
                    return (
                      <button
                        key={key}
                        onClick={() => setSettings(s => ({ ...s, backgroundStyle: key }))}
                        className={`relative rounded-xl border-2 overflow-hidden transition-all ${
                          isSelected ? "border-primary ring-2 ring-primary/30 scale-[1.03]" : "border-transparent hover:border-border"
                        }`}
                        title={label}
                        data-testid={`button-theme-${key}`}
                      >
                        <div
                          className="h-10 w-full"
                          style={{
                            background: theme.bg2
                              ? `linear-gradient(135deg, ${theme.bg1} 0%, ${theme.bg2} 100%)`
                              : swatch,
                          }}
                        />
                        <div
                          className="text-center py-1 text-xs font-medium truncate px-1"
                          style={{ background: swatch, color: theme.fg }}
                        >
                          {label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Font */}
              <div>
                <label className="text-sm font-semibold mb-2 block">Title Font</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {FONT_OPTIONS.map(f => (
                    <button
                      key={f.id}
                      onClick={() => setSettings(s => ({ ...s, fontStyle: f.id }))}
                      className={`px-2 py-2.5 rounded-xl border text-center transition-all ${
                        settings.fontStyle === f.id
                          ? "border-primary bg-primary/5 text-primary ring-1 ring-primary/20"
                          : "border-border hover:border-primary/40"
                      }`}
                      data-testid={`button-font-${f.id}`}
                    >
                      <div className="text-sm leading-tight" style={{ font: f.cssPreview }}>{f.label}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Decorations */}
              {suggestions ? (
                <div>
                  <label className="text-sm font-semibold mb-2 block">Visual Decorations</label>
                  <div className="flex flex-wrap gap-2">
                    {suggestions.suggestions.map(s => (
                      <button
                        key={s.id}
                        onClick={() => handleDecorationToggle(s.id, s.emoji, s.label)}
                        title={s.description}
                        className={`px-3 py-1.5 rounded-full border text-sm flex items-center gap-1.5 transition-colors
                          ${selectedDecorations.has(s.id) ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/40"}`}
                        data-testid={`chip-decoration-${s.id}`}
                      >
                        <span>{s.emoji}</span>
                        <span className="text-xs font-medium">{s.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-sm font-semibold">Visual Decorations</div>
                  <div className="flex gap-2">
                    {[1,2,3,4].map(i => <Skeleton key={i} className="h-8 w-20 rounded-full" />)}
                  </div>
                </div>
              )}

              {/* Templates (compact) */}
              {templates.length > 0 && (
                <div>
                  <label className="text-sm font-semibold mb-2 block">Quick Presets</label>
                  <div className="grid grid-cols-3 gap-2">
                    {templates.map(t => (
                      <button
                        key={t.id}
                        onClick={() => setSettings(s => ({
                          ...s,
                          template: t.id,
                          backgroundStyle: t.backgroundStyle,
                          fontStyle: t.fontStyle,
                        }))}
                        className={`p-2.5 rounded-xl border text-left transition-colors
                          ${settings.template === t.id ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"}`}
                        data-testid={`button-template-${t.id}`}
                      >
                        <div className="text-lg mb-1">{t.preview}</div>
                        <div className="text-xs font-semibold">{t.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Overlay image upload */}
              <div>
                <label className="text-sm font-semibold mb-2 block">Custom Image Overlay</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleOverlayUpload}
                  className="text-sm text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-border file:text-xs file:font-semibold file:bg-card hover:file:bg-accent cursor-pointer"
                  data-testid="input-overlay-image"
                />
                {overlayImageSrc && (
                  <div className="mt-2 space-y-2">
                    <div className="text-xs text-muted-foreground">Image position</div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="text-xs mb-1">X: {Math.round(settings.overlayX * 100)}%</div>
                        <Slider min={0} max={100} value={[settings.overlayX * 100]}
                          onValueChange={([v]) => setSettings(s => ({ ...s, overlayX: v / 100 }))} />
                      </div>
                      <div>
                        <div className="text-xs mb-1">Y: {Math.round(settings.overlayY * 100)}%</div>
                        <Slider min={0} max={100} value={[settings.overlayY * 100]}
                          onValueChange={([v]) => setSettings(s => ({ ...s, overlayY: v / 100 }))} />
                      </div>
                    </div>
                    <div>
                      <div className="text-xs mb-1">Scale: {settings.overlayScale.toFixed(1)}x</div>
                      <Slider min={5} max={30} value={[settings.overlayScale * 10]}
                        onValueChange={([v]) => setSettings(s => ({ ...s, overlayScale: v / 10 }))} />
                    </div>
                  </div>
                )}
              </div>

              <Button className="w-full font-semibold" onClick={() => { setStep("preview"); setCurrentFrame(0); }} data-testid="button-go-preview">
                Preview & Export
              </Button>
            </div>

            {/* Live preview */}
            <div className="flex flex-col items-center gap-4 sticky top-20">
              <div className="text-sm font-semibold text-muted-foreground">Live Preview</div>
              {livePreviewCanvas}
              {playbackControls(true)}
            </div>
          </div>
        )}

        {/* STEP 6: PREVIEW & EXPORT */}
        {step === "preview" && chartData && (
          <div className="space-y-6" data-testid="step-preview">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold">Preview & Export</h2>
                <p className="text-muted-foreground mt-0.5">{chartData.topic}</p>
              </div>
              <Button variant="outline" onClick={() => setStep("style")} data-testid="button-back-style">Back to Style</Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 flex flex-col items-center gap-4">
                {livePreviewCanvas}
                {playbackControls(false)}
                <Slider
                  min={0} max={totalFrames - 1} step={1} value={[Math.round(currentFrame)]}
                  onValueChange={([v]) => { setCurrentFrame(v); setIsPlaying(false); }}
                  className="w-full max-w-[640px]"
                  data-testid="slider-scrubber"
                />
              </div>

              <div className="space-y-4">
                <div className="bg-card border rounded-2xl p-5 space-y-4">
                  <h3 className="font-bold">Export Video</h3>
                  <div className="space-y-2 text-sm">
                    {[
                      ["Format", settings.format],
                      ["Duration", `${durationSecs}s`],
                      ["FPS", "30 fps"],
                      ["Resolution", settings.format === "16:9" ? "1280×720" : "720×1280"],
                      ["Theme", THEME_LABELS[settings.backgroundStyle]?.label ?? settings.backgroundStyle],
                      ["Font", FONT_OPTIONS.find(f => f.id === settings.fontStyle)?.label ?? settings.fontStyle],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between">
                        <span className="text-muted-foreground">{k}</span>
                        <span className="font-medium">{v}</span>
                      </div>
                    ))}
                  </div>
                  <VideoExporter
                    snapshots={chartData.snapshots}
                    unit={chartData.unit}
                    topic={chartData.topic}
                    dataSource={chartData.dataSource}
                    settings={{ ...settings, overlayImageSrc }}
                    totalFrames={totalFrames}
                    overlayImageSrc={overlayImageSrc}
                  />
                </div>

                <div className="bg-card border rounded-2xl p-5 space-y-3">
                  <h3 className="font-bold">Video Info</h3>
                  <div className="space-y-2 text-sm">
                    <div>
                      <span className="text-muted-foreground">Topic</span>
                      <p className="font-medium mt-0.5">{chartData.topic}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Unit</span>
                      <p className="font-medium mt-0.5">{chartData.unit}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Data source</span>
                      <p className="font-medium mt-0.5">{chartData.dataSource}</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Time span</span>
                      <p className="font-medium mt-0.5">{chartData.snapshots[0]?.year} – {chartData.snapshots[chartData.snapshots.length - 1]?.year}</p>
                    </div>
                  </div>
                </div>

                <Button variant="outline" className="w-full" onClick={() => {
                  setStep("input"); setTopic(""); setAnalysis(null); setChartData(null);
                  setSuggestions(null); setCurrentFrame(0); setIsPlaying(false);
                  setOverlayImageSrc(undefined); setSelectedDecorations(new Set());
                }} data-testid="button-new-video">
                  Create New Video
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
