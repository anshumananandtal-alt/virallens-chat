'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface DocumentRecord {
  id: string;
  name: string;
  status: string;
  version_number: number | null;
  size_bytes: number | null;
  created_at: string;
}

interface ChatRecord {
  id: string;
  title: string;
  updated_at: string;
  message_count: number;
}

interface VersionRecord {
  id: string;
  version_number: number;
  mime_type: string;
  size_bytes: number;
  status: string;
  created_at: string;
}

export default function Dashboard() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [versions, setVersions] = useState<Record<string, VersionRecord[]>>({});
  const [expandedVersions, setExpandedVersions] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [me, docs, chatList] = await Promise.all([
        api<{ user: { email: string } }>('/api/auth/me'),
        api<{ documents: DocumentRecord[] }>('/api/documents'),
        api<{ chats: ChatRecord[] }>('/api/chats')
      ]);
      setEmail(me.user.email);
      setDocuments(docs.documents);
      setChats(chatList.chats);
      setSelected((previous) => previous.filter((id) => docs.documents.some((doc) => doc.id === id && doc.status === 'READY')));
      setError('');
    } catch (reason) {
      if (reason instanceof Error && reason.message.toLowerCase().includes('authentication')) {
        router.replace('/login');
        return;
      }
      setError(reason instanceof Error ? reason.message : 'Unable to load your workspace.');
    }
  }, [router]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('file', file);
      await api('/api/documents', { method: 'POST', body: data });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Upload failed.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function uploadVersion(documentId: string, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const data = new FormData();
      data.append('file', file);
      await api(`/api/documents/${documentId}/versions`, { method: 'POST', body: data });
      setVersions((previous) => {
        const updated = { ...previous };
        delete updated[documentId];
        return updated;
      });
      await refresh();
    } catch (reason) {
      setVersions((previous) => {
        const updated = { ...previous };
        delete updated[documentId];
        return updated;
      });
      setError(reason instanceof Error ? reason.message : 'Version upload failed.');
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function removeDocument(documentId: string, name: string) {
    if (!window.confirm(`Delete “${name}” and its associated chat history? This cannot be undone.`)) return;
    setError('');
    try {
      await api(`/api/documents/${documentId}`, { method: 'DELETE' });
      setSelected((previous) => previous.filter((id) => id !== documentId));
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Document deletion failed.');
    }
  }

  async function toggleVersions(documentId: string) {
    if (expandedVersions === documentId) {
      setExpandedVersions(null);
      return;
    }
    setExpandedVersions(documentId);
    if (versions[documentId]) return;
    try {
      const result = await api<{ versions: VersionRecord[] }>(`/api/documents/${documentId}`);
      setVersions((previous) => ({ ...previous, [documentId]: result.versions }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load version history.');
    }
  }

  async function createChat() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ chat: { id: string } }>('/api/chats', {
        method: 'POST',
        body: JSON.stringify({ documentIds: selected })
      });
      router.push(`/chat/${result.chat.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to start a chat.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  }

  return (
    <main className="min-h-screen">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <Link href="/dashboard" className="font-bold tracking-wide text-brand">VIRALLENS</Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden text-muted sm:inline">{email}</span>
            <button className="button-secondary !px-3 !py-2" onClick={() => void logout()}>Sign out</button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-10">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">Your workspace</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Documents, with answers you can trust.</h1>
            <p className="mt-3 max-w-2xl text-muted">Upload a PDF or text file, select ready documents, and ask questions with page-level evidence.</p>
          </div>
          <label className="button-primary cursor-pointer">
            {busy ? 'Working…' : '＋ Upload document'}
            <input className="sr-only" type="file" accept=".pdf,.txt,application/pdf,text/plain" disabled={busy} onChange={(event) => void upload(event)} />
          </label>
        </div>

        {error && <p role="alert" className="mt-6 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        <div className="mt-9 grid gap-7 lg:grid-cols-[minmax(0,1.7fr)_minmax(280px,0.8fr)]">
          <section className="surface overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="font-semibold">Your documents</h2>
                <p className="mt-1 text-xs text-muted">Select ready documents to start a private chat.</p>
              </div>
              <span className="rounded-full bg-canvas px-3 py-1 text-xs font-medium text-muted">{documents.length}</span>
            </div>
            {documents.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#eaf4ed] text-xl text-brand">↥</div>
                <p className="mt-4 font-medium">Your library is ready</p>
                <p className="mt-1 text-sm text-muted">Add a PDF or TXT document to begin.</p>
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {documents.map((document) => (
                  <li key={document.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        aria-label={`Select ${document.name} for chat`}
                        type="checkbox"
                        disabled={document.status !== 'READY'}
                        checked={selected.includes(document.id)}
                        onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, document.id] : previous.filter((id) => id !== document.id))}
                        className="h-4 w-4 accent-brand disabled:opacity-40"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{document.name}</p>
                        <p className="mt-1 text-xs text-muted">
                          {document.status === 'READY' ? `Ready · version ${document.version_number ?? 1}` : document.status === 'PROCESSING' ? 'Indexing document…' : 'Indexing failed'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pl-7 sm:pl-0">
                      <button className="rounded-lg px-3 py-2 text-xs font-semibold text-muted hover:bg-canvas" onClick={() => void toggleVersions(document.id)}>Versions</button>
                      <label className="button-secondary cursor-pointer !px-3 !py-2 text-xs">
                        New version
                        <input className="sr-only" type="file" accept=".pdf,.txt,application/pdf,text/plain" disabled={busy || document.status === 'DELETING'} onChange={(event) => void uploadVersion(document.id, event)} />
                      </label>
                      <button className="rounded-lg px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50" onClick={() => void removeDocument(document.id, document.name)}>Delete</button>
                    </div>
                    {expandedVersions === document.id && (
                      <div className="ml-7 w-full rounded-xl bg-canvas px-4 py-3 sm:ml-0 sm:mt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Version history</p>
                        {!versions[document.id] ? <p className="mt-2 text-xs text-muted">Loading versions…</p> : (
                          <ul className="mt-2 space-y-2">
                            {versions[document.id].map((version) => (
                              <li key={version.id} className="flex flex-wrap justify-between gap-2 text-xs">
                                <span className="font-medium">Version {version.version_number} · {version.status.toLowerCase()}</span>
                                <span className="text-muted">{new Date(version.created_at).toLocaleDateString()}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex justify-end border-t border-line p-4">
              <button className="button-primary" disabled={!selected.length || busy} onClick={() => void createChat()}>
                Chat with {selected.length || 'selected'} document{selected.length === 1 ? '' : 's'} →
              </button>
            </div>
          </section>

          <aside className="surface h-fit">
            <div className="border-b border-line px-5 py-4">
              <h2 className="font-semibold">Recent conversations</h2>
              <p className="mt-1 text-xs text-muted">Pick up where you left off.</p>
            </div>
            {chats.length ? (
              <ul className="divide-y divide-line">
                {chats.map((chat) => (
                  <li key={chat.id}>
                    <Link href={`/chat/${chat.id}`} className="block px-5 py-4 transition hover:bg-canvas">
                      <span className="block truncate text-sm font-medium">{chat.title}</span>
                      <span className="mt-1 block text-xs text-muted">{chat.message_count} messages</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-8 text-sm text-muted">Your chats will appear here.</p>}
          </aside>
        </div>
        <p className="mt-7 text-center text-xs text-muted">Your files stay private. Answers cite the exact pages used as evidence.</p>
      </div>
    </main>
  );
}
