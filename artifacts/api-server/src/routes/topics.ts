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
  ZA: "#007A4D", MM: "#FECB00", KH: "#032EA1", SG: "#EF3340",
  BD: "#006A4E", ET: "#078930", DZ: "#006233", MA: "#C1272D",
  UA: "#005BBB", PL: "#DC143C", SE: "#006AA7", NO: "#EF2B2D",
  FI: "#003580", DK: "#C60C30", PT: "#006600", GR: "#0D5EAF",
  HU: "#CE2939", RO: "#002B7F", BG: "#00966E", HR: "#FF0000",
  CZ: "#D7141A", SK: "#0B4EA2", SI: "#003DA5", AT: "#ED2939",
  BE: "#FAE042", IR: "#239F40", IQ: "#CF7100", SY: "#CE1126",
  LY: "#000000", TN: "#E70013", DZ2: "#006233", MR: "#006233",
  KW: "#007A3D", BH: "#CE1126", OM: "#DB161B", YE: "#CE1126",
  QA: "#8D1B3D", AE: "#00732F", JO: "#007A3D", LB: "#00A651",
  GH: "#006B3F", KE: "#006600", TZ: "#1EB53A", UG: "#000000",
  ZM: "#198A00", ZW: "#006400", MW: "#000000", MZ: "#009A44",
  AO: "#CC0000", CM: "#007A5E", CI: "#F77F00", SN: "#00853F",
  ML: "#009A00", BF: "#EF2B2D", NE: "#E05206", TD: "#002664",
  SD: "#D21034", SS: "#078930", CF: "#003082", CG: "#009543",
  CD: "#007FFF", GA: "#009E60", GQ: "#3E9A00", ST: "#12AD2B",
  LR: "#BF0A30", SL: "#1EB53A", GN: "#CE1126", GW: "#CE1126",
  CV: "#003893", GM: "#3A7728", TG: "#006A4E", BJ: "#008751",
  VE: "#CF142B", CO: "#FCD116", CL: "#D52B1E", PE: "#D91023",
  BO: "#D52B1E", EC: "#FFD100", PY: "#D52B1E", UY: "#FFFFFF",
  GY: "#009E60", SR: "#377E3F", TT: "#CE1126", JM: "#000000",
  CU: "#002A8F", DO: "#002D62", HT: "#00209F", PA: "#002B7F",
  CR: "#002B7F", NI: "#003F87", HN: "#0073CF", GT: "#4997D0",
  BZ: "#003F87", SV: "#0F47AF", MX2: "#006847",
  NZ: "#00247D", FJ: "#68BFE5", PG: "#000000", SB: "#0120B5",
  VU: "#009543", WS: "#CE1126", TO: "#C10000", KI: "#CE1126",
  MH: "#003087", PW: "#4AADD6", FM: "#75B2DD", NR: "#002B7F",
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

// Seeded random number generator for reproducible data per topic
function seededRng(seed: string): () => number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(31, h) + seed.charCodeAt(i) | 0;
  }
  return function () {
    h ^= h << 13;
    h ^= h >> 17;
    h ^= h << 5;
    return (h >>> 0) / 0xFFFFFFFF;
  };
}

