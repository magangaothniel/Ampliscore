import { mountFeatures } from "./features";
import { syllabusSlot } from "./quota";
import "./telemetry";
import express, { type Request, type Response } from "express";
import cors from "cors";
import multer from "multer";
import crypto from "node:crypto";
import { BlobServiceClient } from "@azure/storage-blob";
import DocumentIntelligence, {
  getLongRunningPoller,
  isUnexpected,
} from "@azure-rest/ai-document-intelligence";
import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";
import { SYLLABUS_JSON_SCHEMA, SyllabusZodSchema } from "./schema";

const PORT = Number(process.env.PORT || 8080);
const IS_PROD = process.env.NODE_ENV === "production";

const blobService = BlobServiceClient.fromConnectionString(
  process.env.AZURE_STORAGE_CONNECTION_STRING!
);
const containerClient = blobService.getContainerClient(
  process.env.AZURE_STORAGE_CONTAINER || "syllabi"
);

const docIntel = DocumentIntelligence(process.env.AZURE_DOC_INTEL_ENDPOINT!, {
  key: process.env.AZURE_DOC_INTEL_KEY!,
});

const openai = new OpenAI({
  baseURL: "https://aoai-ampliscore-prod.openai.azure.com/openai/v1/",
  apiKey: process.env.AZURE_OPENAI_KEY!,
});
const OPENAI_DEPLOYMENT = "gpt-5-4-mini";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const app = express();
app.use(
  cors({
    origin: IS_PROD
      ? ["https://ampliscore.app", "https://www.ampliscore.app", "http://localhost:3000"]
      : true,
  })
);
app.use(express.json());

async function resolveUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user) return data.user.id;
    return null;
  }
  // Local-only test header (automatically disabled in production)
  if (!IS_PROD && typeof req.headers["x-dev-user-id"] === "string") {
    return req.headers["x-dev-user-id"];
  }
  return null;
}

mountFeatures(app, openai, resolveUserId);

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    service: "ampliscore-azure-api",
    deployment: OPENAI_DEPLOYMENT,
    env: IS_PROD ? "production" : "development",
  });
});

app.post(
  "/v1/syllabus/parse",
  upload.single("file"),
  async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const slot = process.env.SYLLABUS_QUOTA === "true" ? syllabusSlot(req.headers.authorization ?? "") : null;
    let reserved = false;
    try {
      const userId = await resolveUserId(req);
      if (!userId) {
        res.status(401).json({ error: "Unauthorized: valid Supabase JWT required." });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: "Missing syllabus file in multipart field 'file'." });
        return;
      }

      if (!req.file.size || !["application/pdf","image/jpeg","image/png","image/webp"].includes(req.file.mimetype)) {
        res.status(415).json({ error: "Choose a PDF, JPEG, PNG or WebP." });
        return;
      }
      if (slot) {
        const status = await slot("reserve");
        if (status === "upgrade" || status === "busy") {
          res.status(status === "upgrade" ? 402 : 409).json({ error: status });
          return;
        }
        reserved = status === "ok";
      }
      const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      const blobPath = `${userId}/${Date.now()}-${crypto.randomBytes(4).toString("hex")}-${safeName}`;

      // 1. Archive syllabus in private Azure Blob Storage
      const blockBlob = containerClient.getBlockBlobClient(blobPath);
      await blockBlob.uploadData(req.file.buffer, {
        blobHTTPHeaders: { blobContentType: req.file.mimetype },
      });

      // 2. Extract layout + grading tables as Markdown via Document Intelligence (S0)
      const initialResponse = await docIntel
        .path("/documentModels/{modelId}:analyze", "prebuilt-layout")
        .post({
          contentType: "application/json",
          queryParameters: { outputContentFormat: "markdown" },
          body: { base64Source: req.file.buffer.toString("base64") },
        });

      if (isUnexpected(initialResponse)) {
        throw new Error(
          initialResponse.body?.error?.message || "Document Intelligence analyze failed"
        );
      }

      const poller = getLongRunningPoller(docIntel, initialResponse);
      const pollResult = await poller.pollUntilDone();
      const body = pollResult.body as {
        analyzeResult?: {
          content?: string;
          pages?: unknown[];
          tables?: unknown[];
        };
      };

      const markdown = body.analyzeResult?.content?.trim();
      if (!markdown) {
        res.status(422).json({ error: "No readable text found in uploaded syllabus." });
        return;
      }

      // 3. Structure extracted Markdown into strict JSON via Azure OpenAI (gpt-5-4-mini)
      const completion = await openai.chat.completions.create({
        model: OPENAI_DEPLOYMENT,
        max_completion_tokens: 4000,
        response_format: {
          type: "json_schema",
          json_schema: SYLLABUS_JSON_SCHEMA,
        },
        messages: [
          {
            role: "system",
            content:
              "You are an academic syllabus parser for Ampliscore. Extract course metadata, weighted grading categories (ensure weights represent percentages summing near 100 when possible; use drop_lowest=0 if none mentioned), scheduled assignments/exams with ISO YYYY-MM-DD dates when inferable (otherwise null), grading scale thresholds, and concise grading policy notes. Never invent categories or dates not supported by the syllabus.",
          },
          {
            role: "user",
            content: `Parse the following syllabus Markdown:\n\n${markdown.slice(0, 60000)}`,
          },
        ],
      });

      const rawJson = completion.choices[0]?.message?.content;
      if (!rawJson) {
        throw new Error("Azure OpenAI returned an empty response.");
      }

      const syllabus = SyllabusZodSchema.parse(JSON.parse(rawJson));

      if (slot && reserved) {
        if (!["ok","pro"].includes(await slot("commit"))) throw new Error("Reservation expired");
        reserved = false;
      }
      res.json({
        ok: true,
        blobPath,
        stats: {
          pages: body.analyzeResult?.pages?.length ?? 0,
          tables: body.analyzeResult?.tables?.length ?? 0,
          durationMs: Date.now() - startedAt,
          tokens: completion.usage ?? null,
        },
        syllabus,
      });
    } catch {
      res.status(500).json({ error: "Failed to parse syllabus" });
    } finally {
      if (reserved && slot) await slot("release").catch(() => undefined);
    }
  }
);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Ampliscore Azure API listening on http://localhost:${PORT}`);
});
