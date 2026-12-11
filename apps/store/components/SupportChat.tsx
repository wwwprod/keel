'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { chat, sessionId } from '@/lib/analytics';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  feedback?: 'up' | 'down';
}

const STORE_KEY = 'alder_support_thread';
const STARTERS = ['Where’s my order?', 'Start a return', 'Help me choose a grinder'];

function newId(p: string) {
  return `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** Minimal, safe markdown: paragraphs, bullet lists, **bold** and [links](/path). */
function Rich({ text }: { text: string }) {
  const inline = (s: string, key: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
    let last = 0;
    let m: RegExpExecArray | null;
    let i = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(s.slice(last, m.index));
      if (m[1]) {
        const href = m[2];
        const internal = href.startsWith('/');
        out.push(
          internal ? (
            <Link key={`${key}-${i++}`} href={href} className="font-medium text-alder underline underline-offset-2">
              {m[1]}
            </Link>
          ) : (
            <a key={`${key}-${i++}`} href={href} target="_blank" rel="noreferrer" className="font-medium text-alder underline underline-offset-2">
              {m[1]}
            </a>
          ),
        );
      } else out.push(<strong key={`${key}-${i++}`}>{m[3]}</strong>);
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, bi) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0]);
          const items = lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''), `${bi}-${li}`)}</li>);
          return ordered ? (
            <ol key={bi} className="my-1.5 list-decimal space-y-1 pl-5">
              {items}
            </ol>
          ) : (
            <ul key={bi} className="my-1.5 list-disc space-y-1 pl-5">
              {items}
            </ul>
          );
        }
        return (
          <p key={bi} className="my-1.5 first:mt-0 last:mb-0">
            {lines.map((l, li) => (
              <Fragment key={li}>
                {li > 0 && <br />}
                {inline(l, `${bi}-${li}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}

