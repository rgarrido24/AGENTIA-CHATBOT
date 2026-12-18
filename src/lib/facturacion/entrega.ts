// Envío de la factura al cliente: correo (PDF + XML adjuntos) y WhatsApp (link al PDF). Best-effort.

// @ts-ignore -- nodemailer sin tipos en este repo (se usa igual en JS)
import nodemailer from 'nodemailer';
import { sendCwfWhatsAppMedia, sendCwfWhatsAppText } from '@/lib/cwf-whatsapp';
import { renderFacturaPdf } from './factura-pdf';
import { MARCA_NOMBRE, siteBaseUrl } from './solicitudes';
import type { Marca } from './types';

export async function enviarPorCorreo(opts: {
  marca: Marca;
  to: string;
  xml: string;
  serie: string;
  folio: string;
  uuid: string;
  total: number;
}): Promise<{ ok: boolean; error?: string }> {
  const user = process.env.EMAIL_FROM;
  const pass = process.env.EMAIL_PASS;
  if (!user || !pass) return { ok: false, error: 'Correo no configurado' };
  try {
    const pdf = await renderFacturaPdf(opts.marca, opts.xml);
    const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
    const marcaNombre = MARCA_NOMBRE[opts.marca];
    const nombre = `factura-${opts.serie}-${opts.folio}`;
    await transporter.sendMail({
      from: `"${marcaNombre}" <${user}>`,
      to: opts.to,
      subject: `Tu factura ${opts.serie}-${opts.folio} · ${marcaNombre}`,
      text:
        `Hola,\n\nAdjuntamos tu factura ${opts.serie}-${opts.folio} por $${opts.total.toFixed(2)} MXN ` +
        `(UUID ${opts.uuid}) en PDF y XML.\n\nGracias por tu compra.\n${marcaNombre}`,
      attachments: [
        { filename: `${nombre}.pdf`, content: pdf, contentType: 'application/pdf' },
        { filename: `${nombre}.xml`, content: opts.xml, contentType: 'application/xml' },
      ],
    });
    return { ok: true };
  } catch (e) {
    console.error('[facturacion/entrega correo]', e);
    return { ok: false, error: e instanceof Error ? e.message : 'Error al enviar correo' };
  }
}

export async function enviarPorWhatsApp(opts: {
  marca: Marca;
  whatsapp: string; // 10 dígitos MX
  token: string;
  serie: string;
  folio: string;
  total: number;
}): Promise<{ ok: boolean; error?: string }> {
  const digits = opts.whatsapp.replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return { ok: false, error: 'WhatsApp inválido' };
  const to = `52${digits}`;
  try {
    const link = `${siteBaseUrl()}/api/facturar/${opts.token}/pdf`;
    const caption = `Tu factura ${opts.serie}-${opts.folio} por $${opts.total.toFixed(2)} MXN · ${MARCA_NOMBRE[opts.marca]}`;
    const r = await sendCwfWhatsAppMedia(to, {
      mediaType: 'document',
      link,
      caption,
      fileName: `factura-${opts.serie}-${opts.folio}.pdf`,
    });
    if ((r as any)?.ok === false) {
      // Fuera de la ventana de 24h el documento puede fallar; se intenta al menos el texto con el link
      const t = await sendCwfWhatsAppText(to, `${caption}\nDescárgala aquí: ${link}`);
      return { ok: (t as any)?.ok !== false, error: (t as any)?.error };
    }
    return { ok: true };
  } catch (e) {
    console.error('[facturacion/entrega whatsapp]', e);
    return { ok: false, error: e instanceof Error ? e.message : 'Error al enviar WhatsApp' };
  }
}
