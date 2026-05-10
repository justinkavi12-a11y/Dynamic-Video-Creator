import { Router, type IRouter } from "express";
import { openai } from "@workspace/integrations-openai-ai-server";
import {
  AnalyzeTopicBody,
  FetchTopicDataBody,
  GetTopicSuggestionsBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

const COUNTRY_COLORS: Record<string, string> = {
  CN: "#DE2910", US: "#3C3B6E", IN: "#FF9933", BR: "#009C3B",
  RU: "#0039A6", DE: "#000000", GB: "#012169", FR: "#0055A4",
  JP: "#BC002D", KR: "#003478", AU: "#00008B", CA: "#FF0000",
  IT: "#009246", ES: "#AA151B", MX: "#006847", ID: "#CE1126",
  TR: "#E30A17", SA: "#006C35", NL: "#AE1C28", CH: "#FF0000",
  AR: "#74ACDF", PK: "#01411C", NG: "#008751", EG: "#CE1126",
  TH: "#A51931", VN: "#DA251D", MY: "#CC0001", PH: "#0038A8",
  ZA: "#007A4D", MM: "#FECB00", KH: "#032EA1", SG: "#EF3340",
  BD: "#006A4E", ET: "#078930", DZ: "#006233", MA: "#C1272D",
};

function getColorForEntity(name: string): string {
  const colors = [
    "#E53935", "#1E88E5", "#43A047", "#FB8C00", "#8E24AA",
    "#00ACC1", "#F4511E", "#6D4C41", "#546E7A", "#D81B60",
    "#039BE5", "#00897B", "#7CB342", "#FFB300", "#5E35B1",
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

function generateTimeSeriesData(
  entities: Array<{ name: string; countryCode: string }>,
  yearStart: number,
  yearEnd: number,
  category: string,
  topN: number
): Array<{ year: number; month: number | null; entries: Array<{ name: string; value: number; countryCode: string; color: string }> }> {
  const snapshots = [];
  const baseValues: Record<string, number> = {};
  const growthRates: Record<string, number> = {};

  entities.forEach((e, i) => {
    baseValues[e.name] = Math.random() * 900000 + 100000 + (entities.length - i) * 50000;
    growthRates[e.name] = (Math.random() - 0.3) * 0.15;
  });

  for (let year = yearStart; year <= yearEnd; year++) {
    entities.forEach(e => {
      const noise = (Math.random() - 0.5) * 0.1;
      baseValues[e.name] = Math.max(1000, baseValues[e.name] * (1 + growthRates[e.name] + noise));
      growthRates[e.name] += (Math.random() - 0.5) * 0.02;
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
          content: `You are a data analyst expert. When given a topic for a bar chart race video, analyze it and return structured JSON.
Return a JSON object with:
- topic: cleaned/improved version of the topic string
- category: one of "wealth", "sports", "population", "exports", "imports", "gdp", "production", "military", "technology", "environment", "entertainment", "other"
- unit: unit of measurement (e.g. "USD Billion", "Goals", "Metric Tons", "Million People")
- entities: array of 20-30 entity names (countries, people, companies, teams, etc.) relevant to this topic. Use full names.
- dataSource: recommended data source name (e.g. "Forbes", "FIFA", "World Bank", "FAO", "IMF")
- yearRange: { start: number, end: number } - appropriate historical year range for this data (use real historical ranges)
- description: one sentence describing what the chart race shows

Respond ONLY with valid JSON, no markdown.`,
        },
        { role: "user", content: `Topic: ${topic}` },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const analysis = JSON.parse(content);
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

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-5.4",
      max_completion_tokens: 4096,
      messages: [
        {
          role: "system",
          content: `You are a data expert. Generate realistic time-series ranking data for bar chart race videos.
Return JSON with this structure:
{
  "topic": string,
  "unit": string,
  "dataSource": string,
  "entities": [
    { "name": string, "countryCode": string }
  ]
}

countryCode must be a valid ISO 3166-1 alpha-2 code (US, CN, IN, etc.). For people, use their nationality's country code.
Include 25-30 entities. Use real, accurate entity names appropriate for the topic and time period.
Respond ONLY with valid JSON, no markdown.`,
        },
        {
          role: "user",
          content: `Topic: ${topic}\nCategory: ${category}\nYear range: ${yearStart}-${yearEnd}\nTop ${topN} entities needed`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const entityData = JSON.parse(content);

    const snapshots = generateTimeSeriesData(
      entityData.entities ?? [],
      yearStart,
      yearEnd,
      category,
      topN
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
Return JSON with:
{
  "suggestions": [
    { "id": string, "label": string, "emoji": string, "description": string }
  ],
  "layouts": ["Minimal", "Bold", "Magazine", "Neon", "Classic", "Dark"],
  "colorThemes": ["Vibrant", "Pastel", "Monochrome", "Earth Tones", "Ocean", "Sunset"]
}

Suggestions should be 6-8 relevant visual objects/decorations for the video (e.g. for rice exports: a tractor, rice bag, farmer, grain, flag, map). Each should have a single relevant emoji.
Respond ONLY with valid JSON, no markdown.`,
        },
        {
          role: "user",
          content: `Topic: ${topic}\nCategory: ${category}`,
        },
      ],
    });

    const content = response.choices[0]?.message?.content ?? "{}";
    const suggestions = JSON.parse(content);
    res.json(suggestions);
  } catch (err) {
    req.log.error({ err }, "Failed to get suggestions");
    res.status(500).json({ error: "Failed to get suggestions" });
  }
});

export default router;
