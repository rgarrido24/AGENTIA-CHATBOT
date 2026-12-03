'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Facebook,
  Instagram,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  User,
} from 'lucide-react';
import { PanelMessageBubble } from '@/components/panel/PanelMessageBubble';
import { PanelReplyComposer } from '@/components/panel/PanelReplyComposer';

type PanelChannel = 'whatsapp' | 'facebook' | 'instagram';
type ChannelFilter = PanelChannel | 'all';

type ConversationSummary = {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  channel: PanelChannel;
  platform: string;
  lastMessage: string;
  lastMessageAt: string;
  messageCount: number;
  botPaused: boolean;
  stage?: 'lead' | 'keyword';
  unread?: boolean;
  replies?: number;
  embudo?: string;
  embudoManual?: boolean;
  seguimientoAt?: string | null;
};

/** 'all' o una etapa del embudo (sin_contestar, nuevo, link_enviado, probando, en_seguimiento, cliente, perdido). */
type StageFilter = string;

type EmbudoEtapa = { id: string; label: string; color: string };
const EMBUDO_DEFAULT: EmbudoEtapa[] = [
  { id: 'sin_contestar', label: 'Sin contestar', color: '#ef4444' },
  { id: 'nuevo', label: 'Nuevo (sin link)', color: '#f59e0b' },
  { id: 'link_enviado', label: 'Link enviado', color: '#3b82f6' },
  { id: 'probando', label: 'Probando', color: '#8b5cf6' },
  { id: 'en_seguimiento', label: 'En seguimiento', color: '#06b6d4' },
  { id: 'cliente', label: 'Cliente', color: '#22c55e' },
  { id: 'perdido', label: 'No interesado', color: '#6b7280' },
];

type ConversationMessage = {
  role: 'user' | 'assistant' | 'agent';
  content: string;
  at: string;
  mediaType?: 'image' | 'document';
  mediaUrl?: string;
  fileName?: string;
  waMessageId?: string;
  deliveryStatus?: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
};

type ConversationDetail = ConversationSummary & {
  pageId: string;
  messages: ConversationMessage[];
};

const BRAND = {
  bg: '#070d0d',
  card: 'rgba(255,255,255,0.04)',
  border: 'rgba(255,255,255,0.08)',
  accent: '#2dd4bf',
} as const;

// SVG logos oficiales de cada canal
function WhatsAppIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.978-1.41A9.953 9.953 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2z" fill="#25D366"/>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" fill="white"/>
    </svg>
  );
}

function FacebookIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect width="24" height="24" rx="6" fill="#1877F2"/>
      <path d="M16.5 12H14v-1.5c0-.6.3-.9.9-.9H16.5V7.5h-2.1C12.3 7.5 11 8.7 11 10.8V12H9v2.5h2V22h3v-7.5h2l.5-2.5z" fill="white"/>
    </svg>
  );
}

function InstagramIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <defs>
        <linearGradient id="ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#f09433"/>
          <stop offset="25%" stopColor="#e6683c"/>
          <stop offset="50%" stopColor="#dc2743"/>
          <stop offset="75%" stopColor="#cc2366"/>
          <stop offset="100%" stopColor="#bc1888"/>
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#ig-grad)"/>
      <rect x="7" y="7" width="10" height="10" rx="3" stroke="white" strokeWidth="1.5" fill="none"/>
      <circle cx="12" cy="12" r="2.5" stroke="white" strokeWidth="1.5" fill="none"/>
      <circle cx="17" cy="7" r="1" fill="white"/>
    </svg>
  );
}

function AllChannelsIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.3)" strokeWidth="1.5"/>
      <path d="M8 10h8M8 14h5" stroke="rgba(255,255,255,0.8)" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  );
}

