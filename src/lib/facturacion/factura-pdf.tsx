// Representación impresa (PDF) del CFDI 4.0 con el diseño de cada marca.
// CWF  → mismos colores/formato que las cotizaciones (lib/cotizacion-pdf.tsx)
// Agentia → paleta verde de BRAND.md + logo Agentia
// Los datos salen del XML timbrado, así el PDF siempre coincide con el CFDI.

import React from 'react';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import type { Marca, EmitirCFDIRequest } from './types';
import { buildCFDIPayload } from './cfdi-builder';

// ─── Temas por marca ──────────────────────────────────────────────────────────

type Tema = {
  ink: string;
  accent: string;
  lightBg: string;
  rowAlt: string;
  titulo: string;
  subtitulo: string;
  contacto: string[];
  pie: string;
  logoFile?: string;
};

const TEMAS: Record<Marca, Tema> = {
  cwf: {
    ink: '#1A2E1A',
    accent: '#C47D2E',
    lightBg: '#F5F5F0',
    rowAlt: '#EFEFEA',
    titulo: 'CWF México',
    subtitulo: 'Flood CWF-UV · Protección para madera',
    contacto: ['cwf.com.mx', '999 130 6399', 'cotizaciones@cwf.com.mx'],
    pie: 'cwf.com.mx · 999 130 6399',
  },
  agentia: {
    ink: '#1A3D1F',
    accent: '#2E7D32',
    lightBg: '#F1F6F1',
    rowAlt: '#E7EFE7',
    titulo: 'AGENTIA',
    subtitulo: 'agentia.software',
    contacto: ['agentia.software'],
    pie: 'agentia.software',
    logoFile: 'logo-agentia-factura.png', // logo recortado y con fondo blanco (de logo-agentia-2026.png)
  },
};

// ─── Catálogos SAT (solo los de uso común) ────────────────────────────────────

const FORMA_PAGO: Record<string, string> = {
  '01': 'Efectivo',
  '03': 'Transferencia electrónica de fondos',
  '04': 'Tarjeta de crédito',
  '28': 'Tarjeta de débito',
  '99': 'Por definir',
};
const METODO_PAGO: Record<string, string> = {
  PUE: 'Pago en una sola exhibición',
  PPD: 'Pago en parcialidades o diferido',
};
const USO_CFDI: Record<string, string> = {
  G01: 'Adquisición de mercancías',
  G03: 'Gastos en general',
  I01: 'Construcciones',
  D01: 'Honorarios médicos',
  S01: 'Sin efectos fiscales',
  CP01: 'Pagos',
};
const TIPO_COMPROBANTE: Record<string, string> = {
  I: 'I - Ingreso',
  E: 'E - Egreso',
  T: 'T - Traslado',
  P: 'P - Pago',
};

// ─── Lectura del XML ──────────────────────────────────────────────────────────

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : '';
}

