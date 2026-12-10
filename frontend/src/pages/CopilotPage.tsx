import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Bot, Send, ShieldCheck, Sparkles, User } from "lucide-react";
import { api } from "../api/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { PageHeader } from "../components/ui/PageHeader";
import { useToast } from "../components/ui/Toast";
import { useWorkspace } from "../context/WorkspaceContext";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  mode?: string;
  fallback_notice?: string | null;
  actions?: { label: string; type: string; route: string }[];
}

const SAMPLE_PROMPTS = [
  "Which classrooms are available tomorrow?",
  "Find an available computer laboratory.",
  "Show faculty with the highest workload.",
  "Why was this class rescheduled?",
  "Which rooms are underutilized?",
  "What holidays and exam blocks are on the academic calendar?",
];

export const CopilotPage: React.FC = () => {
  const [status, setStatus] = useState<any>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Welcome to the CAMPUSNEXUS Copilot. Every answer is grounded directly in the live SQLite campus database, Academic Calendar, and OR-Tools solver state. Ask a question below or pick a quick query.",
    },
  ]);

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { workspace, workspaceRevision, isDemo } = useWorkspace();

  useEffect(() => {
    api.getCopilotStatus().then(setStatus).catch(() => {});
  }, [workspace, workspaceRevision]);

  const sendMessage = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || sending) return;

    const nextHistory = [...messages, { role: "user" as const, text: q }];
    setMessages(nextHistory);
    if (!textToSend) setInput("");
    setSending(true);

    try {
      const res = await api.copilotChat(
        q,
        nextHistory.map((m) => ({ role: m.role, text: m.text }))
      );
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.reply,
          mode: res.mode,
          fallback_notice: res.fallback_notice,
          actions: res.actions || [],
        },
      ]);
    } catch (err: any) {
      pushToast({ type: "error", title: "Copilot request failed", description: err.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Gemini Campus Copilot"
        subtitle="Context-aware scheduling assistant grounded in live SQLite & OR-Tools state (zero direct unvalidated DB writes)"
        badge={
          <div className="flex items-center gap-1.5">
            {status && (
              <Badge tone={status.gemini_configured ? "green" : "amber"} dot>
                {status.gemini_configured ? `Gemini Live (${status.model})` : "Deterministic Fallback Mode"}
              </Badge>
            )}
            <Badge tone={isDemo ? "amber" : "blue"}>
              {isDemo ? "Demo Workspace" : "Real Institution"}
            </Badge>
          </div>
        }
      />

      {status && !status.gemini_configured && (
        <div className="px-4 py-2.5 rounded-xl bg-[#FEF7E8] border border-[#F6DDA8] text-xs text-[#8F5B09] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            <strong>Fallback Mode Active:</strong> Server-side <code>GEMINI_API_KEY</code> is not configured.
            Copilot is running via the deterministic database-grounded intent engine without fabricating responses.
          </span>
        </div>
      )}

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => sendMessage(p)}
            disabled={sending}
            className="px-3 py-1.5 rounded-full bg-white border border-[#DCE3DF] text-xs font-medium text-[#102D26] hover:bg-[#E8F5EF] hover:border-[#167A55] transition-colors"
          >
            {p}
          </button>
        ))}
      </div>

      {/* Chat Surface */}
      <Card padding={false} className="flex flex-col h-[560px]">
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              {m.role === "assistant" && (
                <div className="w-8 h-8 rounded-lg bg-[#102D26] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
              )}
              <div
                className={`max-w-2xl rounded-xl px-4 py-3 text-xs sm:text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-[#167A55] text-white"
                    : "bg-[#F5F7F6] border border-[#DCE3DF] text-[#0F1E1A]"
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>

                {m.fallback_notice && (
                  <div className="mt-2 pt-2 border-t border-[#DCE3DF] text-[11px] text-[#5B6D67] flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3 text-[#D99B32]" />
                    <span>{m.fallback_notice}</span>
                  </div>
                )}

                {m.actions && m.actions.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {m.actions.map((act, aIdx) => (
                      <Button
                        key={aIdx}
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(act.route)}
                      >
                        {act.label} <ArrowRight className="w-3 h-3 ml-1" />
                      </Button>
                    ))}
                  </div>
                )}
              </div>
              {m.role === "user" && (
                <div className="w-8 h-8 rounded-lg bg-[#E8F5EF] text-[#167A55] flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-3.5 border-t border-[#DCE3DF] bg-white flex gap-2.5"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about available classrooms, labs, faculty workload, underutilized rooms, or rescheduling..."
            className="flex-1 h-10 px-3.5 rounded-lg border border-[#DCE3DF] text-xs sm:text-sm focus:outline-none focus:border-[#167A55]"
          />
          <Button type="submit" loading={sending} icon={<Send className="w-4 h-4" />}>
            Ask Copilot
          </Button>
        </form>
      </Card>
    </div>
  );
};
