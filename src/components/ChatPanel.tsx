"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  CircleHelp,
  Command,
  LoaderCircle,
  MessageCircle,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import type { MapEditResponse } from "@/types/map";

interface ChatMessage {
  role: "assistant" | "user";
  text: string;
  status?: "success" | "error";
}

interface ChatPanelProps {
  locked: boolean;
  onApplyCommand: (response: MapEditResponse) => string | null;
}

const suggestions = [
  "Rename Oakhaven to Grimwatch",
  "Add a capital called Ironhold in the north",
  "Make all region labels larger",
];

export function ChatPanel({ locked, onApplyCommand }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "The bones of a good map are already here. Tell me what you’d like to change, and I’ll make it so.",
    },
  ]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [provider, setProvider] = useState<"local" | "openai">("local");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendPrompt(value = prompt) {
    const text = value.trim();
    if (!text || sending || locked) return;
    setPrompt("");
    setMessages((current) => [...current, { role: "user", text }]);
    setSending(true);

    try {
      const response = await fetch("/api/map-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text }),
      });
      const payload = (await response.json()) as MapEditResponse | { error?: string };
      if (!response.ok || !("command" in payload)) {
        throw new Error("error" in payload ? payload.error : "Could not apply that edit.");
      }
      setProvider(payload.provider);
      const localError = onApplyCommand(payload);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: localError ?? payload.message,
          status: localError ? "error" : "success",
        },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: error instanceof Error ? error.message : "The map edit could not be completed.",
          status: "error",
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <aside className="right-sidebar">
      <div className="chat-heading">
        <div>
          <div className="section-title"><span className="step-number">03</span> THE EDIT STUDIO</div>
          <h2>Shape it with words.</h2>
        </div>
        <div className="ai-orb"><WandSparkles size={16} /></div>
      </div>
      <div className="assistant-status"><span className="local-dot" /> CARTOGRAPHER AI <span className="status-separator">·</span> {provider === "openai" ? "OPENAI" : "LOCAL MODE"}</div>

      <div className="chat-thread" aria-live="polite">
        <div className="day-marker"><span /> TODAY <span /></div>
        {messages.map((message, index) => (
          <div className={`chat-message ${message.role}`} key={`${index}-${message.text}`}>
            {message.role === "assistant" && (
              <span className="message-avatar"><Sparkles size={13} /></span>
            )}
            <div className="message-body">
              <div className="message-author">
                {message.role === "assistant" ? "The Cartographer" : "You"}
                {message.status === "success" && <Check size={11} className="message-check" />}
              </div>
              <p>{message.text}</p>
            </div>
          </div>
        ))}
        {sending && (
          <div className="chat-message assistant">
            <span className="message-avatar"><Sparkles size={13} /></span>
            <div className="message-body"><span className="thinking"><i /><i /><i /></span></div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="suggestions">
        <div className="suggestions-heading"><Sparkles size={12} /> A FEW IDEAS</div>
        {suggestions.map((idea) => (
          <button type="button" className="suggestion-chip" key={idea} disabled={locked || sending} onClick={() => sendPrompt(idea)}>
            <span>↳</span> {idea}
          </button>
        ))}
      </div>

      {locked && <div className="locked-note"><Check size={14} /> Proof locked. Unlock it to keep editing.</div>}
      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void sendPrompt();
        }}
      >
        <textarea
          value={prompt}
          disabled={locked}
          placeholder={locked ? "Your approved map is locked" : "Ask for a change…"}
          aria-label="Describe a map edit"
          rows={2}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void sendPrompt();
            }
          }}
        />
        <div className="composer-footer">
          <button
            type="button"
            className="composer-helper"
            title="Show command suggestions"
            aria-label="Show command suggestions"
            disabled={locked || sending}
            onClick={() => void sendPrompt("help")}
          >
            <CircleHelp size={15} />
          </button>
          <span className="composer-shortcut"><Command size={11} /> ENTER TO SEND</span>
          <button type="submit" className="send-button" aria-label="Send message" disabled={locked || !prompt.trim() || sending}>
            {sending ? <LoaderCircle size={15} className="spin" /> : <ArrowUp size={17} />}
          </button>
        </div>
      </form>
      <div className="chat-footnote"><MessageCircle size={12} /> Natural language edits · <span>Local fallback ready</span></div>
    </aside>
  );
}