function decodeXml(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function firstTag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>`));
  return m ? m[0] : '';
}

export type FacturaXmlData = {
  serie: string;
  folio: string;
  fecha: string;
  tipo: string;
  formaPago: string;
  metodoPago: string;
  moneda: string;
  lugarExpedicion: string;
  noCertificado: string;
  subtotal: number;
  total: number;
  iva: number;
  emisorNombre: string;
  emisorRfc: string;
  emisorRegimen: string;
  receptorNombre: string;
  receptorRfc: string;
  receptorCp: string;
  receptorRegimen: string;
  usoCfdi: string;
  uuid: string;
  fechaTimbrado: string;
  rfcProvCertif: string;
  selloCfd: string;
  selloSat: string;
  noCertificadoSat: string;
  conceptos: { clave: string; cantidad: number; unidad: string; descripcion: string; valorUnitario: number; importe: number }[];
};

export function parseCfdiXml(xml: string): FacturaXmlData {
  const comp = firstTag(xml, 'cfdi:Comprobante');
  const emisor = firstTag(xml, 'cfdi:Emisor');
  const receptor = firstTag(xml, 'cfdi:Receptor');
  const tfd = firstTag(xml, 'tfd:TimbreFiscalDigital');

  // Impuestos a nivel comprobante: el último <cfdi:Impuestos ...> con TotalImpuestosTrasladados
  const impTags = xml.match(/<cfdi:Impuestos\b[^>]*TotalImpuestosTrasladados="[^"]*"[^>]*>/g) ?? [];
  const iva = Number(attr(impTags[impTags.length - 1] ?? '', 'TotalImpuestosTrasladados')) || 0;

  const conceptos = (xml.match(/<cfdi:Concepto\b[^>]*>/g) ?? []).map((t) => ({
    clave: attr(t, 'ClaveProdServ'),
    cantidad: Number(attr(t, 'Cantidad')) || 0,
    unidad: attr(t, 'ClaveUnidad'),
    descripcion: attr(t, 'Descripcion'),
    valorUnitario: Number(attr(t, 'ValorUnitario')) || 0,
    importe: Number(attr(t, 'Importe')) || 0,
  }));

  return {
    serie: attr(comp, 'Serie'),
    folio: attr(comp, 'Folio'),
    fecha: attr(comp, 'Fecha'),
    tipo: attr(comp, 'TipoDeComprobante'),
    formaPago: attr(comp, 'FormaPago'),
    metodoPago: attr(comp, 'MetodoPago'),
    moneda: attr(comp, 'Moneda') || 'MXN',
    lugarExpedicion: attr(comp, 'LugarExpedicion'),
    noCertificado: attr(comp, 'NoCertificado'),
    subtotal: Number(attr(comp, 'SubTotal')) || 0,
    total: Number(attr(comp, 'Total')) || 0,
    iva,
    emisorNombre: attr(emisor, 'Nombre'),
    emisorRfc: attr(emisor, 'Rfc'),
    emisorRegimen: attr(emisor, 'RegimenFiscal'),
    receptorNombre: attr(receptor, 'Nombre'),
    receptorRfc: attr(receptor, 'Rfc'),
    receptorCp: attr(receptor, 'DomicilioFiscalReceptor'),
    receptorRegimen: attr(receptor, 'RegimenFiscalReceptor'),
    usoCfdi: attr(receptor, 'UsoCFDI'),
    uuid: attr(tfd, 'UUID'),
    fechaTimbrado: attr(tfd, 'FechaTimbrado'),
    rfcProvCertif: attr(tfd, 'RfcProvCertif'),
    selloCfd: attr(tfd, 'SelloCFD'),
    selloSat: attr(tfd, 'SelloSAT'),
    noCertificadoSat: attr(tfd, 'NoCertificadoSAT'),
    conceptos,
  };
}

// ─── Estilos ──────────────────────────────────────────────────────────────────

function makeStyles(t: Tema) {
  return StyleSheet.create({
    page: { padding: 36, paddingBottom: 60, fontSize: 10, fontFamily: 'Helvetica', color: t.ink },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
    brandTitle: { fontSize: 28, fontFamily: 'Helvetica-Bold', color: t.ink },
    brandSub: { fontSize: 9, color: t.accent, marginTop: 2 },
    logo: { width: 105 },
    contactBlock: { textAlign: 'right', fontSize: 8, lineHeight: 1.45 },
    emisorName: { fontFamily: 'Helvetica-Bold', fontSize: 9, color: t.ink, marginBottom: 2 },
    accentLine: { height: 3, backgroundColor: t.accent, marginBottom: 14 },
    metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
    metaLabel: { fontFamily: 'Helvetica-Bold', fontSize: 11 },
    sectionTitle: { fontFamily: 'Helvetica-Bold', fontSize: 10, marginBottom: 6, color: t.ink, textTransform: 'uppercase' },
    box: { backgroundColor: t.lightBg, padding: 12, marginBottom: 16, borderRadius: 4 },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    field: { width: '50%', marginBottom: 6, paddingRight: 8 },
    label: { fontSize: 8, color: '#666', marginBottom: 2 },
    value: { fontSize: 10, fontFamily: 'Helvetica-Bold' },
    table: { marginBottom: 12 },
    tableHead: {
      flexDirection: 'row',
      backgroundColor: t.ink,
      color: '#fff',
      paddingVertical: 7,
      paddingHorizontal: 6,
      fontFamily: 'Helvetica-Bold',
      fontSize: 8,
    },
    tableRow: {
      flexDirection: 'row',
      paddingVertical: 7,
      paddingHorizontal: 6,
      fontSize: 9,
      borderBottomWidth: 1,
      borderBottomColor: '#ddd',
    },
    cClave: { width: '14%' },
    cDesc: { width: '38%' },
    cCant: { width: '10%', textAlign: 'center' },
    cUni: { width: '10%', textAlign: 'center' },
    cPU: { width: '14%', textAlign: 'right' },
    cImp: { width: '14%', textAlign: 'right' },
    totalsBox: { marginLeft: 'auto', width: '48%', marginBottom: 16 },
    totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, paddingHorizontal: 8, fontSize: 10 },
    totalFinal: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 10,
      paddingHorizontal: 10,
      backgroundColor: t.accent,
      color: '#fff',
      fontFamily: 'Helvetica-Bold',
      fontSize: 12,
      marginTop: 4,
    },
    fiscalBox: { backgroundColor: t.lightBg, padding: 8, borderLeftWidth: 4, borderLeftColor: t.accent, marginBottom: 10 },
    fiscalRow: { flexDirection: 'row', gap: 12 },
    qr: { width: 80, height: 80 },
    sello: { fontSize: 5.5, lineHeight: 1.2, color: '#444', marginTop: 2, fontFamily: 'Courier' },
    selloLabel: { fontFamily: 'Helvetica-Bold', fontSize: 7, color: t.ink, marginTop: 4 },
    legal: { fontSize: 7, color: '#666', textAlign: 'center', marginBottom: 3 },
    footer: {
      position: 'absolute',
      bottom: 20,
      left: 40,
      right: 40,
      borderTopWidth: 1,
      borderTopColor: t.accent,
      paddingTop: 6,
      fontSize: 8,
      lineHeight: 1.4,
      color: '#666',
    },
    footerRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 2 },
  });
}

// ─── Utilidades ───────────────────────────────────────────────────────────────

function money(n: number) {
  return `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtFecha(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });
}