export function SupportChat({ customerName }: { customerName: string | null }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compose = useRef({ firstKeyAt: 0, edits: 0, pastes: 0, peak: 0, abandonedLogged: false });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null') as { id: string; messages: Message[] } | null;
      if (saved?.id) {
        setConversationId(saved.id);
        setMessages(saved.messages);
        return;
      }
    } catch {}
    setConversationId(newId('cv_'));
  }, []);

  useEffect(() => {
    if (!conversationId) return;
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ id: conversationId, messages }));
    } catch {}
  }, [conversationId, messages]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pending]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const prefill = (e as CustomEvent<{ prefill?: string }>).detail?.prefill;
      openPanel();
      if (prefill) setDraft(prefill);
    };
    window.addEventListener('alder:open-chat', onOpen);
    return () => window.removeEventListener('alder:open-chat', onOpen);
  });

  function openPanel() {
    if (open) return;
    setOpen(true);
    chat('open', { page: path, hasHistory: messages.length > 0 });
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  function resetCompose() {
    compose.current = { firstKeyAt: 0, edits: 0, pastes: 0, peak: 0, abandonedLogged: false };
  }

  function closePanel() {
    if (draft.trim().length > 0) {
      chat('inputAbandoned', { conversationId, chars: draft.length, draftMs: compose.current.firstKeyAt ? Date.now() - compose.current.firstKeyAt : 0 });
    }
    chat('close', { messages: messages.length }, conversationId);
    setOpen(false);
  }

  async function send(text: string, viaSuggestion = false) {
    const content = text.trim();
    if (!content || pending) return;
    const c = compose.current;
    chat('sent', {
      conversationId,
      text: content,
      typingMs: viaSuggestion || !c.firstKeyAt ? 0 : Date.now() - c.firstKeyAt,
      edits: c.edits,
      pastes: c.pastes,
      viaSuggestion,
    });
    resetCompose();
    const userMsg: Message = { id: newId('u_'), role: 'user', content };
    const history = [...messages, userMsg];
    setMessages(history);
    setDraft('');
    setPending(true);
    setError(null);
    const started = Date.now();
    try {
      const res = await fetch('/api/support/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId: await sessionId(),
          conversationId,
          page: path,
          messages: history.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { reply?: string; messageId?: string; error?: string };
      if (!res.ok || !body.reply) throw new Error(body.error || 'The assistant didn’t respond. Try again.');
      const reply: Message = { id: body.messageId || newId('a_'), role: 'assistant', content: body.reply };
      setMessages((m) => [...m, reply]);
      chat('shown', { conversationId, messageId: reply.id, chars: reply.content.length, waitMs: Date.now() - started });
    } catch (e) {
      // Put the question back so the shopper can retry with Enter; the unanswered message is removed.
      setMessages((m) => m.filter((x) => x.id !== userMsg.id));
      setDraft(content);
      setError(e instanceof Error ? e.message : 'The assistant didn’t respond. Try again.');
    } finally {
      setPending(false);
    }
  }

  function rate(id: string, value: 'up' | 'down') {
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, feedback: value } : m)));
    chat('feedback', { conversationId, messageId: id, value });
  }

  function newConversation() {
    if (messages.length) chat('close', { messages: messages.length, reason: 'new_conversation' }, conversationId);
    const id = newId('cv_');
    setConversationId(id);
    setMessages([]);
    setError(null);
    chat('open', { page: path, hasHistory: false });
  }

  return (
    <div data-keel-component="support-chat">
      {!open && (
        <button
          onClick={openPanel}
          data-keel-click="Open support chat"
          className="fixed right-5 bottom-5 z-40 flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-white shadow-[0_8px_24px_rgba(20,30,25,0.25)] hover:bg-alder-dark"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
            <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5v-9Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          </svg>
          Help
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label="Alder support"
          className="fixed inset-x-3 bottom-3 z-50 flex h-[min(620px,calc(100vh-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-[0_24px_60px_rgba(20,30,25,0.22)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[400px]"
        >
          <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <h2 className="font-display text-[16px] font-semibold">Alder support</h2>
              <p className="text-[12.5px] text-muted">Replies in seconds. Team on email 7am–7pm PT.</p>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button onClick={newConversation} className="rounded-md px-2 py-1 text-[12.5px] whitespace-nowrap text-muted hover:bg-black/5 hover:text-ink">
                  New chat
                </button>
              )}
              <button onClick={closePanel} aria-label="Close support chat" className="rounded-md p-1.5 text-muted hover:bg-black/5 hover:text-ink">
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            <div className="max-w-[88%] rounded-2xl rounded-tl-md bg-stone px-3.5 py-2.5 text-[14.5px] leading-relaxed">
              {customerName ? `Hi ${customerName.split(' ')[0]}, how can I help?` : 'Hi, how can I help?'} I can check orders, start returns and help with your gear.
            </div>
            {messages.length === 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {STARTERS.map((s) => (
                  <button key={s} onClick={() => send(s, true)} className="rounded-full border border-line px-3 py-1.5 text-[13.5px] hover:border-alder hover:text-alder">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="ml-auto max-w-[85%] rounded-2xl rounded-tr-md bg-alder px-3.5 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap text-white">
                  {m.content}
                </div>
              ) : (
                <div key={m.id} className="group max-w-[90%]">
                  <div
                    data-keel-role="assistant-message"
                    data-keel-message={m.id}
                    data-keel-conversation={conversationId}
                    className="rounded-2xl rounded-tl-md bg-stone px-3.5 py-2.5 text-[14.5px] leading-relaxed"
                  >
                    <Rich text={m.content} />
                  </div>
                  <div className={`mt-1 flex gap-1 pl-1 ${m.feedback ? '' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'}`}>
                    {(['up', 'down'] as const).map((v) => (
                      <button
                        key={v}
                        onClick={() => rate(m.id, v)}
                        aria-pressed={m.feedback === v}
                        aria-label={v === 'up' ? 'Helpful' : 'Not helpful'}
                        className={`rounded px-1.5 py-0.5 text-[12px] ${m.feedback === v ? 'bg-black/8 text-ink' : 'text-muted hover:text-ink'}`}
                      >
                        {v === 'up' ? 'Helpful' : 'Not helpful'}
                      </button>
                    ))}
                  </div>
                </div>
              ),
            )}
            {pending && (
              <div className="inline-flex items-center gap-1 rounded-2xl rounded-tl-md bg-stone px-4 py-3" aria-label="Assistant is typing">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
                ))}
              </div>
            )}
            {error && (
              <p role="alert" className="rounded-lg bg-[#FBEDEA] px-3 py-2 text-[13.5px] text-[#8C2F1C]">
                {error}
              </p>
            )}
          </div>

          <form
            className="border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <div className="flex items-end gap-2 rounded-xl border border-line px-3 py-2 focus-within:border-alder">
              <label htmlFor="support-input" className="sr-only">
                Message
              </label>
              <textarea
                id="support-input"
                ref={inputRef}
                rows={1}
                value={draft}
                placeholder="Ask about an order, a return or your gear"
                onPaste={() => (compose.current.pastes += 1)}
                onChange={(e) => {
                  const v = e.target.value;
                  const c = compose.current;
                  if (!c.firstKeyAt && v.length > 0) c.firstKeyAt = Date.now();
                  if (v.length < draft.length) c.edits += 1;
                  c.peak = Math.max(c.peak, v.length);
                  if (v.length === 0 && c.peak >= 8 && !c.abandonedLogged) {
                    c.abandonedLogged = true;
                    chat('inputAbandoned', { conversationId, chars: c.peak, draftMs: Date.now() - c.firstKeyAt });
                    resetCompose();
                  }
                  setDraft(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent text-[14.5px] outline-none placeholder:text-muted focus-visible:outline-none"
              />
              <button type="submit" disabled={!draft.trim() || pending} className="rounded-lg bg-alder px-3 py-1.5 text-[13.5px] font-semibold text-white disabled:opacity-40">
                Send
              </button>
            </div>
            <div className="mt-2 flex justify-between gap-3 px-1 text-[12px] text-muted">
              <span>Replies can be wrong. Your account has the order details.</span>
              <button
                type="button"
                onClick={() => {
                  chat('handoff', { conversationId });
                  void send('I’d like to talk to a person, please.');
                }}
                className="whitespace-nowrap underline-offset-2 hover:text-ink hover:underline"
              >
                Talk to a person
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

export function OpenChatButton({ prefill, children }: { prefill?: string; children: ReactNode }) {
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent('alder:open-chat', { detail: { prefill } }))}
      className="rounded-full border border-ink px-5 py-2.5 text-[14.5px] font-medium hover:bg-ink hover:text-white"
    >
      {children}
    </button>
  );
}
