import { useEffect, useRef, useState } from "react";
import { Bot, Image, Moon, Send, Sun, Trash2, Zap } from "lucide-react";
import type { ChatMessage, RoutingStrategy } from "../types";

type Conversation = ChatMessage[];

const strategies: { value: RoutingStrategy; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "gemini", label: "Gemini" },
  { value: "openai", label: "OpenAI" },
  { value: "gemini-first", label: "Gemini First" },
  { value: "openai-first", label: "OpenAI First" },
];

export default function App() {
  const [messages, setMessages] = useState<Conversation>(() => {
    try {
      return JSON.parse(localStorage.getItem("mantra-history") ?? "[]");
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [strategy, setStrategy] = useState<RoutingStrategy>("auto");
  const [geminiModel, setGeminiModel] = useState("gemini-1.5-flash");
  const [openaiModel, setOpenaiModel] = useState("gpt-4o-mini");
  const [dark, setDark] = useState(() => localStorage.getItem("mantra-theme") !== "light");
  const [streaming, setStreaming] = useState(false);
  const [modelUsed, setModelUsed] = useState("");
  const [imagePrompt, setImagePrompt] = useState("");
  const [imageResult, setImageResult] = useState("");
  const [imageLoading, setImageLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("mantra-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("mantra-history", JSON.stringify(messages));
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage() {
    const content = input.trim();
    if (!content || streaming) return;
    const history: Conversation = [...messages, { role: "user", content }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);
    setModelUsed("");

    try {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, systemPrompt: "You are a helpful, concise AI assistant.", strategy, geminiModel, openaiModel }),
      });
      if (!response.ok || !response.body) throw new Error(`Request failed (${response.status})`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const eventLine = part.split("\n").find((line) => line.startsWith("event:"));
          const dataLine = part.split("\n").find((line) => line.startsWith("data:"));
          if (!eventLine || !dataLine) continue;
          const event = eventLine.slice(6).trim();
          const data = JSON.parse(dataLine.slice(5));
          if (event === "model") setModelUsed(data.model);
          if (event === "chunk") {
            setMessages((current) => {
              const updated = [...current];
              const last = updated.length - 1;
              updated[last] = { ...updated[last], content: updated[last].content + data.text };
              return updated;
            });
          }
          if (event === "error") {
            setMessages((current) => {
              const updated = [...current];
              updated[updated.length - 1] = { role: "assistant", content: `Error: ${data.message}` };
              return updated;
            });
          }
        }
        if (done) break;
      }
    } catch (error) {
      setMessages((current) => {
        const updated = [...current];
        updated[updated.length - 1] = { role: "assistant", content: `Error: ${error instanceof Error ? error.message : "Request failed"}` };
        return updated;
      });
    } finally {
      setStreaming(false);
    }
  }

  async function generateImage() {
    if (!imagePrompt.trim() || imageLoading) return;
    setImageLoading(true);
    setImageResult("");
    try {
      const response = await fetch("/api/image/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: imagePrompt }),
      });
      const result = await response.json();
      setImageResult(result.success ? result.data.description : `Error: ${result.error}`);
    } catch (error) {
      setImageResult(error instanceof Error ? error.message : "Image request failed");
    } finally {
      setImageLoading(false);
    }
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><Zap size={20} /><span>Mantra</span></div>
        <button className="clear-button" onClick={() => setMessages([])}><Trash2 size={15} /> Clear chat</button>
        <div className="sidebar-section">
          <label>Routing strategy</label>
          <select value={strategy} onChange={(event) => setStrategy(event.target.value as RoutingStrategy)}>
            {strategies.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </div>
        <div className="sidebar-section">
          <label>Gemini model</label>
          <input value={geminiModel} onChange={(event) => setGeminiModel(event.target.value)} />
          <label>OpenAI model</label>
          <input value={openaiModel} onChange={(event) => setOpenaiModel(event.target.value)} />
        </div>
        <button className="theme-button" onClick={() => setDark((value) => !value)}>
          {dark ? <Sun size={16} /> : <Moon size={16} />} {dark ? "Light mode" : "Dark mode"}
        </button>
      </aside>

      <section className="chat-panel">
        <header>
          <div>
            <h1>Mantra Engine</h1>
            <p>{modelUsed ? `Current model: ${modelUsed}` : "Hybrid AI chat"}</p>
          </div>
          <Bot size={24} />
        </header>

        <div className="messages">
          {messages.length === 0 && (
            <div className="empty-state">
              <div className="empty-icon"><Bot size={28} /></div>
              <h2>How can I help?</h2>
              <p>Ask for code, explanations, creative writing, or image prompts.</p>
            </div>
          )}
          {messages.map((message, index) => (
            <article key={index} className={`message ${message.role}`}>
              <div className="avatar">{message.role === "user" ? "Y" : <Bot size={16} />}</div>
              <div className="bubble">{message.content || (streaming ? "Thinking…" : "")}</div>
            </article>
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="composer">
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void sendMessage();
              }
            }}
            placeholder="Message Mantra..."
            rows={1}
          />
          <button onClick={() => void sendMessage()} disabled={streaming || !input.trim()} aria-label="Send">
            <Send size={18} />
          </button>
        </div>
      </section>

      <aside className="tools-panel">
        <div className="tools-title"><Image size={18} /> Image Studio</div>
        <textarea
          value={imagePrompt}
          onChange={(event) => setImagePrompt(event.target.value)}
          placeholder="Describe an image..."
          rows={5}
        />
        <button className="generate-button" onClick={() => void generateImage()} disabled={imageLoading}>
          {imageLoading ? "Generating…" : "Generate"}
        </button>
        {imageResult && <div className="image-result">{imageResult}</div>}
      </aside>
    </main>
  );
}
