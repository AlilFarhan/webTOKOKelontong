const N8N_PROD_WEBHOOK_URL =
  'https://otomasi-n8n.skup2t.easypanel.host/webhook/b253c773-5d79-4792-b7ed-59978120f20b';

interface VercelLikeRequest {
  method?: string;
  body?: unknown;
}

interface VercelLikeResponse {
  status: (code: number) => VercelLikeResponse;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: (chunk?: string) => void;
}

interface N8nRequestPayload {
  chatInput?: string;
  message?: string;
  sessionId?: string;
  source?: string;
}

const WEBHOOK_PARENTHETICAL_RE = /\([^)]*webhook[^)]*\)/gi;
const WEBHOOK_SENTENCE_RE =
  /(?:^|\s)(?:[^.!?\n]*\bwebhook\b[^.!?\n]*[.!?]?)/gi;
const WEBHOOK_FOLLOWUP_RE =
  /(?:^|\s)(?:[^.!?\n]*(?:tautan|link)\s+(?:tadi|tersebut|itu)[^.!?\n]*(?:tidak bisa|tidak saya|akses|buka|abaikan)[^.!?\n]*[.!?]?)/gi;

function sanitizeBotReply(text: string): string {
  const original = (text || '').trim();
  if (!original) return '';

  const cleanedParagraphs = original
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => {
      const trimmed = paragraph.trim();
      if (!trimmed) return '';

      const rawHasWebhook = /\bwebhook\b/i.test(trimmed);
      const withoutParen = trimmed.replace(WEBHOOK_PARENTHETICAL_RE, '').trim();
      if (!withoutParen) return '';

      const mentionsLinkDisclaimer =
        /(?:tautan|link)/i.test(trimmed) &&
        /(?:tidak bisa|tidak saya|akses|buka|abaikan|lampir|sertakan|mengirimkan sebuah tautan|mengirimkan link)/i.test(
          trimmed
        );

      if (!rawHasWebhook && !mentionsLinkDisclaimer) {
        return withoutParen;
      }

      if (withoutParen.includes('|') || /^\s*[-*•\d]+[.)]?\s/m.test(withoutParen)) {
        return trimmed
          .split('\n')
          .filter(
            (line) =>
              !/\bwebhook\b/i.test(line) &&
              !(/(?:tautan|link)/i.test(line) && /(?:tidak bisa|tidak saya|akses|buka|lampir|sertakan)/i.test(line))
          )
          .join('\n')
          .trim();
      }

      const sentences = trimmed.split(/(?<=[.!?])\s+/);
      const kept = sentences.filter((sentence) => {
        const s = sentence.trim();
        if (!s) return false;
        if (/\bwebhook\b/i.test(s)) return false;
        if (
          /(?:tautan|link)/i.test(s) &&
          /(?:tidak bisa|tidak saya|akses|buka|abaikan|lampir|sertakan|mengirimkan|sistem)/i.test(s)
        ) {
          return false;
        }
        if (
          /^(?:kalau|jika|mau|apakah|ada yang bisa)[^.!?\n]*(?:link|tautan|hal)\s+(?:itu|tersebut|tadi)/i.test(
            s
          )
        ) {
          return false;
        }
        return true;
      });

      return kept
        .join(' ')
        .replace(WEBHOOK_SENTENCE_RE, ' ')
        .replace(WEBHOOK_FOLLOWUP_RE, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([,.;!?])/g, '$1')
        .trim();
    })
    .filter((p) => p.length > 0);

  const result = cleanedParagraphs.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  return result || original;
}

function extractN8nReply(payload: unknown): string {
  if (payload === null || payload === undefined) return '';
  if (typeof payload === 'string') return sanitizeBotReply(payload);
  if (Array.isArray(payload)) {
    return payload.length > 0 ? extractN8nReply(payload[0]) : '';
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const keys = ['output', 'reply', 'response', 'text', 'message', 'answer', 'content'];
    for (const key of keys) {
      const val = record[key];
      if (typeof val === 'string' && val.trim()) {
        return sanitizeBotReply(val);
      }
    }
    if (record.data !== undefined) {
      const nested = extractN8nReply(record.data);
      if (nested) return nested;
    }
    if (record.json !== undefined) {
      const n8nJson = extractN8nReply(record.json);
      if (n8nJson) return n8nJson;
    }
  }
  return '';
}

function parseBodySafe(rawText: string): unknown {
  if (!rawText) return '';
  try {
    return JSON.parse(rawText);
  } catch {
    return rawText;
  }
}

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({
      ok: false,
      status: 405,
      errorMessage: 'Method tidak diizinkan. Gunakan POST.',
    });
    return;
  }

  try {
    let input: N8nRequestPayload = {};
    if (typeof req.body === 'string') {
      try {
        input = JSON.parse(req.body) as N8nRequestPayload;
      } catch {
        input = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      input = req.body as N8nRequestPayload;
    }

    const text = (input.chatInput ?? input.message ?? '').toString().trim();
    if (!text) {
      res.status(400).json({
        ok: false,
        status: 400,
        reply: '',
        errorMessage: 'Pesan tidak boleh kosong.',
      });
      return;
    }

    const sessionId =
      typeof input.sessionId === 'string' && input.sessionId.trim()
        ? input.sessionId.trim()
        : `seulanga-${Date.now()}`;
    const source =
      typeof input.source === 'string' && input.source.trim()
        ? input.source.trim()
        : 'toko-kelontong-seulanga-web';

    const response = await fetch(N8N_PROD_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
      },
      body: JSON.stringify({
        chatInput: text,
        message: text,
        sessionId,
        source,
      }),
      signal:
        typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? AbortSignal.timeout(45000)
          : undefined,
    });

    const rawText = await response.text();
    const parsed = parseBodySafe(rawText);

    if (response.ok) {
      const reply =
        extractN8nReply(parsed) ||
        'Pesan Anda sudah diterima oleh Asisten Toko Seulanga.';
      res.status(200).json({
        ok: true,
        status: response.status,
        reply,
        raw: parsed,
      });
      return;
    }

    res.status(response.status).json({
      ok: false,
      status: response.status,
      reply: '',
      raw: parsed,
      errorMessage: `Gagal memproses permintaan asisten (HTTP ${response.status}). Silakan coba lagi atau hubungi WhatsApp 0812-6900-1234.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Koneksi gagal';
    res.status(502).json({
      ok: false,
      status: 502,
      reply: '',
      raw: { message },
      errorMessage:
        'Gagal terhubung ke Asisten Toko. Silakan coba lagi atau hubungi WhatsApp 0812-6900-1234.',
    });
  }
}
