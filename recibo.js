// Recibo: mismas líneas para pantalla, impresora y PDF
const ANCHO = 42;
export const plata = n => '$' + (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
export const cant = n => String(Math.round(n * 1000) / 1000).replace('.', ',');
export const UNI = { u: '', lb: ' lb', kg: ' kg' };
export const fecha = t => new Date(t).toLocaleString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');

const partir = (s, n) => {
  const out = []; let l = '';
  for (let p of String(s).split(/\s+/)) {
    while (p.length > n) { if (l) { out.push(l); l = ''; } out.push(p.slice(0, n)); p = p.slice(n); }
    if ((l + ' ' + p).trim().length > n) { out.push(l); l = p; } else l = (l + ' ' + p).trim();
  }
  if (l) out.push(l);
  return out;
};
const centro = s => partir(s, ANCHO).map(l => ' '.repeat((ANCHO - l.length) >> 1) + l);
const lados = (a, b) => a + ' '.repeat(Math.max(1, ANCHO - a.length - b.length)) + b;

export function lineas(v, t) {
  const raya = '-'.repeat(ANCHO), o = [];
  o.push(...centro(t.nombre || 'Mi tienda').map(s => ({ s, b: 1 })));
  for (const x of [t.ruc && 'RUC/CI: ' + t.ruc, t.direccion, t.telefono && 'Tel: ' + t.telefono]) if (x) o.push(...centro(x));
  o.push(raya, 'Recibo: ' + v.num, 'Fecha:  ' + fecha(v.t));
  if (v.cliente) o.push(...partir('Cliente: ' + v.cliente, ANCHO));
  o.push(raya);
  for (const i of v.items) {
    o.push(...partir(i.nombre + (i.tam ? ' ' + i.tam : ''), ANCHO));
    o.push(lados(`  ${cant(i.q)}${UNI[i.uni] || ''} x ${plata(i.precio)}`, plata(i.sub)));
  }
  o.push(raya, { s: lados('TOTAL', plata(v.total)), b: 1 });
  if (v.pago === 'efectivo') o.push(lados('Efectivo', plata(v.recibido)), lados('Vuelto', plata(v.recibido - v.total)));
  else o.push(lados('Pago', 'Transferencia'));
  if (v.anulada) o.push('', { s: centro('*** VENTA ANULADA ***')[0], b: 1 });
  o.push('', ...centro(t.mensaje || '¡Gracias por su compra!'), ...centro('Documento sin validez tributaria'));
  return o.map(x => typeof x === 'string' ? { s: x } : x);
}
export function texto(v, t) {
  return [`*${t.nombre || 'Mi tienda'}*`, `Recibo ${v.num} · ${fecha(v.t)}`, '',
    ...v.items.map(i => `• ${cant(i.q)}${UNI[i.uni] || ''} × ${i.nombre}${i.tam ? ' ' + i.tam : ''}: ${plata(i.sub)}`),
    '', `*TOTAL: ${plata(v.total)}*`,
    ...(v.pago === 'efectivo' ? [`Efectivo ${plata(v.recibido)} · Vuelto ${plata(v.recibido - v.total)}`] : ['Pago por transferencia']),
    ...(v.anulada ? ['*VENTA ANULADA*'] : []), '', t.mensaje || '¡Gracias por su compra!'].join('\n');
}
// PDF de 80 mm de ancho, escrito a mano para no depender de nada
export function pdf(v, t) {
  const ls = lineas(v, t), W = 226.8, H = ls.length * 11 + 28;
  const e = s => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\xff]/g, '?').replace(/[\\()]/g, '\\$&');
  const cont = 'BT 11 TL 12 ' + (H - 20) + ' Td\n' + ls.map(l => `/F${l.b ? 2 : 1} 8 Tf (${e(l.s)}) Tj T*`).join('\n') + '\nET';
  const fu = b => `<</Type/Font/Subtype/Type1/BaseFont/${b}/Encoding/WinAnsiEncoding>>`;
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>>>`,
    `<</Length ${cont.length}>>\nstream\n${cont}\nendstream`, fu('Courier'), fu('Courier-Bold')];
  let s = '%PDF-1.4\n'; const pos = [];
  obj.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n` + pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return new File([Uint8Array.from(s, c => c.charCodeAt(0))], `recibo-${v.num}.pdf`, { type: 'application/pdf' });
}
export const celular = n => { n = String(n || '').replace(/\D/g, ''); return !n ? '' : /^0\d{9}$/.test(n) ? '593' + n.slice(1) : /^9\d{8}$/.test(n) ? '593' + n : n; };
