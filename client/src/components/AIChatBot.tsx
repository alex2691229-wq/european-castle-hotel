// @ts-nocheck
import React from 'react';
// @ts-nocheck
import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { MessageCircle, X, Send, Loader2 } from "lucide-react";
import { HOTEL_LINE_ID, HOTEL_LINE_URL, HOTEL_PHONE, HOTEL_PHONE_TEL } from "@/lib/hotel-contact";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
};

export default function AIChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "1",
      role: "assistant",
      content: `您好，目前線上客服尚未串接即時回覆。如需確認房況、訂房或詢問，請加入官方 LINE ${HOTEL_LINE_ID}，或來電 ${HOTEL_PHONE}。`,
      timestamp: new Date(),
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatMutation = trpc.chat.ask.useMutation();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    // Add user message
    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: input,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsLoading(true);

    try {
      // Get AI response
      const response = await chatMutation.mutateAsync({
        message: input,
        history: messages.map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        })),
      });

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: typeof response.reply === 'string'
          ? response.reply
          : typeof response.response === 'string'
            ? response.response
            : `請透過官方 LINE ${HOTEL_LINE_ID} 或電話 ${HOTEL_PHONE} 與櫃檯聯繫。`,
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      console.error("Chat error:", error);
      const errorMessage: Message = {
        id: (Date.now() + 2).toString(),
        role: "assistant",
        content: "抱歉，我目前無法回答您的問題。請稍後再試或直接聯絡我們。",
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* Chat Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="fixed bottom-6 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-all hover:scale-110 hover:bg-primary/90 sm:right-6"
        aria-label="Open chat"
      >
        {isOpen ? <X size={24} /> : <MessageCircle size={24} />}
      </button>

      {/* Chat Window */}
      {isOpen && (
        <Card className="fixed inset-x-3 bottom-24 z-50 flex h-[min(500px,calc(100vh-8rem))] w-auto flex-col overflow-hidden rounded-lg border border-border bg-[#111111] text-foreground shadow-2xl sm:inset-x-auto sm:right-6 sm:h-[500px] sm:w-96">
          {/* Header */}
          <div className="bg-primary text-primary-foreground p-4 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-lg">聯絡櫃檯</h3>
              <p className="text-xs opacity-90">請改用 LINE 或電話</p>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-4 overflow-y-auto bg-[#111111] p-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${
                  message.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-xs px-4 py-2 rounded-lg ${
                    message.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-none"
                      : "bg-muted text-foreground rounded-bl-none border border-border"
                  }`}
                >
                  <p className="text-sm whitespace-pre-wrap">{message.content}</p>
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="flex justify-start">
                <div className="bg-muted text-foreground px-4 py-2 rounded-lg rounded-bl-none border border-border">
                  <Loader2 size={16} className="animate-spin" />
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="flex flex-col gap-2 border-t border-border bg-[#111111] p-3">
            <a
              href={HOTEL_LINE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-center text-sm font-bold bg-green-600 text-white rounded-md py-2 hover:bg-green-700"
            >
              加入官方 LINE {HOTEL_LINE_ID}
            </a>
            <a
              href={`tel:${HOTEL_PHONE_TEL}`}
              className="text-center text-sm font-bold border border-primary text-primary rounded-md py-2"
            >
              電話 {HOTEL_PHONE}
            </a>
          </div>

          {/* Input */}
          <form
            onSubmit={handleSendMessage}
            className="flex gap-2 border-t border-border bg-[#111111] p-4"
          >
            <Input
              type="text"
              placeholder="輸入您的問題..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isLoading}
              className="bg-background border-border text-foreground flex-1"
            />
            <Button
              type="submit"
              disabled={isLoading || !input.trim()}
              size="sm"
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Send size={16} />
            </Button>
          </form>
        </Card>
      )}
    </>
  );
}
