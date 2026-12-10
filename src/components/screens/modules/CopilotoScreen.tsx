// ============================================
// COPILOTO SCREEN - V5 Fase G (P5, plan V5 §6.5) - PalomaGest
// El asistente del palomar: chat en lenguaje natural sobre los datos
// reales de la cuenta, informe semanal de hallazgos, análisis de foto,
// cruce explicado y pronóstico de temporada.
// ============================================
'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  Send,
  Loader2,
  Lock,
  MessageCircle,
  CalendarClock,
  Camera,
  Dna,
  TrendingUp,
  Bot,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { useI18n } from '@/lib/i18n-store';
import { apiFetch } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';

// ============================================
// Tipos de las respuestas del copiloto
// ============================================
interface ChatMessage {
  role: 'user' | 'copilot';
  text: string;
  intentLabel?: string;
  latencyMs?: number;
}

interface InsightData {
  isoWeek: string;
  signals: {
    capturesTrend: string;
    inbreedingAlert: string;
    withdrawalAlert: string;
  };
}

interface PhotoReviewData {
  verdict: string;
  tips: string[];
}

interface CrossingData {
  pigeonName: string;
  text: string;
  recommendations: {
    candidateName: string;
    expectedCoi: number;
    riskLevel: string;
    explanation: string;
  }[];
}

interface ForecastData {
  seasonName: string;
  text: string;
}

