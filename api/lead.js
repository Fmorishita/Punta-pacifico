/**
 * POST /api/lead
 * Recibe los formularios de la web y le manda el lead por correo al asesor con Resend.
 *
 * Variables de entorno (Vercel → Settings → Environment Variables):
 *   RESEND_API_KEY    clave de https://resend.com/api-keys
 *   LEAD_TO_EMAIL     correo donde llegan los leads (uno o varios separados por coma).
 *                     Sin dominio verificado en Resend, solo se puede enviar al correo de tu cuenta de Resend.
 *   LEAD_FROM         (opcional) remitente. Por defecto "Punta Pacífico <onboarding@resend.dev>".
 *                     Con un dominio verificado: "Punta Pacífico <leads@tudominio.com>".
 *   SUPABASE_URL / SUPABASE_ANON_KEY  (opcional) guarda cada lead en la tabla public.pp_leads (solo insertar, RLS).
 *   ALLOWED_ORIGINS   (opcional) dominios extra separados por coma.
 *
 * Si no está configurado responde 503 y la web manda al cliente a WhatsApp con sus datos.
 * Seguridad: el destinatario vive en el servidor (el navegador no lo elige), solo acepta peticiones del propio
 * sitio, valida y limita todos los campos, escapa el HTML y limita solicitudes por IP.
 */
'use strict';

const DEFAULT_ORIGINS = ['https://puntapacifico.vercel.app'];
const RATE = { windowMs: 30 * 60 * 1000, perIp: 8, global: 200 };
const MAX_FIELDS = 40;
const hits = new Map();
let globalHits = [];

function allowedOrigin(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return false;
  const extra = String(process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (DEFAULT_ORIGINS.concat(extra).includes(origin)) return true;
  try {
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    return new URL(origin).host === host && /\.vercel\.app$/.test(host);
  } catch (e) {
    return false;
  }
}

function rateLimited(ip) {
  const now = Date.now();
  globalHits = globalHits.filter(t => now - t < RATE.windowMs);
  const list = (hits.get(ip) || []).filter(t => now - t < RATE.windowMs);
  if (list.length >= RATE.perIp || globalHits.length >= RATE.global) return true;
  list.push(now);
  hits.set(ip, list);
  globalHits.push(now);
  if (hits.size > 5000) hits.clear();
  return false;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const emailOk = v => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(v);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!allowedOrigin(req)) return res.status(403).json({ error: 'forbidden' });
  const { RESEND_API_KEY, LEAD_TO_EMAIL, SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;
  const mailOn = !!(RESEND_API_KEY && LEAD_TO_EMAIL);
  const dbOn = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
  if (!mailOn && !dbOn) return res.status(503).json({ error: 'not_configured' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body !== 'object' || !body.fields || typeof body.fields !== 'object' || Array.isArray(body.fields)) {
    return res.status(400).json({ error: 'bad_request' });
  }

  const entries = Object.entries(body.fields).slice(0, MAX_FIELDS + 1);
  if (entries.length > MAX_FIELDS) return res.status(400).json({ error: 'too_many_fields' });
  const fields = [];
  for (const [k, v] of entries) {
    const key = oneLine(k, 40);
    if (!/^[\p{L}\p{N}_ -]{1,40}$/u.test(key)) return res.status(400).json({ error: 'invalid' });
    fields.push([key, String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 800)]);
  }
  const get = k => (fields.find(f => f[0] === k) || [])[1] || '';
  const nombre = oneLine(get('Nombre'), 80);
  const correo = oneLine(get('email'), 254);
  if (nombre.length < 3 || !emailOk(correo) || !get('WhatsApp')) return res.status(400).json({ error: 'invalid' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'anon';
  if (rateLimited(ip)) return res.status(429).json({ error: 'too_many_requests' });

  const subject = oneLine(body.subject, 140) || `Punta Pacífico · Nuevo lead · ${nombre}`;
  const to = String(LEAD_TO_EMAIL || '').split(',').map(s => s.trim()).filter(emailOk).slice(0, 5);
  if (!to.length && !dbOn) return res.status(503).json({ error: 'not_configured' });

  const rows = fields.map(([k, v]) => `<tr><td style="padding:8px 12px;background:#f3efe7;font-weight:600;white-space:nowrap;vertical-align:top;border:1px solid #e6e1d8">${esc(k.replace(/_/g, ' '))}</td><td style="padding:8px 12px;border:1px solid #e6e1d8">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#18262F;max-width:640px"><h2 style="margin:0 0 12px;font-weight:600">${esc(subject)}</h2><table style="border-collapse:collapse;width:100%;font-size:14px">${rows}</table><p style="color:#56636B;font-size:12px;margin-top:14px">Enviado desde el formulario de puntapacifico.vercel.app. Responde a este correo para escribirle al cliente.</p></div>`;
  const text = fields.map(([k, v]) => `${k}: ${v}`).join('\n');

  const sendMail = async () => {
    if (!mailOn || !to.length) return false;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.LEAD_FROM || 'Punta Pacífico <onboarding@resend.dev>',
          to,
          subject,
          html,
          text,
          reply_to: correo
        })
      });
      if (!r.ok) console.error('resend_failed', r.status, (await r.text()).slice(0, 300));
      return r.ok;
    } catch (err) {
      console.error('resend_exception', err && err.message);
      return false;
    }
  };

  const saveDb = async () => {
    if (!dbOn) return false;
    try {
      const datos = {};
      fields.forEach(([k, v]) => { datos[k] = v; });
      const r = await fetch(String(SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/pp_leads', {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          nombre,
          whatsapp: oneLine(get('WhatsApp'), 40),
          email: correo,
          campana: oneLine(get('Campana') === '—' ? '' : get('Campana'), 40),
          paso: /paso 1 de 2/i.test(subject) ? 1 : 2,
          asunto: subject,
          datos
        })
      });
      if (!r.ok) console.error('supabase_failed', r.status, (await r.text()).slice(0, 300));
      return r.ok;
    } catch (err) {
      console.error('supabase_exception', err && err.message);
      return false;
    }
  };

  const [mailOk, dbOk] = await Promise.all([sendMail(), saveDb()]);
  if (mailOk || dbOk) return res.status(200).json({ ok: true });
  return res.status(502).json({ error: 'send_failed' });
};