/** Parte cadenas largas sin espacios (sellos) para que no se salgan de la página. */
function chunk(s: string, n = 140): string {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out.join('\n');
}

function loadLogo(file?: string): string | undefined {
  if (!file) return undefined;
  try {
    const buf = fs.readFileSync(path.join(process.cwd(), 'public', file));
    const ext = path.extname(file).slice(1).toLowerCase() === 'jpg' ? 'jpeg' : path.extname(file).slice(1).toLowerCase();
    return `data:image/${ext};base64,${buf.toString('base64')}`;
  } catch {
    return undefined;
  }
}

/** QR oficial del SAT para verificar el CFDI. */
async function buildQr(d: FacturaXmlData): Promise<string> {
  const tt = d.total.toFixed(6).padStart(17, '0');
  const fe = d.selloCfd.slice(-8);
  const url =
    `https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx` +
    `?id=${d.uuid}&re=${d.emisorRfc}&rr=${d.receptorRfc}&tt=${tt}&fe=${fe}`;
  return QRCode.toDataURL(url, { margin: 0, width: 240 });
}

// ─── Documento ────────────────────────────────────────────────────────────────

function FacturaDocument({
  marca,
  d,
  qr,
  logo,
  borrador = false,
}: {
  marca: Marca;
  d: FacturaXmlData;
  qr?: string;
  logo?: string;
  borrador?: boolean;
}) {
  const t = TEMAS[marca];
  const s = makeStyles(t);
  const cadenaOriginal = `||1.1|${d.uuid}|${d.fechaTimbrado}|${d.rfcProvCertif}|${d.selloCfd}|${d.noCertificadoSat}||`;
  const folioTxt = borrador ? `${d.serie} · se asigna al timbrar` : `${d.serie}-${d.folio}`;

  return (
    <Document title={borrador ? `Vista previa factura ${d.serie}` : `Factura ${d.serie}-${d.folio}`}>
      <Page size="LETTER" style={s.page}>
        {/* Encabezado */}
        <View style={s.headerRow}>
          <View>
            {logo ? (
              <Image src={logo} style={s.logo} />
            ) : (
              <>
                <Text style={s.brandTitle}>{t.titulo}</Text>
                <Text style={s.brandSub}>{t.subtitulo}</Text>
              </>
            )}
          </View>
          <View style={s.contactBlock}>
            <Text style={s.emisorName}>{d.emisorNombre}</Text>
            <Text>RFC: {d.emisorRfc}</Text>
            <Text>Régimen fiscal: {d.emisorRegimen}</Text>
            <Text>Lugar de expedición (C.P.): {d.lugarExpedicion}</Text>
            <View style={{ marginTop: 6 }}>
              {t.contacto.map((c) => (
                <Text key={c}>{c}</Text>
              ))}
            </View>
          </View>
        </View>
        <View style={s.accentLine} />

        {/* Folio */}
        <View style={s.metaRow}>
          <Text style={s.metaLabel}>{borrador ? 'FACTURA · VISTA PREVIA' : 'FACTURA'}</Text>
          <View>
            <Text style={{ fontFamily: 'Helvetica-Bold', textAlign: 'right' }}>
              Folio: {folioTxt}
            </Text>
            <Text style={{ textAlign: 'right', fontSize: 9 }}>Fecha: {fmtFecha(d.fecha)}</Text>
            <Text style={{ textAlign: 'right', fontSize: 8, color: '#666' }}>
              {TIPO_COMPROBANTE[d.tipo] ?? d.tipo} · CFDI 4.0
            </Text>
          </View>
        </View>

        {/* Receptor */}
        <Text style={s.sectionTitle}>Datos del cliente</Text>
        <View style={s.box}>
          <View style={s.grid}>
            <View style={s.field}>
              <Text style={s.label}>Nombre / Razón social</Text>
              <Text style={s.value}>{d.receptorNombre || '—'}</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>RFC</Text>
              <Text style={s.value}>{d.receptorRfc || '—'}</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>Domicilio fiscal (C.P.)</Text>
              <Text style={s.value}>{d.receptorCp || '—'}</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>Régimen fiscal</Text>
              <Text style={s.value}>{d.receptorRegimen || '—'}</Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>Uso del CFDI</Text>
              <Text style={s.value}>
                {d.usoCfdi}
                {USO_CFDI[d.usoCfdi] ? ` - ${USO_CFDI[d.usoCfdi]}` : ''}
              </Text>
            </View>
            <View style={s.field}>
              <Text style={s.label}>Forma / Método de pago</Text>
              <Text style={s.value}>
                {d.formaPago}
                {FORMA_PAGO[d.formaPago] ? ` - ${FORMA_PAGO[d.formaPago]}` : ''}
                {d.metodoPago ? ` · ${d.metodoPago}` : ''}
              </Text>
              {METODO_PAGO[d.metodoPago] ? <Text style={{ fontSize: 8, color: '#666' }}>{METODO_PAGO[d.metodoPago]}</Text> : null}
            </View>
          </View>
        </View>

        {/* Conceptos */}
        <Text style={s.sectionTitle}>Conceptos</Text>
        <View style={s.table}>
          <View style={s.tableHead}>
            <Text style={s.cClave}>Clave SAT</Text>
            <Text style={s.cDesc}>Descripción</Text>
            <Text style={s.cCant}>Cant.</Text>
            <Text style={s.cUni}>Unidad</Text>
            <Text style={s.cPU}>P. unitario</Text>
            <Text style={s.cImp}>Importe</Text>
          </View>
          {d.conceptos.map((c, i) => (
            <View key={i} style={[s.tableRow, { backgroundColor: i % 2 === 0 ? '#fff' : t.rowAlt }]} wrap={false}>
              <Text style={s.cClave}>{c.clave}</Text>
              <Text style={s.cDesc}>{c.descripcion}</Text>
              <Text style={s.cCant}>{c.cantidad}</Text>
              <Text style={s.cUni}>{c.unidad}</Text>
              <Text style={s.cPU}>{money(c.valorUnitario)}</Text>
              <Text style={s.cImp}>{money(c.importe)}</Text>
            </View>
          ))}
        </View>

        {/* Totales */}
        <View style={s.totalsBox} wrap={false}>
          <View style={s.totalRow}>
            <Text>Subtotal</Text>
            <Text>{money(d.subtotal)}</Text>
          </View>
          <View style={s.totalRow}>
            <Text>IVA 16%</Text>
            <Text>{money(d.iva)}</Text>
          </View>
          <View style={s.totalFinal}>
            <Text>TOTAL {d.moneda}</Text>
            <Text>{money(d.total)}</Text>
          </View>
        </View>

        {/* Datos fiscales del timbre */}
        {borrador ? (
          <View style={s.fiscalBox} wrap={false}>
            <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 9 }}>Esto es una vista previa, todavía no es una factura.</Text>
            <Text style={{ fontSize: 8, marginTop: 3, color: '#444' }}>
              El folio, el UUID, el QR del SAT, los sellos y la cadena original se generan al timbrar. Revisa que los datos del cliente,
              los conceptos, el IVA y el total estén correctos antes de emitir.
            </Text>
          </View>
        ) : (
        <View style={s.fiscalBox} wrap={false}>
          <View style={s.fiscalRow}>
            {qr ? <Image src={qr} style={s.qr} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={s.label}>Folio fiscal (UUID)</Text>
              <Text style={s.value}>{d.uuid}</Text>
              <Text style={[s.label, { marginTop: 4 }]}>Fecha y hora de certificación</Text>
              <Text style={{ fontSize: 9 }}>{d.fechaTimbrado}</Text>
              <Text style={[s.label, { marginTop: 4 }]}>No. de certificado del emisor · No. de certificado del SAT</Text>
              <Text style={{ fontSize: 9 }}>
                {d.noCertificado} · {d.noCertificadoSat}
              </Text>
            </View>
          </View>
          <Text style={s.selloLabel}>Sello digital del CFDI</Text>
          <Text style={s.sello}>{chunk(d.selloCfd)}</Text>
          <Text style={s.selloLabel}>Sello digital del SAT</Text>
          <Text style={s.sello}>{chunk(d.selloSat)}</Text>
          <Text style={s.selloLabel}>Cadena original del complemento de certificación digital del SAT</Text>
          <Text style={s.sello}>{chunk(cadenaOriginal)}</Text>
        </View>
        )}

        <View style={s.footer} fixed>
          <Text style={s.legal}>{borrador ? 'Vista previa sin validez fiscal.' : 'Este documento es una representación impresa de un CFDI.'}</Text>
          <View style={s.footerRow}>
            <Text>{d.emisorNombre}</Text>
            <Text>RFC: {d.emisorRfc}</Text>
          </View>
          <View style={s.footerRow}>
            <Text>Lugar de expedición: {d.lugarExpedicion}</Text>
            <Text>{t.pie}</Text>
          </View>
        </View>
        {borrador ? (
          <View
            fixed
            style={{
              position: 'absolute',
              top: 370,
              left: 56,
              width: 500,
              alignItems: 'center',
              opacity: 0.08,
              transform: 'rotate(-28deg)',
            }}
          >
            <Text style={{ fontSize: 60, fontFamily: 'Helvetica-Bold', color: '#000000' }}>VISTA PREVIA</Text>
            <Text style={{ fontSize: 24, fontFamily: 'Helvetica-Bold', color: '#000000' }}>SIN VALIDEZ FISCAL</Text>
          </View>
        ) : null}
      </Page>
    </Document>
  );
}

