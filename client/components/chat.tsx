'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

interface Source {
  chunkId: string;
  documentId: string;
  documentName: string;
  versionNumber: number;
  pageStart: number;
  pageEnd: number;
  excerpt: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[];
  created_at: string;
}

interface ChatRecord {
  id: string;
  title: string;
  documents: Array<{ id: string; name: string; status: string }>;
}

export default function Chat({ chatId }: { chatId: string }) {
  const router = useRouter();
  const [chat, setChat] = useState<ChatRecord | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [chatResult, messageResult] = await Promise.all([
        api<{ chat: ChatRecord }>(`/api/chats/${chatId}`),
        api<{ messages: Message[] }>(`/api/chats/${chatId}/messages`)
      ]);
      setChat(chatResult.chat);
      setMessages(messageResult.messages);
    } catch (reason) {
      if (reason instanceof Error && reason.message.toLowerCase().includes('authentication')) router.replace('/login');
      else setError(reason instanceof Error ? reason.message : 'Unable to load this conversation.');
    }
  }, [chatId, router]);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = question.trim();
    if (!content || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ message: Message; insufficientEvidence: boolean }>(`/api/chats/${chatId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content })
      });
      setQuestion('');
      setMessages((previous) => [
        ...previous,
        { id: `question-${Date.now()}`, role: 'user', content, sources: [], created_at: new Date().toISOString() },
        result.message
      ]);
      if (result.insufficientEvidence) setError('The answer is marked as insufficient evidence; check the selected documents or try a more specific question.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Your question could not be answered.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-5 py-4">
          <Link href="/dashboard" aria-label="Back to workspace" className="grid h-9 w-9 place-items-center rounded-xl border border-line hover:bg-canvas">←</Link>
          <div className="min-w-0">
            <Link href="/dashboard" className="text-xs font-bold tracking-wide text-brand">VIRALLENS / WORKSPACE</Link>
            <h1 className="mt-1 truncate text-sm font-semibold">{chat?.title ?? 'Conversation'}</h1>
          </div>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5">
        <div className="border-b border-line py-4 text-xs text-muted">
          Sources: {chat?.documents.map((document) => document.name).join(', ') || 'Loading…'}
        </div>
        <div className="flex-1 space-y-6 py-8">
          {messages.length === 0 && (
            <div className="py-16 text-center">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#eaf4ed] text-xl text-brand">✳</div>
              <h2 className="mt-5 text-xl font-semibold">Ask your documents</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">Answers are based on retrieved passages and include source pages. If the documents don’t support an answer, ViralLens will say so.</p>
            </div>
          )}
          {messages.map((message) => (
            <article key={message.id} className={message.role === 'user' ? 'ml-auto max-w-[88%]' : 'mr-auto max-w-full'}>
              <p className={`mb-2 text-xs font-semibold uppercase tracking-wider ${message.role === 'user' ? 'text-right text-muted' : 'text-brand'}`}>
                {message.role === 'user' ? 'You' : 'ViralLens'}
              </p>
              <div className={`rounded-2xl px-5 py-4 text-sm leading-7 ${message.role === 'user' ? 'bg-[#eaf4ed]' : 'surface'}`}>
                <p className="whitespace-pre-wrap">{message.content}</p>
                {message.sources?.length > 0 && (
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="mb-2 text-xs font-semibold text-muted">SOURCES</p>
                    <div className="space-y-2">
                      {message.sources.map((source) => (
                        <details key={source.chunkId} className="rounded-xl bg-canvas px-3 py-2">
                          <summary className="cursor-pointer text-xs font-semibold text-brand">
                            {source.documentName} · page{source.pageStart === source.pageEnd ? '' : 's'} {source.pageStart}{source.pageEnd === source.pageStart ? '' : `–${source.pageEnd}`}
                          </summary>
                          <p className="mt-2 text-xs leading-5 text-muted">{source.excerpt}</p>
                        </details>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </article>
          ))}
          {busy && <p className="text-sm text-muted" role="status">Searching your documents and preparing an answer…</p>}
        </div>
        {error && <p role="alert" className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{error}</p>}
        <form onSubmit={submit} className="sticky bottom-0 border-t border-line bg-canvas py-4">
          <label htmlFor="question" className="sr-only">Ask a question about your selected documents</label>
          <div className="flex items-end gap-3 rounded-2xl border border-line bg-white p-2 shadow-card">
            <textarea id="question" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }} rows={2} maxLength={8000} placeholder="Ask a question about your documents…" className="max-h-40 min-h-12 flex-1 resize-y border-0 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted" />
            <button className="button-primary mb-1" disabled={busy || !question.trim()}>{busy ? 'Asking…' : 'Ask'}</button>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted">Answers are limited to evidence in the selected documents.</p>
        </form>
      </section>
    </main>
  );
}