function generateTimeSeriesData(
  entities: Array<{ name: string; countryCode: string }>,
  yearStart: number,
  yearEnd: number,
  category: string,
  topN: number,
  topicSeed: string
): Array<{ year: number; month: number | null; entries: Array<{ name: string; value: number; countryCode: string; color: string }> }> {
  const rng = seededRng(topicSeed);
  const snapshots = [];
  const baseValues: Record<string, number> = {};
  const growthRates: Record<string, number> = {};

  // Scale base values realistically per category
  const baseScale = category === "wealth" ? 5_000_000_000
    : category === "gdp" ? 500_000_000_000
    : category === "population" ? 50_000_000
    : category === "production" || category === "exports" || category === "imports" ? 5_000_000
    : category === "sports" ? 100
    : 1_000_000;

  entities.forEach((e, i) => {
    // Higher-ranked entities start higher — order matters from AI ranking
    const rankBonus = Math.max(0, (entities.length - i - 1) / entities.length);
    baseValues[e.name] = (rng() * 0.5 + 0.3 + rankBonus * 0.8) * baseScale;
    growthRates[e.name] = (rng() - 0.45) * 0.12;
  });

  const isProjected = yearEnd > CURRENT_YEAR;

  for (let year = yearStart; year <= yearEnd; year++) {
    const isProjectedYear = year > CURRENT_YEAR;
    entities.forEach(e => {
      const noise = (rng() - 0.5) * (isProjectedYear ? 0.06 : 0.08);
      baseValues[e.name] = Math.max(baseScale * 0.001, baseValues[e.name] * (1 + growthRates[e.name] + noise));
      // Growth rates evolve slowly
      growthRates[e.name] += (rng() - 0.5) * 0.015;
      growthRates[e.name] = Math.max(-0.15, Math.min(0.25, growthRates[e.name]));
    });

    const entries = entities
      .map(e => ({
        name: e.name,
        value: Math.round(baseValues[e.name]),
        countryCode: e.countryCode,
        color: COUNTRY_COLORS[e.countryCode] ?? getColorForEntity(e.name),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, topN);

    snapshots.push({ year, month: null, entries });
  }

  return snapshots;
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
      model: "gpt-5.4",
      max_completion_tokens: 2048,
      messages: [
        {
          role: "system",
          content: `You are a data analyst expert for bar chart race videos. Today's date is 2026. Analyze the given topic and return structured JSON.

Return a JSON object with:
- topic: cleaned version of the topic string (keep any year range the user specified)
- category: one of "wealth", "sports", "population", "exports", "imports", "gdp", "production", "military", "technology", "environment", "health", "entertainment", "other"
- unit: unit of measurement (e.g. "USD Billion", "Goals", "Metric Tons", "Thousand Cases", "Million People", "GW installed")
- entities: array of 25-30 entity names (countries, people, companies, teams) most relevant to this topic. Order them roughly by expected current size (largest first).
- dataSource: recommended data source (e.g. "WHO", "Forbes", "FIFA", "World Bank", "FAO", "IMF", "SIPRI", "BP Statistical Review")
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
  const clampedEnd = Math.min(yearEnd, 2030); // cap at 2030

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-5.4",
      max_completion_tokens: 4096,
      messages: [
        {
          role: "system",
          content: `You are a data expert for bar chart race videos. Today is 2026.
Return JSON listing the entities for this topic with their ISO country codes.

JSON structure:
{
  "topic": string,
  "unit": string,
  "dataSource": string,
  "entities": [
    { "name": string, "countryCode": string }
  ]
}

Rules:
- Include 25-30 entities ordered from historically largest to smallest
- countryCode: valid ISO 3166-1 alpha-2 code (US, CN, IN, etc.)
- For people/athletes: use nationality country code
- For companies: use headquarter country code
- Use accurate, real entities appropriate for the topic
- If year range extends to ${CURRENT_YEAR} or beyond, include entities that are relevant today
- Respond ONLY with valid JSON, no markdown fences`,
        },
        {
          role: "user",
          content: `Topic: ${topic}\nCategory: ${category}\nYear range: ${yearStart}–${clampedEnd}\nTop ${topN} needed`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const cleanContent = content.replace(/```json\s*/g, "").replace(/```\s*/g, "").trim();
    const entityData = JSON.parse(cleanContent);

    const snapshots = generateTimeSeriesData(
      entityData.entities ?? [],
      yearStart,
      clampedEnd,
      category,
      topN,
      topic + category
    );

    res.json({
      topic: entityData.topic ?? topic,
      unit: entityData.unit ?? "Value",
      dataSource: entityData.dataSource ?? "Various Sources",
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
      model: "gpt-5.4",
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
