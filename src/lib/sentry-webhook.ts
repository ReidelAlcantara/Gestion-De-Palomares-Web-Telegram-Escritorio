// ============================================
// SENTRY → TELEGRAM: formato del mensaje (server-only)
// ============================================
// Da formato al payload de los webhooks de Sentry (issue resource:
// action "created"/"resolved"/"unresolved") para notificar al dueño
// de la app por el bot de Telegram, reutilizando sendTelegramMessage
// (mismo canal que las alertas de CI y del health-monitor).
//
// Por qué ESTE formato y no el crudo de Sentry:
//  - El payload real de event_alert/issue incluye contexts, request
//    headers y user — PII y ruido que no debe viajar a un chat de
//    Telegram ni quedar en logs. Aquí solo se extraen los campos
//    necesarios para decidir si miras el issue YA o puede esperar.
//  - El Markdown legacy de Telegram se rompe con `_ * ` [`
//    (hallazgo T-1a): todo valor dinámico pasa por el escape.
// ============================================

import { escapeTelegramMarkdown } from './telegram-notify';

/** Nivel → emoji (fatal primero: el orden no importa, es un map). */
const LEVEL_EMOJI: Record<string, string> = {
  fatal: '💀',
  error: '❌',
  warning: '⚠️',
  info: 'ℹ️',
  debug: '🔍',
};

/** action del webhook → línea de título del mensaje. */
const ACTION_TITLE: Record<string, string> = {
  created: '🆕 NUEVO ERROR en PalomaGest',
  resolved: '✅ Error RESUELTO en PalomaGest',
  unresolved: '🔁 Error REAPERTO (regresión) en PalomaGest',
  assigned: '👤 Error ASIGNADO en PalomaGest',
  archived: '📦 Error ARCHIVADO en PalomaGest',
  triggered: '🚨 ALERTA Sentry en PalomaGest',
};

// ============================================
// Tipos mínimos del payload (solo lo que se consume — el resto
// se ignora a propósito; ver comentario de PII arriba)
// ============================================
export interface SentryIssueFields {
  id?: string;
  shortId?: string;
  title?: string;
  culprit?: string;
  permalink?: string;
  web_url?: string;
  url?: string;
  level?: string;
  status?: string;
  substatus?: string;
  count?: string | number;
  userCount?: number;
  firstSeen?: string;
  lastSeen?: string;
  project?: { name?: string; slug?: string };
  logger?: string;
}

export interface SentryWebhookPayload {
  action?: string;
  data?: {
    issue?: SentryIssueFields;
    event?: {
      event_id?: string;
      issue_id?: string;
      title?: string;
      culprit?: string;
      level?: string;
      web_url?: string;
      issue_url?: string;
      logger?: string;
      environment?: string;
      release?: string | null;
    };
    triggered_rule?: string;
  };
}

/** URL del issue: permalink (issue webhook) o web_url (event_alert). */
function issueLink(issue: SentryIssueFields, eventUrl?: string): string {
  return issue.permalink || issue.web_url || issue.url || eventUrl || '';
}

/** Fecha "hace X" compacta para firstSeen/lastSeen (sin dependencias). */
function shortAgo(iso?: string): string {
  if (!iso) return '?';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '?';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (mins < 1) return 'ahora';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} d`;
}

// ============================================
// buildSentryTelegramMessage
// ============================================
/**
 * Construye el mensaje de Telegram (Markdown legacy) para un
 * webhook de Sentry. Devuelve '' si el payload no tiene nada
 * útil (el llamador no debe enviar nada en ese caso).
 *
 * @param payload  cuerpo parseado del webhook
 * @param appName  nombre corto de la app para el título (p. ej. 'PalomaGest')
 */
export function buildSentryTelegramMessage(
  payload: SentryWebhookPayload,
  appName: string
): string {
  const action = payload.action || 'triggered';
  const issue = payload.data?.issue;
  const event = payload.data?.event;

  const title =
    ACTION_TITLE[action]?.replace('PalomaGest', appName) ||
    `🔔 Sentry (${appName}): ${action}`;

  // Sin issue ni event no hay nada que reportar
  if (!issue && !event) return '';

  const level = (issue?.level || event?.level || 'error').toLowerCase();
  const emoji = LEVEL_EMOJI[level] || '❌';
  const lines: string[] = [`${emoji} *${title}*`];

  // Error principal (título + culpable) — escapado (T-1a)
  const errorTitle = issue?.title || event?.title || 'Error desconocido';
  lines.push(`Error: ${escapeTelegramMarkdown(String(errorTitle).slice(0, 200))}`);

  const culprit = issue?.culprit || event?.culprit;
  if (culprit) {
    lines.push(`Lugar: ${escapeTelegramMarkdown(String(culprit).slice(0, 150))}`);
  }

  if (issue?.shortId) {
    lines.push(`ID: ${escapeTelegramMarkdown(String(issue.shortId))}`);
  }

  // Proyecto/entorno
  const projectName = issue?.project?.name || issue?.project?.slug;
  if (projectName) {
    lines.push(`Proyecto: ${escapeTelegramMarkdown(String(projectName))}`);
  }

  // Impacto (issue resource): nº de eventos y usuarios afectados
  const count = issue?.count != null ? Number(issue.count) : NaN;
  if (Number.isFinite(count) && count > 0) {
    const users = issue?.userCount;
    const usersTxt = Number.isFinite(users) && users != null ? ` · ${users} usuarios` : '';
    lines.push(`Eventos: ${count}${usersTxt}`);
  }

  // Contexto: última vez visto
  const lastSeen = issue?.lastSeen;
  if (lastSeen) {
    lines.push(`Último: ${shortAgo(lastSeen)}`);
  }

  // Regla que disparó la alerta (event_alert resource)
  const rule = payload.data?.triggered_rule;
  if (rule) {
    lines.push(`Regla: ${escapeTelegramMarkdown(String(rule).slice(0, 100))}`);
  }

  // Enlace al issue en Sentry (la parte más importante: llegar en
  // un tap al stacktrace completo)
  const link = issueLink(issue || {}, event?.web_url);
  if (link) {
    lines.push(`🔗 ${link}`);
  }

  return lines.join('\n');
}