const CHANNEL_TABS: { id: ChannelFilter; label: string; icon: React.ReactNode; iconActive: React.ReactNode }[] = [
  { id: 'all',       label: 'Todos',     icon: <AllChannelsIcon size={18}/>, iconActive: <AllChannelsIcon size={18}/> },
  { id: 'whatsapp',  label: 'WhatsApp',  icon: <WhatsAppIcon size={18}/>,    iconActive: <WhatsAppIcon size={18}/> },
  { id: 'facebook',  label: 'Facebook',  icon: <FacebookIcon size={18}/>,    iconActive: <FacebookIcon size={18}/> },
  { id: 'instagram', label: 'Instagram', icon: <InstagramIcon size={18}/>,   iconActive: <InstagramIcon size={18}/> },
];

function fmtWhen(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function roleLabel(role: ConversationMessage['role']) {
  if (role === 'user') return 'Cliente';
  if (role === 'agent') return 'Agente';
  return 'Bot';
}

function ChannelIcon({ channel, className }: { channel: PanelChannel; className?: string }) {
  if (channel === 'facebook') return <Facebook className={className} />;
  if (channel === 'instagram') return <Instagram className={className} />;
  return <MessageSquare className={className} />;
}

function channelLabel(channel: PanelChannel) {
  if (channel === 'facebook') return 'Facebook';
  if (channel === 'instagram') return 'Instagram';
  return 'WhatsApp';
}

function isDesktopViewport() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(min-width: 1024px)').matches;
}

