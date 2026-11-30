'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus, Headset, Send, ArrowLeft, Search, ShieldAlert } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useMe } from '../Shell';
import { HelpTabs } from './HelpViews';

/* Chat internal & Tanya Helpdesk IT. Pembaruan dengan polling (Vercel tidak memakai WebSocket). */
export default function ChatView() {
  const me = useMe();
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'helpdesk' ? 'helpdesk' : 'mine');
  const [list, setList] = useState(null);
  const [agent, setAgent] = useState(false);
  const [active, setActive] = useState(params.get('c') ? Number(params.get('c')) : null);
  const [newDirect, setNewDirect] = useState(false);
  const [newTicket, setNewTicket] = useState(false);

  const load = useCallback(() => api(`/api/chat/conversations?tab=${tab}`, 'GET', undefined, { background: true })
    .then(d => { setList(d.items); setAgent(d.agent); }).catch(() => setList([])), [tab]);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  const title = c => (c.kind === 'HELPDESK' ? `#${c.id} ${c.subject}` : c.others || 'Percakapan');
  return (
    <>
      <HelpTabs current="chat" />
      <div className="top"><div><h2 style={{ margin: 0 }}>Chat & Helpdesk</h2><div className="muted small">Koordinasi kerja dan bantuan teknis. Jangan mengirim data identitas pasien atau password.</div></div>
        <div className="row"><button className="btn" onClick={() => setNewDirect(true)}><Plus size={16} /> Pesan baru</button><button className="btn primary" onClick={() => setNewTicket(true)}><Headset size={16} /> Tanya Helpdesk IT</button></div></div>
      {agent && <div className="seg" role="tablist" style={{ marginBottom: 12 }}>
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => { setTab('mine'); setActive(null); }}>Percakapan saya</button>
        <button role="tab" aria-selected={tab === 'helpdesk'} className={tab === 'helpdesk' ? 'on' : ''} onClick={() => { setTab('helpdesk'); setActive(null); }}>Antrian Helpdesk</button>
      </div>}
      <div className={`chat ${active ? 'has-active' : ''}`}>
        <aside className="chat-list card">
          {list === null && <p className="muted">Memuat…</p>}
          {list?.length === 0 && <p className="muted small" style={{ padding: 12 }}>{tab === 'helpdesk' ? 'Belum ada tiket.' : 'Belum ada percakapan. Mulai dengan "Pesan baru" atau "Tanya Helpdesk IT".'}</p>}
          {list?.map(c => (
            <button key={c.id} className={`chat-item ${active === c.id ? 'on' : ''}`} onClick={() => setActive(c.id)}>
              <div className="row between" style={{ flexWrap: 'nowrap' }}>
                <b className="ellipsis">{title(c)}</b>
                {c.unread > 0 && <span className="hdr-badge" style={{ position: 'static' }}>{c.unread}</span>}
              </div>
              <div className="muted small ellipsis">{c.last_body || '—'}</div>
              <div className="small row" style={{ gap: 4, marginTop: 2 }}>
                {c.kind === 'HELPDESK' && <Badge kind={c.status === 'OPEN' ? (c.assigned_to ? 'warn' : 'bad') : 'gray'}>{c.status === 'OPEN' ? (c.assigned_to ? `Ditangani ${c.assigned_nama}` : 'Menunggu') : 'Ditutup'}</Badge>}
                {tab === 'helpdesk' && <span className="muted">{c.created_nama}</span>}
                <span className="muted">{fmtTime(c.last_message_at)}</span>
              </div>
            </button>))}
        </aside>
        <section className="chat-pane card">
          {active ? <Conversation id={active} me={me} onBack={() => setActive(null)} onChange={load} /> : <div className="muted" style={{ padding: 24, textAlign: 'center' }}>Pilih percakapan.</div>}
        </section>
      </div>
      {newDirect && <NewDirect onClose={() => setNewDirect(false)} onCreated={id => { setNewDirect(false); setTab('mine'); setActive(id); load(); }} />}
      {newTicket && <NewTicket onClose={() => setNewTicket(false)} onCreated={id => { setNewTicket(false); setTab('mine'); setActive(id); load(); }} />}
    </>
  );
}

