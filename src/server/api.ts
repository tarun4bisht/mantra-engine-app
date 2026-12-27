import type { Express, Request, Response } from "express";
import { z } from "zod";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { chooseModel, fallbackModel, streamGemini, streamOpenAI } from "./ai-router.js";
import type { ChatMessage, RoutingStrategy } from "../types.js";

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().min(1),
  })),
  systemPrompt: z.string().optional().default("You are a helpful AI assistant."),
  strategy: z.enum(["auto", "gemini", "openai", "gemini-first", "openai-first"]).default("auto"),
  geminiModel: z.string().optional().default("gemini-1.5-flash"),
  openaiModel: z.string().optional().default("gpt-4o-mini"),
});

export function registerApiRoutes(app: Express) {
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    });
  });

  app.post("/api/chat/stream", async (req: Request, res: Response) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.flatten() });
      return;
    }

    const { messages, systemPrompt, strategy, geminiModel, openaiModel } = parsed.data;
    const query = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
    const primary = chooseModel(strategy as RoutingStrategy, query);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    let modelUsed = primary;

    try {
      const stream = (model: "gemini" | "openai") =>
        model === "gemini"
          ? streamGemini(messages as ChatMessage[], systemPrompt, geminiModel, (text) => send("chunk", { text }))
          : streamOpenAI(messages as ChatMessage[], systemPrompt, openaiModel, (text) => send("chunk", { text }));

      send("model", { model: primary });
      await stream(primary);
    } catch (error) {
      const fallback = fallbackModel(strategy as RoutingStrategy, primary);
      if (fallback) {
        modelUsed = fallback;
        send("model", { model: fallback, fallback: true });
        try {
          await (fallback === "gemini"
            ? streamGemini(messages as ChatMessage[], systemPrompt, geminiModel, (text) => send("chunk", { text }))
            : streamOpenAI(messages as ChatMessage[], systemPrompt, openaiModel, (text) => send("chunk", { text })));
        } catch (fallbackError) {
          send("error", { message: fallbackError instanceof Error ? fallbackError.message : "AI request failed" });
        }
      } else {
        send("error", { message: error instanceof Error ? error.message : "AI request failed" });
      }
    }
    send("done", { model: modelUsed });
    res.end();
  });

  app.post("/api/image/generate", async (req: Request, res: Response) => {
    const parsed = z.object({ prompt: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: "Prompt is required" });
      return;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({ success: false, error: "GEMINI_API_KEY is missing" });
      return;
    }
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
      const result = await model.generateContent(`Create a detailed visual description for: ${parsed.data.prompt}`);
      res.json({ success: true, data: { prompt: parsed.data.prompt, description: result.response.text(), model: "gemini" } });
    } catch (error) {
      res.status(502).json({ success: false, error: error instanceof Error ? error.message : "Image generation failed" });
    }
  });
}
