import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";

const VALID_MATERIALS = [
  "wood",
  "steel",
  "ceramic",
  "clay",
  "bronze",
  "crystal",
  "stone",
  "silicone",
] as const;

type MaterialPresetId = (typeof VALID_MATERIALS)[number];

interface MaterializeRequestBody {
  imageDataUrl?: string;
  preferredMaterial?: string;
  strokeCount?: number;
  closedLoopCount?: number;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured. Add your Gemini API key in Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function isValidHex(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "6mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/materialize", async (req, res) => {
    try {
      const body = (req.body ?? {}) as MaterializeRequestBody;
      if (!body.imageDataUrl || typeof body.imageDataUrl !== "string") {
        res.status(400).json({ error: "Missing sketch image data." });
        return;
      }

      const parsed = parseDataUrl(body.imageDataUrl);
      if (!parsed) {
        res.status(400).json({ error: "Invalid image data URL format." });
        return;
      }

      const ai = getGeminiClient();

      const preferredHint =
        body.preferredMaterial &&
        body.preferredMaterial !== "auto" &&
        VALID_MATERIALS.includes(body.preferredMaterial as MaterialPresetId)
          ? `The user explicitly requested the "${body.preferredMaterial}" material finish, so honor that material category while tailoring the title, colors, surface finish, and physics weights to what is drawn.`
          : `Choose the most believable real-world physical material from: wood, steel, ceramic, clay, bronze, crystal, stone, silicone.`;

      const promptText = [
        "Analyze this hand-drawn AR sketch on a dark studio canvas.",
        `Stroke count: ${Number(body.strokeCount ?? 1)}, enclosed shapes: ${Number(body.closedLoopCount ?? 0)}.`,
        preferredHint,
        "Identify what physical object the sketch most resembles (or give an evocative sculptural object title if abstract).",
        "Write BOTH 'title' (2-4 words) and 'summary' (one concise sentence) in natural, fluent Persian (Farsi).",
        "Prescribe physically accurate PBR surface parameters (baseColor, secondaryColor for grain/veins/patina, accentColor for beveled trim, roughness 0.06-0.95, metalness 0.0-0.96, clearcoat 0.0-1.0) and rigid-body physics properties (massKg 0.15-4.5, bounciness 0.18-0.88, friction 0.12-0.88).",
        "Keep colors rich, natural, and lifelike (avoid garish neon).",
      ].join(" ");

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsed.mimeType,
                data: parsed.data,
              },
            },
            { text: promptText },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: {
                type: Type.STRING,
                description: "Short 2-4 word object name in Persian (Farsi), e.g. 'سپر چوب بلوط'.",
              },
              material: {
                type: Type.STRING,
                description:
                  "Exactly one of: wood, steel, ceramic, clay, bronze, crystal, stone, silicone.",
              },
              baseColor: {
                type: Type.STRING,
                description: "Primary surface hex color (#RRGGBB).",
              },
              secondaryColor: {
                type: Type.STRING,
                description: "Secondary grain/vein/patina hex color (#RRGGBB).",
              },
              accentColor: {
                type: Type.STRING,
                description: "Embossed detail/trim hex color (#RRGGBB).",
              },
              roughness: {
                type: Type.NUMBER,
                description: "PBR roughness between 0.06 and 0.95.",
              },
              metalness: {
                type: Type.NUMBER,
                description: "PBR metalness between 0.0 and 0.96.",
              },
              clearcoat: {
                type: Type.NUMBER,
                description: "PBR clearcoat between 0.0 and 1.0.",
              },
              massKg: {
                type: Type.NUMBER,
                description: "Physical mass in kilograms between 0.15 and 4.5.",
              },
              bounciness: {
                type: Type.NUMBER,
                description: "Restitution coefficient between 0.18 and 0.88.",
              },
              friction: {
                type: Type.NUMBER,
                description: "Surface friction between 0.12 and 0.88.",
              },
              summary: {
                type: Type.STRING,
                description: "One concise sentence in Persian (Farsi) describing the object and its material feel.",
              },
            },
            required: [
              "title",
              "material",
              "baseColor",
              "secondaryColor",
              "accentColor",
              "roughness",
              "metalness",
              "clearcoat",
              "massKg",
              "bounciness",
              "friction",
              "summary",
            ],
          },
        },
      });

      const rawText = (response.text ?? "").trim();
      if (!rawText) {
        res.status(502).json({ error: "پاسخی از سرویس هوش مصنوعی دریافت نشد." });
        return;
      }

      const parsedJson = JSON.parse(rawText) as Record<string, unknown>;
      const rawMaterial = String(parsedJson.material ?? "clay").toLowerCase();
      const material: MaterialPresetId = VALID_MATERIALS.includes(
        rawMaterial as MaterialPresetId
      )
        ? (rawMaterial as MaterialPresetId)
        : "clay";

      const result = {
        title: String(parsedJson.title || "مجسمه دست‌ساز").slice(0, 48),
        material,
        baseColor: isValidHex(String(parsedJson.baseColor))
          ? String(parsedJson.baseColor)
          : "#b47b48",
        secondaryColor: isValidHex(String(parsedJson.secondaryColor))
          ? String(parsedJson.secondaryColor)
          : "#6f4422",
        accentColor: isValidHex(String(parsedJson.accentColor))
          ? String(parsedJson.accentColor)
          : "#d8a878",
        roughness: clamp(Number(parsedJson.roughness ?? 0.5), 0.06, 0.95),
        metalness: clamp(Number(parsedJson.metalness ?? 0.05), 0.0, 0.96),
        clearcoat: clamp(Number(parsedJson.clearcoat ?? 0.2), 0.0, 1.0),
        massKg: clamp(Number(parsedJson.massKg ?? 0.8), 0.15, 4.5),
        bounciness: clamp(Number(parsedJson.bounciness ?? 0.45), 0.18, 0.88),
        friction: clamp(Number(parsedJson.friction ?? 0.45), 0.12, 0.88),
        summary: String(
          parsedJson.summary || "با بافت سطحی واقعی و جرم فیزیکی سه‌بعدی بازسازی شد."
        ).slice(0, 160),
      };

      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to materialize drawing.";
      const lower = message.toLowerCase();
      const status =
        lower.includes("api_key") || lower.includes("permission")
          ? 403
          : lower.includes("resource_exhausted") || lower.includes("429")
          ? 429
          : 500;
      res.status(status).json({ error: message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distPath, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build artifacts not found.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Kinetic Sketch AR server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