// ============================================
// Pantalla principal
// ============================================
export function CopilotoScreen() {
  const { t, locale } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const [activeTab, setActiveTab] = useState('chat');

  // Chat (P5-1)
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [quotaRemaining, setQuotaRemaining] = useState<number | null>(null);
  const [proLocked, setProLocked] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendQuestion = useCallback(async () => {
    const trimmed = question.trim();
    if (!trimmed || sending) return;
    haptic.tick();
    setSending(true);
    setMessages((m) => [...m, { role: 'user', text: trimmed }]);
    setQuestion('');
    try {
      const res = await apiFetch('/api/copilot/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });
      if (res.status === 402) {
        setProLocked(true);
        setMessages((m) => [...m, { role: 'copilot', text: t('copilot.proGate') }]);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setMessages((m) => [...m, { role: 'copilot', text: `⚠️ ${data.error}` }]);
        return;
      }
      setMessages((m) => [
        ...m,
        {
          role: 'copilot',
          text: data.text,
          intentLabel: data.intentLabel,
          latencyMs: data.latencyMs,
        },
      ]);
      if (data.quota) setQuotaRemaining(data.quota.remaining);
    } catch {
      setMessages((m) => [...m, { role: 'copilot', text: t('copilot.netError') }]);
    } finally {
      setSending(false);
    }
  }, [question, sending, locale]);

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Encabezado */}
      <div className="px-5 sm:px-8 lg:px-12 pt-6 pb-4">
        <div className="flex items-center gap-3 mb-2">
          <div className="size-11 rounded-2xl bg-gradient-to-br from-violet-600 to-fuchsia-600 flex items-center justify-center shadow-lg">
            <Bot className="size-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight">{t('copilot.title')}</h1>
            <p className="text-xs text-muted-foreground">{t('copilot.subtitle')}</p>
          </div>
        </div>
        {quotaRemaining !== null && !proLocked && (
          <p className="text-[10px] text-muted-foreground">
            {t('copilot.quotaLeft').replace('{n}', String(quotaRemaining))}
          </p>
        )}
      </div>

      {/* Candado Pro */}
      {proLocked && (
        <div className="mx-5 sm:mx-8 lg:mx-12 glass-card p-5 text-center space-y-3">
          <Lock className="size-8 mx-auto text-primary" />
          <p className="text-sm font-bold">{t('copilot.proGateTitle')}</p>
          <Button onClick={() => navigate('licencia')} className="rounded-xl font-black">
            {t('copilot.upgrade')}
          </Button>
        </div>
      )}

      {!proLocked && (
        <Tabs value={activeTab} onValueChange={(v) => { haptic.tick(); setActiveTab(v); }} className="px-5 sm:px-8 lg:px-12">
          <TabsList className="grid w-full grid-cols-4 bg-muted/30 p-1 h-11 rounded-xl">
            <TabsTrigger value="chat" className="rounded-lg text-[9px] font-black uppercase tracking-wider">
              <MessageCircle className="size-3" /> {t('copilot.tabChat')}
            </TabsTrigger>
            <TabsTrigger value="insights" className="rounded-lg text-[9px] font-black uppercase tracking-wider">
              <CalendarClock className="size-3" /> {t('copilot.tabInsights')}
            </TabsTrigger>
            <TabsTrigger value="tools" className="rounded-lg text-[9px] font-black uppercase tracking-wider">
              <Sparkles className="size-3" /> {t('copilot.tabTools')}
            </TabsTrigger>
            <TabsTrigger value="privacy" className="rounded-lg text-[9px] font-black uppercase tracking-wider">
              <AlertTriangle className="size-3" /> {t('copilot.tabPrivacy')}
            </TabsTrigger>
          </TabsList>

          {/* ================= CHAT (P5-1) ================= */}
          <TabsContent value="chat" className="mt-4 space-y-4">
            <div className="glass-card p-4 space-y-3 max-h-[55vh] overflow-y-auto">
              {messages.length === 0 && (
                <div className="text-center py-8 space-y-2">
                  <Sparkles className="size-8 mx-auto text-primary/60" />
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">{t('copilot.chatIntro')}</p>
                </div>
              )}
              {messages.map((msg, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-line ${
                      msg.role === 'user'
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/50'
                    }`}
                  >
                    {msg.text}
                    {msg.role === 'copilot' && msg.intentLabel && (
                      <p className="mt-2 text-[9px] text-muted-foreground uppercase tracking-widest">
                        {msg.intentLabel}
                        {typeof msg.latencyMs === 'number' ? ` · ${(msg.latencyMs / 1000).toFixed(1)}s` : ''}
                      </p>
                    )}
                  </div>
                </motion.div>
              ))}
              {sending && (
                <div className="flex justify-start">
                  <div className="bg-muted/50 rounded-2xl px-4 py-3">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="flex gap-2">
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendQuestion();
                  }
                }}
                placeholder={t('copilot.chatPlaceholder')}
                maxLength={500}
                disabled={sending}
                className="rounded-xl"
              />
              <Button
                onClick={() => void sendQuestion()}
                disabled={sending || question.trim().length === 0}
                className="rounded-xl size-10 p-0"
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </Button>
            </div>
            <p className="text-[9px] text-muted-foreground">
              {t('copilot.privacyNote')}
            </p>
          </TabsContent>

          {/* ============ INFORME SEMANAL (P5-2) ============ */}
          <TabsContent value="insights" className="mt-4 space-y-4">
            <InsightsPanel onPro={() => setProLocked(true)} />
          </TabsContent>

          {/* ======== HERRAMIENTAS: FOTO / CRUCE / PRONÓSTICO ======== */}
          <TabsContent value="tools" className="mt-4 space-y-4">
            <PhotoTool />
            <CrossingTool />
            <ForecastTool />
          </TabsContent>

          {/* ============ PRIVACIDAD (documentación §7.4) ============ */}
          <TabsContent value="privacy" className="mt-4 space-y-3">
            <div className="glass-card p-5 space-y-3 text-sm text-muted-foreground">
              <p className="font-bold text-foreground">{t('copilot.privacyTitle')}</p>
              <p>{t('copilot.privacy1')}</p>
              <p>{t('copilot.privacy2')}</p>
              <p>{t('copilot.privacy3')}</p>
              <p>{t('copilot.privacy4')}</p>
            </div>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ============================================
// Panel del informe semanal (P5-2)
// ============================================
function InsightsPanel({ onPro }: { onPro: () => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<InsightData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/copilot/insights');
        if (res.status === 402) {
          onPro();
          return;
        }
        if (!res.ok) throw new Error();
        const json = await res.json();
        if (!cancelled) setData(json);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [onPro]);

  if (loading) return <Skeleton className="h-48 rounded-2xl" />;
  if (failed) {
    return (
      <div className="glass-card p-5 text-center">
        <p className="text-sm text-muted-foreground">{t('copilot.insightsError')}</p>
      </div>
    );
  }
  if (!data) return null;

  const rows = [
    { icon: TrendingUp, label: t('copilot.signalCaptures'), text: data.signals.capturesTrend },
    { icon: Dna, label: t('copilot.signalInbreeding'), text: data.signals.inbreedingAlert },
    { icon: CalendarClock, label: t('copilot.signalWithdrawal'), text: data.signals.withdrawalAlert },
  ];

  return (
    <div className="glass-card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-4 text-primary" />
          <h3 className="font-black text-sm">{t('copilot.insightsTitle')}</h3>
        </div>
        <span className="text-[9px] font-black text-muted-foreground uppercase">{data.isoWeek}</span>
      </div>
      {rows.map((r) => (
        <div key={r.label} className="space-y-1">
          <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <r.icon className="size-3" /> {r.label}
          </p>
          <p className="text-sm leading-relaxed">{r.text}</p>
        </div>
      ))}
      <p className="text-[9px] text-muted-foreground">{t('copilot.insightsBotNote')}</p>
    </div>
  );
}

// ============================================
// Herramienta: análisis de foto (P5-3)
// ============================================
function PhotoTool() {
  const { t } = useI18n();
  const [result, setResult] = useState<PhotoReviewData | null>(null);
  const [busy, setBusy] = useState(false);

  const analyze = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await apiFetch('/api/copilot/photo', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error);
        return;
      }
      setResult(data);
    } catch {
      toast.error(t('copilot.photoError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Camera className="size-4 text-primary" />
        <h3 className="font-black text-sm">{t('copilot.photoTitle')}</h3>
      </div>
      <p className="text-xs text-muted-foreground">{t('copilot.photoDesc')}</p>
      <label className="block">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void analyze(f);
          }}
        />
        <span className="inline-flex items-center gap-2 rounded-xl bg-muted/60 px-4 py-2 text-xs font-bold cursor-pointer hover:bg-muted transition-colors">
          {busy ? <Loader2 className="size-3 animate-spin" /> : <Camera className="size-3" />}
          {t('copilot.photoPick')}
        </span>
      </label>
      {result && (
        <div className="space-y-2 pt-1">
          <p className="text-sm">{result.verdict}</p>
          <ul className="space-y-1">
            {result.tips.map((tip, i) => (
              <li key={i} className="text-xs text-muted-foreground flex gap-2">
                <span className="text-primary">→</span> {tip}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ============================================
// Herramienta: cruce explicado (P5-4)
// ============================================
function CrossingTool() {
  const { t } = useI18n();
  const [pigeonName, setPigeonName] = useState('');
  const [result, setResult] = useState<CrossingData | null>(null);
  const [busy, setBusy] = useState(false);
  const [pigeons, setPigeons] = useState<{ id: string; name: string }[] | null>(null);

  // Elegibles del usuario (mismo endpoint que usa el planificador de la
  // Fase B — nombres para el autocompletado del copiloto).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/pigeons/eligible');
        if (!res.ok) return;
        const data = await res.json();
        const list = (Array.isArray(data) ? data : data.pigeons ?? data.eligible ?? []) as { id: string; name: string }[];
        if (!cancelled) setPigeons(list);
      } catch {
        // Sin elegibles: la herramienta muestra el estado vacío igual
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const explain = async (pigeonId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/copilot/crossing?pigeon=${encodeURIComponent(pigeonId)}`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error);
        return;
      }
      setResult(data);
    } catch {
      toast.error(t('copilot.crossingError'));
    } finally {
      setBusy(false);
    }
  };

  const matches = (pigeons ?? [])
    .filter((p) => p.name.toLowerCase().includes(pigeonName.toLowerCase()))
    .slice(0, 6);

  return (
    <div className="glass-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Dna className="size-4 text-primary" />
        <h3 className="font-black text-sm">{t('copilot.crossingTitle')}</h3>
      </div>
      <p className="text-xs text-muted-foreground">{t('copilot.crossingDesc')}</p>
      <Input
        value={pigeonName}
        onChange={(e) => setPigeonName(e.target.value)}
        placeholder={t('copilot.crossingPlaceholder')}
        className="rounded-xl"
      />
      {pigeonName && matches.length > 0 && (
        <div className="space-y-1">
          {matches.map((p) => (
            <button
              key={p.id}
              onClick={() => void explain(p.id)}
              disabled={busy}
              className="w-full text-left rounded-lg px-3 py-2 text-xs hover:bg-muted/60 transition-colors flex items-center justify-between"
            >
              <span>{p.name}</span>
              {busy ? <Loader2 className="size-3 animate-spin" /> : <span className="text-primary">→</span>}
            </button>
          ))}
        </div>
      )}
      {result && (
        <div className="space-y-2 pt-1">
          <p className="text-sm whitespace-pre-line">{result.text}</p>
          {result.recommendations.map((r, i) => (
            <div key={i} className="rounded-xl bg-muted/40 p-3 space-y-1">
              <p className="text-xs font-bold">
                {r.candidateName} · COI {(r.expectedCoi * 100).toFixed(2)} %
              </p>
              <p className="text-xs text-muted-foreground">{r.explanation}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================
// Herramienta: pronóstico de temporada (P5-5)
// ============================================
function ForecastTool() {
  const { t } = useI18n();
  const [result, setResult] = useState<ForecastData | null>(null);
  const [busy, setBusy] = useState(false);
  const [seasons, setSeasons] = useState<{ id: string; name: string }[] | null>(null);

  // Temporadas del usuario (mismo endpoint del módulo Capturas D).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch('/api/seasons');
        if (!res.ok) return;
        const data = await res.json();
        const list = (Array.isArray(data) ? data : data.seasons ?? []) as { id: string; name: string }[];
        if (!cancelled) setSeasons(list);
      } catch {
        // Sin temporadas: la herramienta muestra el estado vacío igual
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const project = async (seasonId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/copilot/forecast?season=${encodeURIComponent(seasonId)}`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error);
        return;
      }
      setResult({ seasonName: data.season?.name ?? '', text: data.text });
    } catch {
      toast.error(t('copilot.forecastError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="glass-card p-5 space-y-3">
      <div className="flex items-center gap-2">
        <TrendingUp className="size-4 text-primary" />
        <h3 className="font-black text-sm">{t('copilot.forecastTitle')}</h3>
      </div>
      <p className="text-xs text-muted-foreground">{t('copilot.forecastDesc')}</p>
      {(seasons ?? []).length === 0 && (
        <p className="text-xs text-muted-foreground">{t('copilot.forecastNoSeasons')}</p>
      )}
      {(seasons ?? []).slice(0, 5).map((s) => (
        <button
          key={s.id}
          onClick={() => void project(s.id)}
          disabled={busy}
          className="w-full text-left rounded-lg px-3 py-2 text-xs hover:bg-muted/60 transition-colors flex items-center justify-between"
        >
          <span>{s.name}</span>
          {busy ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3 text-primary" />}
        </button>
      ))}
      {result && (
        <div className="rounded-xl bg-muted/40 p-3">
          <p className="text-sm whitespace-pre-line">{result.text}</p>
        </div>
      )}
    </div>
  );
}
