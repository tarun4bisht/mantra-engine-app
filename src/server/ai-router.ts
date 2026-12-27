import { GoogleGenerativeAI } from "@google/generative-ai";
import OpenAI from "openai";
import type { ChatMessage, RoutingStrategy } from "../types.js";

const codeSignals = ["code", "debug", "function", "algorithm", "implement", "refactor", "bug", "typescript", "javascript", "python", "api", "database", "sql", "error"];
const visualSignals = ["image", "creative", "story", "poem", "explain", "translate", "design", "write", "art", "photo"];

export function detectModel(query: string): "gemini" | "openai" {
  const text = query.toLowerCase();
  const codeScore = codeSignals.filter((signal) => text.includes(signal)).length;
  const visualScore = visualSignals.filter((signal) => text.includes(signal)).length;
  return codeScore >= visualScore ? "openai" : "gemini";
}

export function chooseModel(strategy: RoutingStrategy, query: string): "gemini" | "openai" {
  if (strategy === "gemini") return "gemini";
  if (strategy === "openai") return "openai";
  if (strategy === "auto") return detectModel(query);
  if (strategy === "gemini-first") return "gemini";
  return "openai";
}

export function fallbackModel(strategy: RoutingStrategy, primary: "gemini" | "openai"): "gemini" | "openai" | null {
  if (strategy === "gemini-first") return primary === "gemini" ? "openai" : null;
  if (strategy === "openai-first") return primary === "openai" ? "gemini" : null;
  return null;
}

function openAiMessages(messages: ChatMessage[], systemPrompt: string) {
  const history = messages.map((message) => ({ role: message.role, content: message.content }));
  return [{ role: "system" as const, content: systemPrompt }, ...history];
}

export async function streamOpenAI(
  messages: ChatMessage[],
  systemPrompt: string,
  model: string,
  onChunk: (text: string) => void,
) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is missing");
  const client = new OpenAI({ apiKey });
  const stream = await client.chat.completions.create({
    model,
    messages: openAiMessages(messages, systemPrompt),
    stream: true,
  });
  for await (const part of stream) {
    const text = part.choices[0]?.delta?.content;
    if (text) onChunk(text);
  }
}

export async function streamGemini(
  messages: ChatMessage[],
  systemPrompt: string,
  model: string,
  onChunk: (text: string) => void,
) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing");
  const genAI = new GoogleGenerativeAI(apiKey);
  const aiModel = genAI.getGenerativeModel({ model });
  const history = messages.slice(0, -1).map((message) => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }],
  }));
  const latest = `${systemPrompt}\n\n${messages[messages.length - 1]?.content ?? ""}`;
  const chat = aiModel.startChat({ history });
  const result = await chat.sendMessageStream(latest);
  for await (const chunk of result.stream) {
    const text = chunk.text();
    if (text) onChunk(text);
  }
}
