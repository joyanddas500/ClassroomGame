import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import type { ChatMessage } from '../types/room.ts';

interface ChatDrawerProps {
  messages: ChatMessage[];
  selfId: string;
  onSendMessage: (text: string) => void;
  onClose: () => void;
}

export function ChatDrawer({
  messages,
  selfId,
  onSendMessage,
  onClose,
}: ChatDrawerProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  return (
    <div className="pointer-events-auto fixed bottom-24 right-4 md:right-6 z-20 w-[330px] max-w-[92vw] h-[340px] flex flex-col rounded-2xl bg-[#111622]/96 border border-slate-700/70 shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
        <span className="font-display text-sm font-semibold text-slate-100">Room Chat</span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          aria-label="Close chat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto thin-scroll px-3.5 py-3 space-y-2.5">
        {messages.map((m) => (
          <div key={m.id} className="text-xs leading-relaxed">
            {m.isSystem ? (
              <p className="text-slate-400 italic">{m.text}</p>
            ) : (
              <div>
                <span
                  className="font-semibold mr-1.5"
                  style={{ color: m.senderId === selfId ? '#fbbf24' : m.accentColor }}
                >
                  {m.senderName}
                </span>
                <span className="text-slate-200 break-words">{m.text}</span>
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="p-2.5 border-t border-slate-800 flex gap-2">
        <input
          type="text"
          maxLength={240}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Say something to the room…"
          className="flex-1 px-3 py-2 rounded-xl bg-[#0b0e14] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
        />
        <button
          type="submit"
          className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors cursor-pointer"
          aria-label="Send message"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
