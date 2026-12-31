import type { Metadata } from 'next';
import { COMISION } from '@/lib/lealtad-vendedores';

export const metadata: Metadata = { title: 'Guía de venta · Agentia Lealtad', robots: { index: false } };

const S = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <section className="mt-8">
    <h2 className="text-lg font-extrabold text-[#5CF07A]">{titulo}</h2>
    <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-[#E8F5E9]/90">{children}</div>
  </section>
);
const Msg = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-xl border border-[#1E3524] bg-[#0F1C13] p-3 text-[14px]">{children}</p>
);

export default function GuiaVendedor() {
  return (
    <main className="min-h-screen bg-[#080D10] px-5 py-10 text-[#E8F5E9]">
      <div className="mx-auto max-w-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-[#4CAF50]">Agentia Lealtad · Guía de venta</p>
        <h1 className="mt-2 text-3xl font-extrabold">Cómo vender la tarjeta de lealtad</h1>

        <S titulo="1. Qué vendes">
          <p>Una tarjeta de lealtad que vive en el celular del cliente, en Google Wallet: sin app y sin plástico. El cliente escanea un QR en el mostrador y ya la tiene.</p>
          <p>El negocio elige cómo premia: <b>sellos</b> (cada 10 cafés, uno gratis), <b>puntos</b> o <b>cashback</b> (cada compra le regresa saldo). El cliente recibe su primer premio desde que la guarda y su celular le avisa cuando le falta poco.</p>
          <p>Precio para el negocio: <b>$399 al mes</b>. Prueba <b>15 días gratis, sin poner tarjeta</b>.</p>
        </S>

        <S titulo="2. A quién se la ofreces">
          <p>Negocios donde el cliente puede regresar seguido: cafeterías, taquerías, barberías, estéticas, uñas, panaderías, neverías, lavados de autos, gimnasios, restaurantes.</p>
          <p>Empieza por los que ya conoces: donde compras, donde te cortas el pelo, los negocios de tu familia y amigos.</p>
        </S>

        <S titulo="3. Qué les dices">
          <Msg>Hola, ¿cómo estás? Te escribo porque tengo algo para que tus clientes regresen más seguido: una tarjeta de lealtad en el celular, sin app. Por ejemplo, cada 10 cafés el siguiente es gratis, y el celular le avisa a tu cliente cuando le falta poco. ¿Te mando cómo se ve?</Msg>
          <Msg>La puedes probar 15 días gratis y sin poner tarjeta. Se arma en unos 5 minutos desde tu celular: [TU LINK]</Msg>
          <Msg>¿Pudiste entrar? Si quieres te ayudo a dejarla lista: qué premio pones y dónde va el QR.</Msg>
          <p className="text-sm text-[#A5D6A7]">Siempre manda <b>tu link</b> (agentia.software/v/…): así sabemos que el negocio es tuyo. Si entran por otro link, no se cuenta.</p>
        </S>

        <S titulo="4. Si te dicen…">
          <p><b>«Está caro»:</b> primero que la pruebe 15 días gratis. Con que un cliente regrese una vez más al mes, ya se pagó.</p>
          <p><b>«Ya tengo tarjetas de papel»:</b> las de papel se pierden y se quedan en casa; esta va en el celular y avisa cuando falta poco.</p>
          <p><b>«Mis clientes no van a descargar nada»:</b> no descargan nada: escanean el QR y se guarda en la cartera del celular.</p>
          <p><b>«No tengo tiempo»:</b> se arma en unos 5 minutos.</p>
          <p><b>«Lo pienso»:</b> que la active hoy y lo piense con algo en la mano: son 15 días gratis y sin tarjeta.</p>
        </S>

        <S titulo="5. Cómo ganas">
          <p>Cuando tu negocio paga su primer mes ganas <b>${COMISION.normal[0]}</b>, y cuando renueva el segundo mes, <b>${COMISION.normal[1].toFixed(2)}</b> más.</p>
          <p>En promociones va al revés: primero <b>${COMISION.promo[0]}</b> y luego <b>${COMISION.promo[1]}</b>.</p>
          <p>Cada comisión aparece en tu panel en cuanto se confirma el pago del negocio, y te la pagamos por transferencia.</p>
        </S>

        <S titulo="6. Reglas">
          <p>No prometas ventas ni resultados. No ofrezcas precios, descuentos ni funciones que no estén aquí. Si te preguntan algo que no sabes, di que lo confirmas con Agentia y escríbenos.</p>
        </S>
      </div>
    </main>
  );
}