export default function AgentiaConversacionesPage() {
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [embudoEtapas, setEmbudoEtapas] = useState<EmbudoEtapa[]>(EMBUDO_DEFAULT);
  const [phoneDisplay, setPhoneDisplay] = useState('+52 984 492 7769');
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatOpen = Boolean(selectedId);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const qs = channelFilter !== 'all' ? `?channel=${channelFilter}` : '';
      const res = await fetch(`/api/agentia-panel/conversations${qs}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo cargar la lista');
        return;
      }
      if (typeof data.phoneDisplay === 'string') setPhoneDisplay(data.phoneDisplay);
      if (data.unreadByChannel) setUnreadByChannel(data.unreadByChannel);
      if (Array.isArray(data.embudoEtapas) && data.embudoEtapas.length) setEmbudoEtapas(data.embudoEtapas);
      const items = (data.conversations ?? []) as ConversationSummary[];
      setList(items);
      setSelectedId((prev) => {
        if (prev && !items.some((c) => c.id === prev)) {
          return isDesktopViewport() ? items[0]?.id ?? null : null;
        }
        if (!prev && items[0] && isDesktopViewport()) return items[0].id;
        return prev;
      });
    } catch {
      setError('Error de conexión al cargar conversaciones');
    } finally {
      setLoadingList(false);
    }
  }, [channelFilter]);

  const loadDetail = useCallback(async (id: string) => {
    setLoadingDetail(true);
    setError('');
    try {
      const res = await fetch(`/api/agentia-panel/conversations/${encodeURIComponent(id)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo cargar la conversación');
        setDetail(null);
        return;
      }
      setDetail(data.conversation as ConversationDetail);
      // El servidor ya la marcó como leída: baja la burbuja del canal sin esperar al refresh.
      setList((prev) => {
        const was = prev.find((c) => c.id === id);
        if (was?.unread) {
          setUnreadByChannel((u) => ({
            ...u,
            all: Math.max(0, (u.all ?? 0) - 1),
            [was.channel]: Math.max(0, (u[was.channel] ?? 0) - 1),
          }));
        }
        return prev.map((c) => (c.id === id ? { ...c, unread: false } : c));
      });
    } catch {
      setError('Error al cargar historial');
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detail?.messages?.length, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const t = window.setInterval(() => {
      void loadDetail(selectedId);
    }, 8000);
    return () => window.clearInterval(t);
  }, [selectedId, loadDetail]);

  const selectedSummary = useMemo(
    () => list.find((c) => c.id === selectedId) ?? null,
    [list, selectedId]
  );

  const etapaDe = (id?: string) => embudoEtapas.find((e) => e.id === id);
  const cambiarEmbudo = async (convId: string, embudo: string | null) => {
    try {
      const res = await fetch(`/api/agentia-panel/conversations/${encodeURIComponent(convId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embudo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data?.error || 'No se pudo cambiar la etapa'); return; }
      setList((prev) => prev.map((c) => (c.id === convId ? { ...c, embudo: data.embudo, embudoManual: data.embudoManual } : c)));
      setDetail((d) => (d && d.id === convId ? { ...d, embudo: data.embudo, embudoManual: data.embudoManual } : d));
    } catch {
      setError('Error de conexión al cambiar la etapa');
    }
  };
  const visibleList = list.filter((c) =>
    stageFilter === 'all' ? true : c.embudo === stageFilter,
  );
  const activeChannel = detail?.channel ?? selectedSummary?.channel ?? 'whatsapp';
  const botPaused = detail?.botPaused ?? selectedSummary?.botPaused ?? false;
  const canSendWhatsApp = true;

  const closeChat = () => {
    setSelectedId(null);
    setDetail(null);
    setReplyText('');
  };

  const takeControl = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/agentia-panel/conversations/${encodeURIComponent(selectedId)}/take-control`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo tomar control');
        return;
      }
      setList((prev) => prev.map((c) => (c.id === selectedId ? { ...c, botPaused: true } : c)));
      if (detail) setDetail({ ...detail, botPaused: true });
    } finally {
      setActionLoading(false);
    }
  };

  const reactivateBot = async () => {
    if (!selectedId) return;
    setActionLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/agentia-panel/conversations/${encodeURIComponent(selectedId)}/reactivate`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo reactivar el bot');
        return;
      }
      setList((prev) => prev.map((c) => (c.id === selectedId ? { ...c, botPaused: false } : c)));
      if (detail) setDetail({ ...detail, botPaused: false });
    } finally {
      setActionLoading(false);
    }
  };

  const applyReplyResponse = (data: {
    conversation?: { messages?: ConversationMessage[]; lastMessageAt?: string };
  }) => {
    if (data.conversation?.messages) {
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              messages: data.conversation!.messages!,
              lastMessageAt: data.conversation!.lastMessageAt ?? prev.lastMessageAt,
              botPaused: true,
            }
          : prev
      );
    } else if (selectedId) {
      void loadDetail(selectedId);
    }
  };

  const sendReply = async () => {
    if (!selectedId || !replyText.trim()) return;
    setSending(true);
    setError('');
    try {
      const res = await fetch(
        `/api/agentia-panel/conversations/${encodeURIComponent(selectedId)}/reply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: replyText.trim() }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo enviar el mensaje');
        return;
      }
      setReplyText('');
      applyReplyResponse(data);
      await loadList();
    } finally {
      setSending(false);
    }
  };

  const sendAttachment = async (file: File) => {
    if (!selectedId) return;
    setSending(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      if (replyText.trim()) form.append('message', replyText.trim());
      const res = await fetch(
        `/api/agentia-panel/conversations/${encodeURIComponent(selectedId)}/reply`,
        { method: 'POST', body: form }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'No se pudo enviar el adjunto');
        return;
      }
      setReplyText('');
      applyReplyResponse(data);
      await loadList();
    } finally {
      setSending(false);
    }
  };

  return (
    <main
      className="min-h-[100dvh] text-slate-100 flex flex-col"
      style={{ background: `linear-gradient(160deg, ${BRAND.bg} 0%, #0b1515 60%, ${BRAND.bg} 100%)` }}
    >
      <header
        className={`${chatOpen ? 'hidden lg:block' : ''}`}
        style={{ borderBottom: `1px solid ${BRAND.border}`, background: 'rgba(7,13,13,0.95)', backdropFilter: 'blur(12px)' }}
      >
        {/* Top bar: logo + acciones */}
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          {/* Logo Agentia */}
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/pwa/agentia/icon-192.png"
              alt="Agentia"
              width={40}
              height={40}
              style={{ borderRadius: 12, flexShrink: 0, boxShadow: '0 0 0 1px rgba(255,255,255,0.12)' }}
            />
            <div>
              <p className="text-[15px] font-bold text-white leading-tight tracking-tight">Agentia</p>
              <p className="text-[10px] text-teal-300/70 leading-tight">Bandeja omnicanal</p>
            </div>
          </div>

          {/* Acciones */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void loadList(); if (selectedId) void loadDetail(selectedId); }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-white/5 transition border"
              style={{ borderColor: BRAND.border }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            <a
              href="/agentia-panel/conectar"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-white/5 transition border"
              style={{ borderColor: BRAND.border }}
            >
              <span>Conectar</span>
            </a>
            <a
              href="/agentia-panel/reglas"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-white/5 transition border"
              style={{ borderColor: BRAND.border }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              <span className="hidden sm:inline">Respuestas</span>
            </a>
            <a
              href="/agentia-panel/facturacion"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 hover:bg-white/5 transition border"
              style={{ borderColor: BRAND.border }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
              <span className="hidden sm:inline">Facturación</span>
            </a>
          </div>
        </div>

        {/* Channel tabs con íconos reales */}
        <div className="flex gap-1.5 px-4 pb-3 overflow-x-auto scrollbar-hide">
          {CHANNEL_TABS.map((tab) => {
            const active = channelFilter === tab.id;
            const channelColors: Record<string, string> = {
              all: 'rgba(45,212,191,0.18)',
              whatsapp: 'rgba(37,211,102,0.2)',
              facebook: 'rgba(24,119,242,0.2)',
              instagram: 'rgba(220,39,67,0.2)',
            };
            const channelBorders: Record<string, string> = {
              all: 'rgba(45,212,191,0.5)',
              whatsapp: 'rgba(37,211,102,0.4)',
              facebook: 'rgba(24,119,242,0.5)',
              instagram: 'rgba(220,39,67,0.4)',
            };
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setChannelFilter(tab.id); setSelectedId(null); setDetail(null); }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium transition shrink-0"
                style={{
                  background: active ? channelColors[tab.id] : 'transparent',
                  border: `1px solid ${active ? channelBorders[tab.id] : 'rgba(255,255,255,0.08)'}`,
                  color: active ? '#fff' : 'rgba(255,255,255,0.45)',
                }}
              >
                {tab.icon}
                <span className="text-[13px]">{tab.label}</span>
                {(unreadByChannel[tab.id] ?? 0) > 0 && (
                  <span
                    className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center text-white"
                    style={{ background: '#ef4444', boxShadow: '0 0 0 2px #070d0d' }}
                  >
                    {unreadByChannel[tab.id] > 99 ? '99+' : unreadByChannel[tab.id]}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Embudo de ventas */}
        <div className="flex gap-1.5 px-4 pb-3 overflow-x-auto scrollbar-hide">
          {([
            { id: 'all', label: 'Todos', n: list.length },
            ...embudoEtapas.map((e) => ({ id: e.id, label: e.label, n: list.filter((c) => c.embudo === e.id).length })),
          ] as Array<{ id: StageFilter; label: string; n: number }>).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setStageFilter(t.id); setSelectedId(null); setDetail(null); }}
              className="shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition"
              style={{
                background: stageFilter === t.id ? 'rgba(245,158,11,0.2)' : 'transparent',
                border: `1px solid ${stageFilter === t.id ? 'rgba(245,158,11,0.5)' : 'rgba(255,255,255,0.08)'}`,
                color: stageFilter === t.id ? '#fcd34d' : '#94a3b8',
              }}
            >
              {t.label} · {t.n}
            </button>
          ))}
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-4 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}

      <div className="flex flex-1 min-h-0 flex-col lg:flex-row lg:h-[calc(100dvh-130px)]">
        <aside
          className={`${
            chatOpen ? 'hidden lg:flex' : 'flex'
          } flex-col w-full lg:w-96 border-b lg:border-b-0 lg:border-r overflow-y-auto shrink-0 min-h-0 flex-1 lg:flex-none`}
          style={{ borderColor: BRAND.border, background: BRAND.card }}
        >
          <div
            className="p-3 text-xs text-slate-500 uppercase tracking-wide sticky top-0 z-10 backdrop-blur-sm"
            style={{ background: BRAND.card }}
          >
            {channelFilter === 'all' ? 'Todos los canales' : channelLabel(channelFilter as PanelChannel)} ·{' '}
            {visibleList.length}
          </div>
          {loadingList && list.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">Cargando...</p>
          ) : visibleList.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">
              {channelFilter === 'whatsapp'
                ? 'Sin conversaciones WhatsApp aún.'
                : channelFilter === 'facebook' || channelFilter === 'instagram'
                  ? `Sin conversaciones de ${channelLabel(channelFilter as PanelChannel)} aún.`
                  : 'Sin conversaciones activas.'}
            </p>
          ) : (
            <ul>
              {visibleList.map((c) => {
                const active = c.id === selectedId;
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full text-left px-4 py-3.5 border-b transition ${
                        active ? 'bg-teal-900/25' : 'hover:bg-white/5 active:bg-white/10'
                      }`}
                      style={{ borderColor: BRAND.border }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className={`text-white truncate text-[15px] ${c.unread ? 'font-bold' : 'font-medium'}`}>
                            {c.unread && <span className="inline-block h-2 w-2 rounded-full bg-red-500 mr-1.5 align-middle" />}
                            {c.senderName}
                          </p>
                          {c.channel === 'whatsapp' ? (
                            <p className="text-xs text-slate-500 truncate">{c.senderId}</p>
                          ) : null}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full border ${
                              c.botPaused
                                ? 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                                : 'border-emerald-500/30 text-emerald-300 bg-emerald-500/10'
                            }`}
                          >
                            {c.botPaused ? 'MANUAL' : 'BOT'}
                          </span>
                          {etapaDe(c.embudo) ? (
                            <span
                              className="text-[10px] px-2 py-0.5 rounded-full border"
                              style={{ color: etapaDe(c.embudo)!.color, borderColor: `${etapaDe(c.embudo)!.color}66`, background: `${etapaDe(c.embudo)!.color}1a` }}
                            >
                              {etapaDe(c.embudo)!.label}
                            </span>
                          ) : null}
                          {c.channel !== 'whatsapp' && c.stage === 'lead' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded-full border border-amber-500/40 text-amber-300 bg-amber-500/10">
                              🔥 LEAD
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                            <ChannelIcon channel={c.channel} className="h-3 w-3" />
                            {channelLabel(c.channel)}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-slate-400 mt-1 line-clamp-2">{c.lastMessage || '—'}</p>
                      <p className="text-[11px] text-slate-600 mt-1">{fmtWhen(c.lastMessageAt)}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section
          className={`${
            chatOpen ? 'flex' : 'hidden lg:flex'
          } flex-1 flex-col min-h-0 min-w-0 ${chatOpen ? 'fixed inset-0 z-40 lg:static lg:z-auto' : ''}`}
          style={chatOpen ? { background: BRAND.bg } : undefined}
        >
          {!selectedId ? (
            <div className="flex-1 flex items-center justify-center text-slate-500 text-sm px-6 text-center">
              Selecciona una conversación
            </div>
          ) : (
            <>
              <div
                className="px-3 sm:px-4 py-3 border-b flex items-center gap-2 sm:gap-3 shrink-0"
                style={{ borderColor: BRAND.border, background: 'rgba(0,0,0,0.35)' }}
              >
                <button
                  type="button"
                  onClick={closeChat}
                  className="lg:hidden shrink-0 rounded-lg p-2 -ml-1 hover:bg-white/10 text-slate-200"
                  aria-label="Volver a conversaciones"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="h-10 w-10 rounded-full bg-teal-900/40 flex items-center justify-center shrink-0">
                  <User className="h-5 w-5 text-teal-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-white truncate flex items-center gap-2 text-[15px]">
                    {detail?.senderName ?? selectedSummary?.senderName}
                    <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-normal text-slate-500 border border-white/10 rounded px-1.5 py-0.5">
                      <ChannelIcon channel={activeChannel} className="h-3 w-3" />
                      {channelLabel(activeChannel)}
                    </span>
                  </p>
                  {activeChannel === 'whatsapp' ? (
                    <p className="text-xs text-slate-500 truncate">
                      {detail?.senderId ?? selectedSummary?.senderId}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <select
                    aria-label="Etapa del embudo"
                    value={(detail?.embudoManual ?? selectedSummary?.embudoManual) ? (detail?.embudo ?? selectedSummary?.embudo ?? '') : ''}
                    onChange={(e) => selectedId && void cambiarEmbudo(selectedId, e.target.value || null)}
                    className="max-w-[9.5rem] rounded-lg bg-black/40 border border-white/10 text-slate-200 text-xs px-2 py-2"
                  >
                    <option value="">
                      Auto: {etapaDe(detail?.embudo ?? selectedSummary?.embudo)?.label ?? '—'}
                    </option>
                    {embudoEtapas.map((e) => (
                      <option key={e.id} value={e.id}>{e.label}</option>
                    ))}
                  </select>
                  {!botPaused ? (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void takeControl()}
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs sm:text-sm font-medium disabled:opacity-50"
                    >
                      <Pause className="h-4 w-4" />
                      <span className="hidden sm:inline">Tomar control</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void reactivateBot()}
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-emerald-500/40 text-emerald-300 bg-emerald-500/10 text-xs sm:text-sm font-medium disabled:opacity-50"
                    >
                      <Play className="h-4 w-4" />
                      <span className="hidden sm:inline">Reactivar</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 min-h-0">
                {loadingDetail && !detail ? (
                  <p className="text-sm text-slate-500">Cargando historial...</p>
                ) : !detail?.messages?.length ? (
                  <p className="text-sm text-slate-500">Sin mensajes en esta conversación.</p>
                ) : (
                  detail.messages.map((m, i) => (
                    <PanelMessageBubble
                      key={`${m.at}-${i}-${m.waMessageId || ''}`}
                      message={m}
                      isUser={m.role === 'user'}
                      isAgent={m.role === 'agent'}
                      roleLabel={roleLabel(m.role)}
                      fmtWhen={fmtWhen}
                      userBubbleClass="rounded-tl-sm bg-slate-800/80 text-slate-100"
                      agentBubbleClass="rounded-tr-sm bg-teal-800/50 text-teal-50 border border-teal-600/30"
                      botBubbleClass="rounded-tr-sm bg-slate-700/60 text-slate-200 border border-slate-600/30"
                    />
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              <div
                className="p-3 sm:p-4 border-t shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
                style={{ borderColor: BRAND.border, background: 'rgba(0,0,0,0.35)' }}
              >
                {!botPaused && (
                  <p className="text-xs text-teal-400/80 mb-2">
                    Usa &quot;Tomar control&quot; para pausar el bot y responder manualmente.
                  </p>
                )}
                <PanelReplyComposer
                  replyText={replyText}
                  onReplyTextChange={setReplyText}
                  onSendText={sendReply}
                  onSendFile={sendAttachment}
                  disabled={!botPaused}
                  sending={sending}
                  placeholder={
                    !botPaused
                      ? 'Toma control primero para responder...'
                      : `Escribe tu respuesta por ${channelLabel(activeChannel)}...`
                  }
                  attachHint={
                    botPaused && activeChannel !== 'whatsapp'
                      ? 'En Facebook/Instagram solo se envía texto; los adjuntos se guardan en el historial.'
                      : undefined
                  }
                  accentSendClass="bg-teal-600 hover:bg-teal-500"
                  textareaClass="flex-1 resize-none rounded-xl px-4 py-3 bg-slate-900/80 border border-slate-700 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-50 text-sm min-h-[44px]"
                />
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