function Conversation({ id, me, onBack, onChange }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const lastId = useRef(0);
  const end = useRef(null);

  const poll = useCallback(async (reset = false) => {
    if (reset) { lastId.current = 0; setMsgs([]); }
    try {
      const r = await api(`/api/chat/conversations/${id}?after=${lastId.current}`, 'GET', undefined, { background: !reset });
      setD(r);
      if (r.messages.length) { lastId.current = r.messages[r.messages.length - 1].id; setMsgs(m => (reset ? r.messages : [...m, ...r.messages])); onChange(); }
    } catch (e) { if (reset) toast('Gagal memuat', e.message, 'danger'); }
  }, [id, onChange, toast]);
  useEffect(() => { poll(true); const t = setInterval(() => poll(false), 4000); return () => clearInterval(t); }, [poll]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);

  async function send(e) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try { await api(`/api/chat/conversations/${id}`, 'POST', { body: text }); setText(''); await poll(false); }
    catch (err) { toast('Gagal mengirim', err.message, 'danger'); }
    setBusy(false);
  }
  async function act(action) {
    try { await api(`/api/chat/conversations/${id}`, 'PUT', { action }); await poll(false); onChange(); setD(x => x && { ...x }); poll(true); }
    catch (err) { toast('Gagal', err.message, 'danger'); }
  }
  if (!d) return <p className="muted" style={{ padding: 16 }}>Memuat…</p>;
  const c = d.conversation;
  const others = d.members.filter(m => m.id !== me.id).map(m => m.nama).join(', ');
  return (
    <div className="conv">
      <header className="conv-head">
        <button className="btn icon chat-back" onClick={onBack} aria-label="Kembali ke daftar"><ArrowLeft size={18} /></button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <b className="ellipsis">{c.kind === 'HELPDESK' ? `Helpdesk #${c.id} — ${c.subject}` : others}</b>
          <div className="muted small ellipsis">{c.kind === 'HELPDESK' ? (c.assigned_nama ? `Ditangani ${c.assigned_nama}` : 'Menunggu petugas') + (c.status === 'CLOSED' ? ' · Ditutup' : '') : d.members.find(m => m.id !== me.id)?.group_nama}</div>
        </div>
        {c.kind === 'HELPDESK' && <div className="row" style={{ flexWrap: 'nowrap' }}>
          {d.agent && c.status === 'OPEN' && c.assigned_to !== me.id && <button className="btn sm" onClick={() => act('assign')}>Ambil</button>}
          {c.status === 'OPEN' ? <button className="btn sm" onClick={() => act('close')}>Tutup</button> : <button className="btn sm" onClick={() => act('reopen')}>Buka kembali</button>}
        </div>}
      </header>
      <div className="conv-body" aria-live="polite">
        {msgs.map(m => m.is_system
          ? <div key={m.id} className="msg-sys">{m.body} · {fmtTime(m.created_at)}</div>
          : <div key={m.id} className={`msg ${m.sender_id === me.id ? 'mine' : ''}`}>
              {m.sender_id !== me.id && <div className="msg-who">{m.sender_nama}{m.sender_group ? ` · ${m.sender_group}` : ''}</div>}
              <div className="msg-text">{m.body}</div>
              <div className="msg-time">{fmtTime(m.created_at)}</div>
            </div>)}
        <div ref={end} />
      </div>
      {c.status === 'OPEN' ? (
        <form className="conv-input" onSubmit={send}>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={2000} placeholder="Tulis pesan… (Enter kirim, Shift+Enter baris baru)" aria-label="Pesan"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className="btn primary icon" disabled={busy || !text.trim()} aria-label="Kirim"><Send size={18} /></button>
        </form>
      ) : <div className="muted small" style={{ padding: 12, textAlign: 'center' }}>Tiket ditutup.</div>}
    </div>
  );
}

function NewDirect({ onClose, onCreated }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => { const t = setTimeout(() => api(`/api/chat/users?q=${encodeURIComponent(q)}`).then(setRows).catch(() => {}), 200); return () => clearTimeout(t); }, [q]);
  async function start(u) { const r = await api('/api/chat/conversations', 'POST', { kind: 'DIRECT', user_id: u.id }); onCreated(r.id); }
  return (
    <Modal title="Pesan baru" onClose={onClose}>
      <div className="field"><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nama rekan kerja" autoFocus aria-label="Cari nama" /></div>
      <ul className="picker-list" style={{ marginTop: 8 }}>{rows.map(u => <li key={u.id}><button onClick={() => start(u)}><b>{u.nama}</b> <span className="muted small">{u.group_nama}</span></button></li>)}</ul>
    </Modal>
  );
}

// Tiket Helpdesk: tampilkan saran Panduan/FAQ yang relevan sebelum dikirim
function NewTicket({ onClose, onCreated }) {
  const toast = useToast();
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [sugg, setSugg] = useState([]);
  useEffect(() => {
    const words = `${subject} ${text}`.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3).slice(0, 6);
    if (!words.length) return setSugg([]);
    const t = setTimeout(async () => {
      const found = new Map();
      for (const w of words.slice(0, 3)) for (const a of (await api(`/api/help/articles?q=${encodeURIComponent(w)}`).catch(() => ({ items: [] }))).items) found.set(a.slug, a);
      setSugg([...found.values()].slice(0, 5));
    }, 400);
    return () => clearTimeout(t);
  }, [subject, text]);
  async function send() {
    try { const r = await api('/api/chat/conversations', 'POST', { kind: 'HELPDESK', subject, body: text }); toast('Tiket terkirim', 'Petugas Helpdesk akan membalas di percakapan ini.'); onCreated(r.id); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title="Tanya Helpdesk IT" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={subject.trim().length < 5 || text.trim().length < 10} onClick={send}>Kirim ke Helpdesk</button></>}>
      <label htmlFor="ts">Judul</label><input id="ts" value={subject} onChange={e => setSubject(e.target.value)} placeholder="mis. Tidak bisa login sidik jari" maxLength={120} autoFocus />
      <label htmlFor="tb">Pertanyaan / kendala</label><textarea id="tb" rows={4} value={text} onChange={e => setText(e.target.value)} maxLength={2000} />
      <p className="small row" style={{ color: 'var(--warn)', flexWrap: 'nowrap', alignItems: 'flex-start' }}><ShieldAlert size={16} style={{ flex: 'none' }} /> Jangan menuliskan identitas pasien atau password. Petugas tidak akan pernah menanyakan password Anda.</p>
      {sugg.length > 0 && <><h4>Mungkin menjawab pertanyaan Anda</h4>
        <ul className="concept-list">{sugg.map(a => <li key={a.slug}><Link href={a.kind === 'GUIDE' ? `/help?a=${a.slug}` : '/help/faq'} onClick={onClose}>{a.kind === 'GUIDE' ? 'Panduan' : 'FAQ'}: {a.title}</Link></li>)}</ul></>}
    </Modal>
  );
}