export async function renderFacturaPdf(marca: Marca, xml: string): Promise<Buffer> {
  const d = parseCfdiXml(xml);
  if (!d.uuid) throw new Error('El XML no contiene timbre fiscal (UUID)');
  const qr = await buildQr(d);
  const logo = loadLogo(TEMAS[marca].logoFile);
  const buf = await renderToBuffer(<FacturaDocument marca={marca} d={d} qr={qr} logo={logo} />);
  return Buffer.from(buf);
}

// ─── Vista previa (antes de timbrar) ──────────────────────────────────────────
// Mismo diseño de la marca, con marca de agua y sin datos del timbre.

export async function renderFacturaBorrador(req: EmitirCFDIRequest): Promise<Buffer> {
  const p = buildCFDIPayload(req);
  const d: FacturaXmlData = {
    serie: p.serie,
    folio: '',
    fecha: new Date().toISOString(),
    tipo: p.tipoDeComprobante,
    formaPago: p.formaPago,
    metodoPago: p.metodoPago,
    moneda: p.moneda,
    lugarExpedicion: p.lugarExpedicion,
    noCertificado: '',
    subtotal: p.subtotal,
    total: p.total,
    iva: p.impuestos.totalImpuestosTrasladados,
    emisorNombre: p.emisor.nombre,
    emisorRfc: p.emisor.rfc,
    emisorRegimen: p.emisor.regimenFiscal,
    receptorNombre: p.receptor.nombre,
    receptorRfc: p.receptor.rfc,
    receptorCp: p.receptor.domicilioFiscalReceptor,
    receptorRegimen: p.receptor.regimenFiscalReceptor,
    usoCfdi: p.receptor.usoCFDI,
    uuid: '',
    fechaTimbrado: '',
    rfcProvCertif: '',
    selloCfd: '',
    selloSat: '',
    noCertificadoSat: '',
    conceptos: p.conceptos.map((c) => ({
      clave: c.claveProdServ,
      cantidad: c.cantidad,
      unidad: c.claveUnidad,
      descripcion: c.descripcion,
      valorUnitario: c.valorUnitario,
      importe: c.importe,
    })),
  };
  const logo = loadLogo(TEMAS[req.marca].logoFile);
  const buf = await renderToBuffer(<FacturaDocument marca={req.marca} d={d} logo={logo} borrador />);
  return Buffer.from(buf);
}
