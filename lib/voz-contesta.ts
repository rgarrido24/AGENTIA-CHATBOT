/**
 * Agentia Contesta: respuestas por nota de voz en Instagram y Messenger.
 *
 * - generarNotaDeVoz: texto → voz con Gemini TTS (PCM 24 kHz) → WAV.
 * - subirNotaDeVoz: sube el WAV a Cloudinary (resource_type video) y devuelve su URL pública.
 * - enviarNotaDeVoz: manda el audio por la Send API de Meta (attachment type "audio"; IG acepta aac, m4a, wav, mp4).
 * - transcribirNotaDeVoz: nota de voz entrante → texto, para que el bot la entienda.
 *
 * Se activa por negocio con `vozContesta.activa` en business_configs.
 */
import { createHash } from 'crypto';

export type VozContestaConfig = {
  /** Activa las respuestas con nota de voz. */
  activa?: boolean;
  /** Canales donde se manda voz (por defecto: instagram y facebook). */
  canales?: Array<'instagram' | 'facebook'>;
  /** Voz de Gemini TTS (por defecto «Kore»). */
  voz?: string;
  /** Cómo debe sonar (se le da a la voz como indicación). */
  estilo?: string;
  /** true: si la nota de voz sale bien, el texto solo se manda si trae links. */
  soloVoz?: boolean;
  /** Entender notas de voz entrantes (por defecto true si activa). */
  escuchar?: boolean;
};

const TTS_MODEL = () => process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-2.5-flash-preview-tts';
const STT_MODEL = () => process.env.GEMINI_STT_MODEL?.trim() || 'gemini-2.5-flash';
const MAX_CARACTERES = 700;

function geminiKey(): string {
  const k = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!k) throw new Error('GEMINI_API_KEY no configurada');
  return k.trim();
}

export function vozActiva(cfg: { vozContesta?: VozContestaConfig } | null | undefined, platform: string): boolean {
  const v = cfg?.vozContesta;
  if (!v?.activa) return false;
  const canales = v.canales?.length ? v.canales : ['instagram', 'facebook'];
  return (canales as string[]).includes(platform);
}

export function escuchaActiva(cfg: { vozContesta?: VozContestaConfig } | null | undefined): boolean {
  const v = cfg?.vozContesta;
  return Boolean(v?.activa && v.escuchar !== false);
}

const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(?:com|mx|app|software|net|org|io)(?:\/\S*)?/gi;

/** Los links que trae la respuesta (en voz no se pueden decir: van por texto). */
export function linksDe(texto: string): string[] {
  return Array.from(new Set(texto.match(URL_RE) ?? []));
}

/** Lo que dice la voz: sin links, emojis, asteriscos ni viñetas. */
export function textoParaVoz(texto: string): string {
  let t = texto.replace(URL_RE, ' ');
  t = t.replace(/[*_~`#>]/g, ' ');
  t = t.replace(/^\s*[-•·]\s+/gm, '');
  t = t.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '');
  t = t.replace(/\s+([,.;:!?])/g, '$1').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  if (t.length > MAX_CARACTERES) {
    const corte = t.lastIndexOf('.', MAX_CARACTERES);
    t = t.slice(0, corte > 200 ? corte + 1 : MAX_CARACTERES);
  }
  return t;
}

function pcmAWav(pcm: Buffer, sampleRate = 24000, canales = 1, bits = 16): Buffer {
  const h = Buffer.alloc(44);
  const byteRate = (sampleRate * canales * bits) / 8;
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(canales, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(byteRate, 28); h.writeUInt16LE((canales * bits) / 8, 32); h.writeUInt16LE(bits, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Texto → WAV con Gemini TTS (un reintento si Google falla o no devuelve audio). */
export async function generarNotaDeVoz(texto: string, opts: { voz?: string; estilo?: string } = {}): Promise<Buffer> {
  try {
    return await generarNotaDeVozUnaVez(texto, opts);
  } catch (e) {
    console.log('[VOZ] TTS falló, se reintenta', e);
    await new Promise((r) => setTimeout(r, 2500));
    return generarNotaDeVozUnaVez(texto, opts);
  }
}

async function generarNotaDeVozUnaVez(texto: string, opts: { voz?: string; estilo?: string } = {}): Promise<Buffer> {
  const estilo = opts.estilo?.trim() || 'Habla en español de México, cálido, natural y con buena energía, como quien atiende un negocio por mensaje de voz';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL()}:generateContent?key=${encodeURIComponent(geminiKey())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${estilo}:\n${texto}` }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voz?.trim() || 'Kore' } } },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini TTS ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const json: any = await res.json();
  const part = json?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
  const data = part?.inlineData?.data as string | undefined;
  if (!data) throw new Error('Gemini TTS no devolvió audio');
  const mime = String(part.inlineData.mimeType || '');
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] || 24000);
  return pcmAWav(Buffer.from(data, 'base64'), rate);
}

function cloudinaryCreds() {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const key = process.env.CLOUDINARY_API_KEY?.trim();
  const secret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloud || !key || !secret) throw new Error('Cloudinary no configurado');
  return { cloud, key, secret };
}

