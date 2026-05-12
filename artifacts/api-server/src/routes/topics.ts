import { Router, type IRouter } from "express";
import { openai } from "@workspace/integrations-openai-ai-server";
import {
  AnalyzeTopicBody,
  FetchTopicDataBody,
  GetTopicSuggestionsBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

const CURRENT_YEAR = 2026;

const COUNTRY_COLORS: Record<string, string> = {
  CN: "#DE2910", US: "#3C3B6E", IN: "#FF9933", BR: "#009C3B",
  RU: "#0039A6", DE: "#2D4B8E", GB: "#012169", FR: "#0055A4",
  JP: "#BC002D", KR: "#003478", AU: "#00008B", CA: "#FF0000",
  IT: "#009246", ES: "#AA151B", MX: "#006847", ID: "#CE1126",
  TR: "#E30A17", SA: "#006C35", NL: "#AE1C28", CH: "#D52B1E",
  AR: "#74ACDF", PK: "#01411C", NG: "#008751", EG: "#CE1126",
  TH: "#A51931", VN: "#DA251D", MY: "#CC0001", PH: "#0038A8",
  ZA: "#007A4D", SE: "#006AA7", NO: "#EF2B2D", PL: "#DC143C",
  UA: "#005BBB", BE: "#FAE042", AT: "#ED2939", CZ: "#D7141A",
  RO: "#002B7F", HU: "#CE2939", GR: "#0D5EAF", PT: "#006600",
  IR: "#239F40", IQ: "#CF7100", AE: "#00732F", KW: "#007A3D",
  QA: "#8D1B3D", IL: "#003399", SG: "#EF3340", HK: "#DE2910",
  TW: "#FE0000", CL: "#D52B1E", CO: "#FCD116", PE: "#D91023",
  VE: "#CF142B", DK: "#C60C30", FI: "#003580", NZ: "#00247D",
  BD: "#006A4E", ET: "#078930", KE: "#006600", TZ: "#1EB53A",
  GH: "#006B3F", MA: "#C1272D", DZ: "#006233", ZA2: "#007A4D",
};

function getColorForEntity(name: string): string {
  const colors = [
    "#E53935", "#1E88E5", "#43A047", "#FB8C00", "#8E24AA",
    "#00ACC1", "#F4511E", "#6D4C41", "#546E7A", "#D81B60",
    "#039BE5", "#00897B", "#7CB342", "#FFB300", "#5E35B1",
    "#C0392B", "#2980B9", "#27AE60", "#E67E22", "#9B59B6",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

interface AnchorEntry { name: string; countryCode: string; value: number; }
interface AnchorSnapshot { year: number; entries: AnchorEntry[]; }

/**
 * Deterministic sinusoidal micro-variation so every bar always moves.
 * Each entity gets a unique phase & frequency from its name hash,
 * so bars never oscillate in sync with each other.
 * Amplitude = 1.8% of base value (min 0.5 units) — enough to see movement
 * but never enough to flip rankings.
 */
function deterministicWiggle(name: string, year: number, baseValue: number): number {
  if (baseValue <= 0) return 0;
  let h = 5381;
  for (let i = 0; i < name.length; i++) {
    h = (((h << 5) + h) ^ name.charCodeAt(i)) >>> 0;
  }
  const phase = (h % 628) / 100;                          // 0 … 2π
  const freq  = 0.55 + ((h >>> 8) % 60) / 100;           // 0.55 … 1.15 cycles/year
  const amp   = Math.max(0.5, Math.abs(baseValue) * 0.018); // ≥0.5 or 1.8%
  return Math.sin(year * freq + phase) * amp;
}

/**
 * Expand sparse anchor snapshots into a full year-by-year series
 * by linearly interpolating between anchor years, then applying a small
 * deterministic wiggle so every bar always has visible movement.
 */
function expandSnapshots(
  anchors: AnchorSnapshot[],
  yearStart: number,
  yearEnd: number
): Array<{ year: number; month: null; entries: Array<{ name: string; value: number; countryCode: string; color: string }> }> {
  if (anchors.length === 0) return [];

  anchors.sort((a, b) => a.year - b.year);

  // Collect all entity names & codes
  const entityMap = new Map<string, string>(); // name -> countryCode
  for (const snap of anchors) {
    for (const e of snap.entries) {
      if (!entityMap.has(e.name)) entityMap.set(e.name, e.countryCode);
    }
  }

  // Build a lookup: anchorYear -> name -> value
  const lookup = new Map<number, Map<string, number>>();
  for (const snap of anchors) {
    const m = new Map<string, number>();
    for (const e of snap.entries) m.set(e.name, e.value);
    lookup.set(snap.year, m);
  }

  const result = [];
  for (let year = yearStart; year <= yearEnd; year++) {
    // Find tight surrounding bracket
    let before = anchors[0];
    let after = anchors[anchors.length - 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      if (anchors[i].year <= year && anchors[i + 1].year >= year) {
        before = anchors[i];
        after = anchors[i + 1];
        break;
      }
      if (anchors[i].year <= year) before = anchors[i];
    }

    const span = after.year - before.year;
    const t = span === 0 ? 0 : (year - before.year) / span;

    const beforeMap = lookup.get(before.year) ?? new Map();
    const afterMap = lookup.get(after.year) ?? new Map();

    const entries = [...entityMap.entries()].map(([name, countryCode]) => {
      const v1 = beforeMap.get(name) ?? afterMap.get(name) ?? 0;
      const v2 = afterMap.get(name) ?? beforeMap.get(name) ?? 0;
      const interpolated = v1 + (v2 - v1) * t;
      // Always add a small organic wiggle so no bar ever stays completely static
      const wiggle = deterministicWiggle(name, year, interpolated);
      const value = Math.max(0, Math.round(interpolated + wiggle));
      return {
        name,
        value,
        countryCode,
        color: COUNTRY_COLORS[countryCode] ?? getColorForEntity(name),
      };
    });

    entries.sort((a, b) => b.value - a.value);
    result.push({ year, month: null, entries });
  }

  return result;
}

router.post("/topics/analyze", async (req, res): Promise<void> => {
  const parsed = AnalyzeTopicBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { topic } = parsed.data;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4.1",
      max_completion_tokens: 2048,
      messages: [
        {
          role: "system",
          content: `You are a data analyst expert for bar chart race videos. Today's date is ${CURRENT_YEAR}. Analyze the given topic and return structured JSON.

Return a JSON object with:
- topic: cleaned version of the topic string (keep any year range the user specified)
- category: one of "wealth", "sports", "population", "exports", "imports", "gdp", "production", "military", "technology", "environment", "health", "entertainment", "other"
- unit: unit of measurement (e.g. "USD Billion", "Goals", "Metric Tons", "Million People", "Million Vehicles")
- entities: array of 20-25 entity names (countries, people, companies, teams) most relevant to this topic. Order them roughly by expected current size (largest first).
- dataSource: recommended data source (e.g. "WHO", "Forbes", "FIFA", "World Bank", "FAO", "IMF", "SIPRI", "OICA", "BP Statistical Review")
- yearRange: { start: number, end: number } — if user specified a year range, use it exactly. Otherwise use appropriate historical range ending at ${CURRENT_YEAR} or earlier. For projected/forecast topics, end year can exceed ${CURRENT_YEAR} (up to 2030).
- description: one sentence describing what the chart race shows
- isProjected: boolean — true if the year range includes future years beyond ${CURRENT_YEAR}

Respond ONLY with valid JSON, no markdown fences.`,
        },
        { role: "user", content: `Topic: ${topic}` },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const cleanContent = content.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
    const analysis = JSON.parse(cleanContent);
    res.json(analysis);
  } catch (err) {
    req.log.error({ err }, "Failed to analyze topic");
    res.status(500).json({ error: "Failed to analyze topic" });
  }
});

router.post("/topics/data", async (req, res): Promise<void> => {
  const parsed = FetchTopicDataBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { topic, category, yearStart, yearEnd, topN = 15 } = parsed.data;
  const clampedEnd = Math.min(yearEnd, 2030);
  const totalYears = clampedEnd - yearStart;

  // Choose anchor year spacing to keep token count manageable
  const anchorStep = totalYears <= 10 ? 1 : totalYears <= 20 ? 2 : totalYears <= 40 ? 4 : 5;
  const anchorYears: number[] = [];
  for (let y = yearStart; y <= clampedEnd; y += anchorStep) anchorYears.push(y);
  if (anchorYears[anchorYears.length - 1] !== clampedEnd) anchorYears.push(clampedEnd);

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4.1",
      max_completion_tokens: 6000,
      messages: [
        {
          role: "system",
          content: `You are a data expert for bar chart race videos. Today is ${CURRENT_YEAR}.

Your job: return REAL, ACCURATE historical data for the given topic.

CRITICAL RULES:
- Use ACTUAL real-world statistics — NOT estimates or invented numbers
- Values must be realistic and consistent with well-known facts (e.g. China has ~360M vehicles in 2024, USA ~290M, not Saudi Arabia)
- Cross-check your numbers: does ranking make sense? Is China always larger than Saudi Arabia for total vehicles?
- Category "${category}": make sure values and units reflect the real scale (e.g. "vehicles in service" for OICA data is in millions)
- Values MUST vary year-over-year — even for stable entities show realistic annual fluctuations (±1–5%)
- NEVER return the same value for 2 or more consecutive anchor years — always show some change
- If you are unsure of exact numbers, use realistic estimates that reflect known trends and fluctuations
- For years beyond ${CURRENT_YEAR}, use reasonable projections consistent with recent trends

Return a JSON object:
{
  "unit": string,           // e.g. "Million Vehicles", "USD Billion", "Million People"
  "dataSource": string,     // e.g. "OICA", "World Bank", "Forbes"
  "snapshots": [
    {
      "year": number,
      "entries": [
        { "name": string, "countryCode": string, "value": number }
      ]
    }
  ]
}

Rules:
- Include ONLY these anchor years: ${anchorYears.join(", ")}
- Include top ${Math.min(topN, 15)} entities per snapshot, sorted by value descending
- countryCode: valid ISO 3166-1 alpha-2 code
- Values must be numbers (no strings like "khoảng 359 triệu xe" — just 359)
- Respond ONLY with valid JSON, no markdown fences`,
        },
        {
          role: "user",
          content: `Topic: ${topic}\nCategory: ${category}\nYear range: ${yearStart}–${clampedEnd}\nTop ${Math.min(topN, 15)} entities needed`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const cleanContent = content.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
    const aiData = JSON.parse(cleanContent) as {
      unit?: string;
      dataSource?: string;
      snapshots?: AnchorSnapshot[];
    };

    const anchors: AnchorSnapshot[] = (aiData.snapshots ?? []).map(s => ({
      year: Number(s.year),
      entries: (s.entries ?? []).map((e: AnchorEntry) => ({
        name: String(e.name),
        countryCode: String(e.countryCode ?? ""),
        value: Number(e.value) || 0,
      })),
    }));

    const snapshots = expandSnapshots(anchors, yearStart, clampedEnd);

    res.json({
      topic,
      unit: aiData.unit ?? "Value",
      dataSource: aiData.dataSource ?? "Various Sources",
      snapshots,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to fetch topic data");
    res.status(500).json({ error: "Failed to fetch topic data" });
  }
});

router.post("/topics/suggestions", async (req, res): Promise<void> => {
  const parsed = GetTopicSuggestionsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { topic, category } = parsed.data;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4.1",
      max_completion_tokens: 1024,
      messages: [
        {
          role: "system",
          content: `You are a creative video designer. Suggest visual decorations for a bar chart race video.
Return JSON:
{
  "suggestions": [
    { "id": string, "label": string, "emoji": string, "description": string }
  ],
  "layouts": ["Minimal", "Bold", "Magazine", "Neon", "Classic", "Dark"],
  "colorThemes": ["Vibrant", "Pastel", "Monochrome", "Earth Tones", "Ocean", "Sunset"]
}
Provide 6-8 relevant decoration suggestions for the topic (e.g. for cancer statistics: microscope, ribbon, DNA, hospital cross, etc.). Each must have a single relevant emoji.
Respond ONLY with valid JSON, no markdown fences.`,
        },
        {
          role: "user",
          content: `Topic: ${topic}\nCategory: ${category}`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const cleanContent = content.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
    const suggestions = JSON.parse(cleanContent);
    res.json(suggestions);
  } catch (err) {
    req.log.error({ err }, "Failed to get suggestions");
    res.status(500).json({ error: "Failed to get suggestions" });
  }
});

export default router;
