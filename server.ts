import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function getErrorStatus(err: unknown): number {
  if (typeof err === "object" && err !== null && "status" in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status < 600) {
      return status;
    }
  }
  return 500;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", service: "meridian-air-dispatch" });
});

app.post("/api/ai/verify-leg", async (req: Request, res: Response) => {
  try {
    const {
      originIcao,
      originCity,
      destinationIcao,
      destinationCity,
      aircraftModel,
      category,
      rangeNm,
      minRunwayFt,
      flightHours,
      emptyLegPriceUsd,
      standardCharterPriceUsd,
      primaryLegStatus,
    } = req.body ?? {};

    if (!originIcao || !destinationIcao || !aircraftModel) {
      res.status(400).json({ error: "Missing required route or aircraft fields." });
      return;
    }

    const ai = getAiClient();
    const prompt = [
      `Perform an aviation pre-dispatch feasibility & risk verification for this private jet empty leg:`,
      `- Origin: ${originIcao} (${originCity || "Unknown"})`,
      `- Destination: ${destinationIcao} (${destinationCity || "Unknown"})`,
      `- Aircraft: ${aircraftModel} (${category || "Private Jet"})`,
      `- Published Max Range: ${rangeNm ?? "Unknown"} NM`,
      `- Required Min Runway: ${minRunwayFt ?? "Unknown"} ft`,
      `- Estimated Block Time: ${flightHours ?? "Unknown"} hrs`,
      `- Empty Leg Rate: $${emptyLegPriceUsd ?? 0} vs Standard One-Way Charter: $${standardCharterPriceUsd ?? 0}`,
      `- Primary Charter Status: ${primaryLegStatus || "Provisional"}`,
      ``,
      `Evaluate realistic great-circle distance in NM, whether it flies non-stop within published range with IFR fuel reserves, runway length suitability at both ICAO fields, and practical operational risks of this empty-leg status.`,
    ].join("\n");

    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      input: prompt,
      system_instruction:
        "You are a senior commercial aviation flight dispatcher specializing in South Asia (Pakistan PCAA / PAA) and Gulf (GCC) business aviation as well as international charter. Be accurate, realistic, and concise. Mention PCAA landing/overflight permits when foreign or cross-border ICAO codes appear (e.g., OPKC, OPLA, OPIS, OMDW, OMDB, OTHH, OERK). Never fabricate guaranteed slot clearances; clearly note what still requires operator dispatch sign-off.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            feasibilityVerdict: {
              type: "string",
              enum: [
                "Feasible Non-Stop",
                "Technical Fuel Stop Advised",
                "Runway / Slot Advisory",
              ],
            },
            estimatedDistanceNm: { type: "number" },
            rangeMarginPct: { type: "number" },
            originRunwayCheck: { type: "string" },
            destinationRunwayCheck: { type: "string" },
            primaryLegRiskNote: { type: "string" },
            savingsAnalysis: { type: "string" },
            dispatchChecklist: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: [
            "feasibilityVerdict",
            "estimatedDistanceNm",
            "rangeMarginPct",
            "originRunwayCheck",
            "destinationRunwayCheck",
            "primaryLegRiskNote",
            "savingsAnalysis",
            "dispatchChecklist",
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: "Verification engine returned an empty response." });
      return;
    }

    const parsed = JSON.parse(raw);
    res.json(parsed);
  } catch (err) {
    console.error("Verify leg error:", err);
    res.status(getErrorStatus(err)).json({ error: getErrorMessage(err) });
  }
});

app.post("/api/ai/fbo-brief", async (req: Request, res: Response) => {
  try {
    const { originIcao, destinationIcao, aircraftModel } = req.body ?? {};
    if (!originIcao || !destinationIcao) {
      res.status(400).json({ error: "Origin and destination ICAO codes are required." });
      return;
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      input: `Provide a concise operational FBO, runway, and permit brief for private business aviation (${aircraftModel || "business jet"}) flying from ${originIcao} to ${destinationIcao}. Include longest runway lengths, ground handling / FBO providers, customs availability, and civil aviation landing permit requirements (including PCAA permit requirements if either airport is in Pakistan).`,
      tools: [{ type: "google_search" }],
      store: false,
    });

    const sources: Array<{ url: string; title?: string }> = [];
    const seen = new Set<string>();
    for (const step of interaction.steps ?? []) {
      if (step.type === "model_output") {
        for (const block of step.content ?? []) {
          if (block.type === "text") {
            for (const ann of block.annotations ?? []) {
              if (ann.type === "url_citation" && ann.url && !seen.has(ann.url)) {
                seen.add(ann.url);
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        }
      }
    }

    res.json({
      brief: interaction.output_text ?? "",
      sources,
    });
  } catch (err) {
    console.error("FBO brief error:", err);
    res.status(getErrorStatus(err)).json({ error: getErrorMessage(err) });
  }
});

app.post("/api/ai/concierge", async (req: Request, res: Response) => {
  try {
    const { query, legs } = req.body ?? {};
    if (!query || typeof query !== "string") {
      res.status(400).json({ error: "Please enter your route request or flexible travel window." });
      return;
    }

    const safeLegs = Array.isArray(legs) ? legs.slice(0, 25) : [];
    const ai = getAiClient();

    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      input: [
        `Traveler request: "${query}"`,
        ``,
        `Active empty legs on Meridian Air:`,
        JSON.stringify(
          safeLegs.map((leg) => ({
            id: leg.id,
            route: `${leg.originIcao} (${leg.originCity}) -> ${leg.destinationIcao} (${leg.destinationCity})`,
            aircraft: leg.aircraftModel,
            category: leg.category,
            departureIso: leg.departureIso,
            seatsAvailable: leg.seatsAvailable,
            emptyLegPriceUsd: leg.emptyLegPriceUsd,
            primaryLegStatus: leg.primaryLegStatus,
            availabilityStatus: leg.availabilityStatus,
          })),
          null,
          2
        ),
      ].join("\n"),
      system_instruction:
        "You are Meridian Air's private aviation empty-leg concierge. Match the traveler's request against the active empty legs list. Recommend only matching IDs from the provided list, suggest nearby private reliever airports if no exact match exists, and remind travelers when a leg is Provisional vs Locked.",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            recommendedLegIds: {
              type: "array",
              items: { type: "string" },
            },
            conciergeSummary: { type: "string" },
            alternateAirports: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["recommendedLegIds", "conciergeSummary", "alternateAirports"],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: "Concierge returned an empty response." });
      return;
    }
    res.json(JSON.parse(raw));
  } catch (err) {
    console.error("Concierge error:", err);
    res.status(getErrorStatus(err)).json({ error: getErrorMessage(err) });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Meridian Air server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