async function subirACloudinary(wav: Buffer, folder: string, format?: string): Promise<string> {
  const { cloud, key, secret } = cloudinaryCreds();
  const timestamp = Math.round(Date.now() / 1000);
  const params: Record<string, string | number> = { folder, timestamp, ...(format ? { format } : {}) };
  const firma = createHash('sha1')
    .update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&') + secret)
    .digest('hex');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'nota.wav');
  form.append('api_key', key);
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('signature', firma);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/video/upload`, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`Cloudinary ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const json: any = await res.json();
  if (!json?.secure_url) throw new Error('Cloudinary no devolvió URL');
  return String(json.secure_url);
}

/** Sube el audio a Cloudinary, guardado ya comprimido (m4a, ~10 veces más ligero); si no se puede, en WAV. */
export async function subirNotaDeVoz(wav: Buffer, folder = CARPETA): Promise<string> {
  try {
    return await subirACloudinary(wav, folder, 'm4a');
  } catch (e) {
    console.log('[VOZ] m4a no se pudo, se sube WAV', e);
    return subirACloudinary(wav, folder);
  }
}

const CARPETA = 'agentia-contesta';
const DIAS_GUARDADO = 3;
let ultimaLimpieza = 0;

/** Borra de Cloudinary las notas de voz de más de 3 días (como mucho una vez cada 6 h). No lanza errores. */
export async function limpiarNotasViejas(): Promise<void> {
  const ahora = Date.now();
  if (ahora - ultimaLimpieza < 6 * 3600_000) return;
  ultimaLimpieza = ahora;
  try {
    const { cloud, key, secret } = cloudinaryCreds();
    const auth = 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64');
    const limite = ahora - DIAS_GUARDADO * 86400_000;
    let cursor: string | undefined;
    let borradas = 0;
    for (let vuelta = 0; vuelta < 10; vuelta++) {
      const q = new URLSearchParams({ prefix: `${CARPETA}/`, max_results: '100', ...(cursor ? { next_cursor: cursor } : {}) });
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/resources/video/upload?${q}`, { headers: { Authorization: auth } });
      if (!res.ok) throw new Error(`listar ${res.status}`);
      const json: any = await res.json();
      const viejas: string[] = (json?.resources ?? [])
        .filter((r: any) => Date.parse(r?.created_at) < limite)
        .map((r: any) => String(r.public_id));
      if (viejas.length) {
        const d = new URLSearchParams();
        viejas.forEach((id) => d.append('public_ids[]', id));
        const del = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/resources/video/upload?${d}`, { method: 'DELETE', headers: { Authorization: auth } });
        if (del.ok) borradas += viejas.length;
      }
      cursor = json?.next_cursor;
      if (!cursor) break;
    }
    if (borradas) console.log(`[VOZ] limpieza: ${borradas} notas viejas borradas`);
  } catch (e) {
    console.log('[VOZ] limpieza FALLO', e);
  }
}

/** Manda el audio por la Send API (Instagram o Messenger). */
export async function enviarNotaDeVoz(params: { accessToken: string; recipientId: string; audioUrl: string }): Promise<void> {
  const url = `https://graph.facebook.com/v20.0/me/messages?access_token=${encodeURIComponent(params.accessToken)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_type: 'RESPONSE',
      recipient: { id: params.recipientId },
      message: { attachment: { type: 'audio', payload: { url: params.audioUrl, is_reusable: false } } },
    }),
  });
  if (!res.ok) throw new Error(`Send API audio ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
}

/** Todo junto: genera, sube y manda. Devuelve la URL del audio o lanza error. */
export async function contestarConVoz(params: {
  accessToken: string;
  recipientId: string;
  texto: string;
  config?: VozContestaConfig;
}): Promise<string> {
  const dicho = textoParaVoz(params.texto);
  if (dicho.length < 2) throw new Error('nada que decir en voz');
  const wav = await generarNotaDeVoz(dicho, { voz: params.config?.voz, estilo: params.config?.estilo });
  const audioUrl = await subirNotaDeVoz(wav);
  try {
    await enviarNotaDeVoz({ accessToken: params.accessToken, recipientId: params.recipientId, audioUrl });
  } catch (e) {
    if (!/.m4a$/i.test(audioUrl)) throw e;
    console.log('[VOZ] m4a rechazado, se reintenta en WAV', e);
    const wavUrl = audioUrl.replace(/.m4a$/i, '.wav');
    await enviarNotaDeVoz({ accessToken: params.accessToken, recipientId: params.recipientId, audioUrl: wavUrl });
    void limpiarNotasViejas();
    return wavUrl;
  }
  void limpiarNotasViejas();
  return audioUrl;
}

/** Nota de voz entrante → texto (Gemini). */
export async function transcribirNotaDeVoz(base64: string, mimeType: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${STT_MODEL()}:generateContent?key=${encodeURIComponent(geminiKey())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: 'Transcribe exactamente lo que dice esta nota de voz, en el idioma en que se habla. Devuelve solo la transcripción, sin comillas ni comentarios.' },
          { inlineData: { mimeType: mimeType || 'audio/mp4', data: base64 } },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`Gemini STT ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const json: any = await res.json();
  const txt = (json?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? '').join(' ').trim();
  return txt;
}
