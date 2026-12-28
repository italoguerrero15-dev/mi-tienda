import * as db from './db.js';
import * as sync from './sync.js';
import { escanear, pito, normal } from './scan.js';
import { plata, cant, UNI, fecha, lineas, texto, pdf, celular } from './recibo.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = s => { s = String(s ?? '').trim().replace(/\s|\$/g, '').replace(',', '.'); return /^\d*\.?\d+$|^\d+\.$/.test(s) ? parseFloat(s) : NaN; };
const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const uni = p => p.uni || 'u';
const LS = (k, v) => { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); };
const dia = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const sinT = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const IC = {
  vender: '<path d="M3 4h2l2.4 11h10.8L20.5 7H6"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>',
  precio: '<path d="M12.5 3H20v7.5L11 20l-7.500-7.500z"/><circle cx="16" cy="7.500" r="1"/>',
  inv: '<path d="M4 8l8-4 8 4v8.500l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8.500"/>',
  ventas: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  aj: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  scan: '<path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 8v8M10.500 8v8M13 8v8M17 8v8"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', mas: '<path d="M12 5v14M5 12h14"/>', menos: '<path d="M5 12h14"/>',
};
const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const SECC = [['vender', 'Vender', 'vender'], ['precios', 'Precios', 'precio'], ['inventario', 'Inventario', 'inv'], ['ventas', 'Ventas', 'ventas'], ['ajustes', 'Ajustes', 'aj']];
let ruta = 'vender', verId = null, busq = '', soloPocos = false, rango = 1, diaSel = dia(Date.now()), instalar = null, swNuevo = null;
let carro = LS('carro') || [];

// ---------- avisos y diálogos ----------
function aviso(t, mal) {
  const c = $('#avisos'), e = document.createElement('div');
  e.className = 'aviso' + (mal ? ' mal' : ''); e.textContent = t;
  if (c.showPopover) { c.popover = 'manual'; if (c.matches(':popover-open')) c.hidePopover(); c.showPopover(); }
  c.replaceChildren(e);
  setTimeout(() => { e.remove(); if (!c.children.length && c.matches?.(':popover-open')) c.hidePopover(); }, mal ? 5000 : 2600);
}
function modal(titulo, html, clase = '') {
  const d = document.createElement('dialog');
  d.className = clase;
  d.innerHTML = clase ? html : `<div class="dc"><div class="dt"><h2>${esc(titulo)}</h2><button class="cerrar" data-a="cerrar" aria-label="Cerrar">${ic('x')}</button></div>${html}</div>`;
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
  return d;
}
const confirmar = (t, txt, si) => new Promise(ok => {
  const d = modal(t, `<p>${esc(txt)}</p><div class="fila"><button class="btn" data-a="cerrar">Cancelar</button><button class="btn pri" id="si">${esc(si)}</button></div>`);
  $('#si', d).onclick = () => { ok(true); d.close(); };
  d.addEventListener('close', () => ok(false));
});
// Formulario en un diálogo; hacer(datos, dialogo) lanza Error para mostrar qué falta
function formulario(titulo, html, hacer) {
  const d = modal(titulo, `<form novalidate>${html}<p class="nota err" role="alert" style="color:var(--rojo)" hidden></p></form>`), f = $('form', d);
  let va = false;
  f.addEventListener('input', () => { $('.err', f).hidden = true; });
  f.onsubmit = async e => {
    e.preventDefault();
    if (va) return; va = true;
    try { await hacer(Object.fromEntries(new FormData(f)), d); d.close(); }
    catch (x) { const p = $('.err', f); p.textContent = x.message; p.hidden = false; p.scrollIntoView({ block: 'nearest' }); }
    va = false;
  };
  return d;
}
const pide = (v, m, cero) => { const n = num(v); if (!(cero ? n >= 0 : n > 0)) throw Error(m); return n; };

// ---------- buscar datos del producto en internet ----------
async function buscarWeb(c) {
  if (!/^\d{8,14}$/.test(c) || !navigator.onLine) return null;
  for (const h of ['openfoodfacts', 'openbeautyfacts', 'openproductsfacts']) {
    try {
      const r = await fetch(`https://world.${h}.org/api/v2/product/${c}.json?fields=product_name,product_name_es,brands,quantity`, { signal: AbortSignal.timeout(6000) });
      const p = (await r.json()).product, n = p?.product_name_es || p?.product_name;
      if (n) {
        const m = (p.brands || '').split(',')[0].trim();
        return { nombre: m && !sinT(n).includes(sinT(m)) ? `${n} ${m}` : n, tam: p.quantity || '' };
      }
    } catch { /* se prueba el siguiente */ }
  }
  return null;
}

// ---------- producto ----------
const mov = (p, q, m, extra) => db.item('mov', { p, q, m, t: Date.now(), ...extra });
const datosProd = ({ id, ...d }) => d;
function fichaProducto(p, codigo = '', luego) {
  const n = !p; p ||= { codigo, nombre: '', tam: '' };
  const d = formulario(n ? 'Producto nuevo' : 'Editar producto', `
    <p class="nota" id="web" hidden></p>
    <label>Nombre<input name="nombre" id="f-nombre" value="${esc(p.nombre)}" autocomplete="off"></label>
    <div class="dos"><label>Gramaje o tamaño<input name="tam" value="${esc(p.tam)}" placeholder="500 g" autocomplete="off"></label>
    <label>Se vende por<select name="uni">${[['u', 'Unidad'], ['lb', 'Libra'], ['kg', 'Kilo']].map(([v, t]) => `<option value="${v}" ${uni(p) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <div class="dos"><label>Precio de venta<input name="precio" id="f-precio" inputmode="decimal" value="${p.precio ?? ''}" placeholder="0.00" autocomplete="off"></label>
    <label>Precio de compra <small>opcional</small><input name="costo" inputmode="decimal" value="${p.costo ?? ''}" placeholder="0.00" autocomplete="off"></label></div>
    <div class="dos">${n ? `<label>¿Cuántos tienes?<input name="hay" inputmode="decimal" placeholder="0" autocomplete="off"></label>` : ''}
    <label>Avisar cuando queden<input name="minimo" inputmode="decimal" value="${p.minimo ?? ''}" placeholder="3" autocomplete="off"></label></div>
    <label>Código de barras <small>vacío si no tiene</small><input name="codigo" value="${esc(p.codigo)}" autocomplete="off"></label>
    <button class="btn pri gr">Guardar</button>${n ? '' : '<button type="button" class="btn rojo" id="borrar">Borrar producto</button>'}`, async f => {
    const c = normal(f.codigo), otro = c && db.porCodigo(c);
    if (!f.nombre.trim()) throw Error('Escribe el nombre del producto.');
    if (otro && otro.id !== p.id) throw Error(`Ese código ya es de ${otro.nombre}.`);
    const nuevo = { nombre: f.nombre.trim(), tam: f.tam.trim(), uni: f.uni, precio: r2(pide(f.precio, 'Escribe el precio de venta, por ejemplo 1.25.')), codigo: c,
      costo: f.costo ? pide(f.costo, 'El precio de compra no es un número.', 1) : null, minimo: f.minimo ? pide(f.minimo, 'El número para avisar no es válido.', 1) : null };
    const hay = f.hay ? pide(f.hay, 'La cantidad que tienes no es un número.', 1) : 0;
    const it = db.item('producto', nuevo, p.id);
    await db.guardar(it, ...(hay ? [mov(it.id, hay, 'inicial')] : []));
    aviso('Guardado: ' + nuevo.nombre);
    luego?.(db.leer(it.id));
  });
  $('#borrar', d)?.addEventListener('click', async () => {
    if (!await confirmar('¿Borrar producto?', `${p.nombre} sale del inventario. Las ventas que ya hiciste no cambian.`, 'Borrar')) return;
    await db.guardar(db.item('producto', datosProd(p), p.id, true));
    d.close(); if (verId === p.id) verId = null; pintar(); aviso('Producto borrado');
  });
  if (n && codigo) {
    const w = $('#web', d); w.hidden = false; w.textContent = 'Código nuevo. Buscando nombre y gramaje en internet…';
    buscarWeb(codigo).then(r => {
      w.textContent = r ? 'Encontré estos datos. Revísalos y pon tu precio.' : navigator.onLine ? 'No está en las bases de internet. Escríbelo una vez y queda guardado.' : 'Sin internet no puedo buscar el nombre. Escríbelo y queda guardado.';
      if (r) for (const k of ['nombre', 'tam']) { const i = d.querySelector(`[name=${k}]`); if (!i.value) i.value = r[k]; }
    });
  }
  return d;
}
const cambiarPrecio = p => formulario('Cambiar precio', `<p>${esc(p.nombre)} ${esc(p.tam)}</p><label>Precio nuevo<input name="v" inputmode="decimal" value="${p.precio}" autofocus onfocus="this.select()"></label><button class="btn pri gr">Guardar precio</button>`, async f => {
  await db.guardar(db.item('producto', { ...datosProd(p), precio: r2(pide(f.v, 'Escribe un precio, por ejemplo 1.25.')) }, p.id)); aviso('Precio cambiado');
});
const entrada = (p, luego) => formulario('Agregar al inventario', `<p><b>${esc(p.nombre)}</b> ${esc(p.tam)}<br><span class="nota">Ahora tienes ${cant(db.stock(p.id))}${UNI[uni(p)]}</span></p>
  <div class="dos"><label>¿Cuántos entran?<input name="q" inputmode="decimal" value="${uni(p) === 'u' ? 1 : ''}" autofocus onfocus="this.select()"></label>
  <label>Precio de compra<input name="costo" inputmode="decimal" value="${p.costo ?? ''}"></label></div><button class="btn pri gr">Agregar</button>`, async f => {
  const q = pide(f.q, 'Escribe cuántos entran.'), costo = f.costo ? pide(f.costo, 'El precio de compra no es un número.', 1) : null;
  await db.guardar(mov(p.id, q, 'entrada'), ...(costo !== (p.costo ?? null) ? [db.item('producto', { ...datosProd(p), costo }, p.id)] : []));
  aviso(`${p.nombre}: ahora tienes ${cant(db.stock(p.id))}${UNI[uni(p)]}`); luego?.();
});
const contar = p => formulario('Corregir cantidad', `<p><b>${esc(p.nombre)}</b> ${esc(p.tam)}<br><span class="nota">El sistema dice ${cant(db.stock(p.id))}${UNI[uni(p)]}</span></p>
  <label>¿Cuántos hay de verdad?<input name="q" inputmode="decimal" autofocus></label><button class="btn pri gr">Guardar cantidad</button>`, async f => {
  const dif = Math.round((pide(f.q, 'Escribe cuántos hay.', 1) - db.stock(p.id)) * 1000) / 1000;
  if (dif) await db.guardar(mov(p.id, dif, 'conteo'));
  aviso('Cantidad corregida');
});

// ---------- cámara ----------
// alCodigo devuelve lo que se muestra abajo, o 'cerrar'
function camara(titulo, alCodigo, pieHtml = '') {
  const d = modal('', `<div class="m"><div class="dt"><h2>${esc(titulo)}</h2><button class="cerrar" data-a="cerrar" aria-label="Cerrar">${ic('x')}</button></div>
    <div class="v"><video playsinline muted></video><div class="mira"></div></div>
    <div class="ab"><div class="ult" aria-live="polite">Pon el código dentro del cuadro</div><div class="fila"><button class="btn" id="luz" hidden>Linterna</button><button class="btn" id="mano">Escribir código</button>${pieHtml}</div></div></div>`, 'cam');
  let ctl, cerrado = false, luz = false;
  const usar = c => {
    if (document.querySelector('dialog:last-of-type') !== d) return; // hay otra ventana encima
    const m = $('.mira', d); m.classList.add('si'); setTimeout(() => m.classList.remove('si'), 350);
    const r = alCodigo(c);
    if (r === 'cerrar') d.close(); else if (r) $('.ult', d).innerHTML = r;
  };
  d.addEventListener('close', () => { cerrado = true; ctl?.parar(); });
  $('#mano', d).onclick = () => formulario('Escribir código', '<label>Número del código de barras<input name="c" inputmode="numeric" autofocus></label><button class="btn pri gr">Buscar</button>', async (f, fd) => {
    const c = normal(f.c); if (!c) throw Error('Escribe el código.'); fd.close(); usar(c);
  });
  escanear($('video', d), usar).then(c => {
    ctl = c; if (cerrado) return c.parar();
    if (c.linterna) { const b = $('#luz', d); b.hidden = false; b.onclick = () => c.linterna(luz = !luz).catch(() => {}); }
  }).catch(e => { $('.v', d).innerHTML = `<div class="err"><p>${esc(e.message)}</p><p class="nota" style="color:#c5cbea;margin-top:8px">También puedes escribir el código.</p></div>`; });
  return d;
}

// ---------- vender ----------
const guardarCarro = () => { LS('carro', carro); if (ruta === 'vender') pintar(); };
const sub = l => r2(l.q * l.precio);
const total = () => r2(carro.reduce((s, l) => s + sub(l), 0));
function sumar(p, q = 1) {
  const l = carro.find(x => x.id === p.id);
  if (l) l.q = Math.round((l.q + q) * 1000) / 1000;
  else carro.push({ id: p.id, nombre: p.nombre, tam: p.tam, uni: uni(p), precio: p.precio, costo: p.costo ?? null, q });
  guardarCarro();
  const queda = db.stock(p.id) - carro.find(x => x.id === p.id).q;
  if (queda < 0) aviso(`Ojo: en inventario solo hay ${cant(db.stock(p.id))}${UNI[uni(p)]} de ${p.nombre}`, true);
}
// Productos al peso: se pone la cantidad o el valor en dólares
function pesar(p, luego, q0 = '') {
  const u = UNI[uni(p)].trim() === 'kg' ? 'Kilos' : 'Libras';
  const d = formulario(p.nombre, `<p>${plata(p.precio)} por ${uni(p) === 'kg' ? 'kilo' : 'libra'}</p><div class="dos"><label>${u}<input name="q" inputmode="decimal" value="${q0}" autofocus></label><label>o valor en $<input name="v" inputmode="decimal"></label></div><button class="btn pri gr">Listo</button>`,
    async f => luego(Math.round(pide(f.q, 'Escribe el peso o el valor.') * 1000) / 1000));
  const [q, v] = d.querySelectorAll('input');
  q.oninput = () => { const n = num(q.value); v.value = n > 0 ? r2(n * p.precio).toFixed(2) : ''; };
  v.oninput = () => { const n = num(v.value); q.value = n > 0 ? String(Math.round(n / p.precio * 1000) / 1000) : ''; };
  q.oninput();
}
const agregar = p => uni(p) === 'u' ? sumar(p) : pesar(p, q => sumar(p, q));
function venderCodigo(c) {
  const p = db.porCodigo(c);
  if (!p) { pito(true); fichaProducto(null, c, agregar); return `<span>Código nuevo: ${esc(c)}</span>`; }
  pito(); agregar(p);
  return `<span>${esc(p.nombre)}<br>${plata(p.precio)}</span><b>${plata(total())}</b>`;
}
const cambiarLinea = (i, campo) => {
  const l = carro[i];
  if (campo === 'q' && l.uni !== 'u') return pesar(l, q => { l.q = q; guardarCarro(); }, l.q);
  formulario(campo === 'q' ? 'Cantidad' : 'Precio para esta venta', `<p>${esc(l.nombre)}</p><label>${campo === 'q' ? 'Cantidad' : 'Precio'}<input name="v" inputmode="decimal" value="${l[campo]}" autofocus onfocus="this.select()"></label>
    ${campo === 'precio' && l.id ? '<label style="display:flex;gap:10px;align-items:center;font-weight:400"><input type="checkbox" name="fijo" style="width:24px;min-height:24px;margin:0"> Guardar también como precio normal</label>' : ''}<button class="btn pri gr">Listo</button>`, async f => {
    l[campo] = campo === 'q' ? pide(f.v, 'Escribe una cantidad.') : r2(pide(f.v, 'Escribe un precio.'));
    const p = f.fijo && db.leer(l.id); if (p) await db.guardar(db.item('producto', { ...datosProd(p), precio: l.precio }, p.id));
    guardarCarro();
  });
};
const suelto = () => formulario('Venta sin registrar', '<label>¿Qué es?<input name="n" value="Varios" autocomplete="off"></label><label>Precio<input name="v" inputmode="decimal" autofocus></label><button class="btn pri gr">Agregar a la venta</button><p class="nota">No toca el inventario.</p>', async f => {
  carro.push({ id: null, nombre: f.n.trim() || 'Varios', tam: '', uni: 'u', precio: r2(pide(f.v, 'Escribe el precio.')), costo: null, q: 1 }); guardarCarro();
});
function numero() {
  let e = LS('equipo'); if (!e) LS('equipo', e = Array.from(crypto.getRandomValues(new Uint8Array(2)), x => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[x % 24]).join(''));
  const n = Math.max(LS('ultimo') || 0, ...db.ventas().filter(v => v.num.startsWith(e + '-')).map(v => +v.num.split('-')[1])) + 1;
  LS('ultimo', n); return `${e}-${String(n).padStart(5, '0')}`;
}
function cobrar() {
  const T = total(), bil = [...new Set([T, Math.ceil(T), 5, 10, 20, 50].filter(b => b >= T))].slice(0, 5);
  let pago = 'efectivo';
  const d = formulario('Cobrar', `<div class="total">${plata(T)}</div>
    <div class="chips" id="pago"><button type="button" class="on" data-p="efectivo">Efectivo</button><button type="button" data-p="transferencia">Transferencia</button></div>
    <div id="efe" style="display:grid;gap:12px"><label>¿Con cuánto paga?<input name="r" inputmode="decimal" placeholder="${T.toFixed(2)}" autocomplete="off"></label>
    <div class="chips" id="bil">${bil.map(b => `<button type="button" data-b="${b}">${b === T ? 'Exacto' : plata(b)}</button>`).join('')}</div>
    <div class="vuelto"><span>Vuelto</span><b id="vu">$0.00</b></div></div>
    <div class="dos"><label>Cliente <small>opcional</small><input name="cliente" autocomplete="off"></label><label>WhatsApp <small>opcional</small><input name="tel" inputmode="tel" placeholder="0991234567" autocomplete="off"></label></div>
    <button class="btn pri gr">Terminar venta</button>`, async f => {
    const rec = pago === 'efectivo' ? (f.r ? r2(pide(f.r, 'Lo que paga no es un número.')) : T) : T;
    if (rec < T) throw Error(`Faltan ${plata(T - rec)}.`);
    const v = db.item('venta', { t: Date.now(), num: numero(), items: carro.map(l => ({ ...l, sub: sub(l) })), total: T, pago, recibido: rec, cliente: f.cliente.trim(), tel: f.tel.trim() });
    await db.guardar(v, ...carro.filter(l => l.id).map(l => mov(l.id, -l.q, 'venta', { v: v.id })));
    carro = []; guardarCarro(); pito(); verVenta(v.id, true);
  });
  const r = $('[name=r]', d), vu = () => { const n = r.value ? num(r.value) : T; $('#vu', d).textContent = n >= T ? plata(n - T) : n >= 0 ? 'Faltan ' + plata(T - n) : '…'; };
  r.oninput = vu;
  $('#bil', d).onclick = e => { const b = e.target.dataset.b; if (b) { r.value = (+b).toFixed(2); vu(); } };
  $('#pago', d).onclick = e => { const p = e.target.dataset.p; if (!p) return; pago = p; for (const b of $('#pago', d).children) b.classList.toggle('on', b === e.target); $('#efe', d).style.display = p === 'efectivo' ? 'grid' : 'none'; };
}

// ---------- recibo ----------
const enc = (v, a) => `https://wa.me/${a}?text=${encodeURIComponent(texto(v, db.tienda()))}`;
const nat = window.Android; // presente solo dentro del APK
const b64 = f => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => mal(r.error); r.readAsDataURL(f); });
async function bajarArchivo(f) { if (nat) return nat.guardar(f.name, f.type, await b64(f)); const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); }
function verVenta(id, nueva) {
  const v = db.leer(id), t = db.tienda();
  const d = modal(nueva ? 'Venta guardada' : 'Recibo ' + v.num, `
    ${nueva && v.pago === 'efectivo' ? `<div class="vuelto"><span>Vuelto</span><b>${plata(v.recibido - v.total)}</b></div>` : ''}
    <pre class="rec"><div>${lineas(v, t).map(l => l.b ? `<b>${esc(l.s)}</b>` : esc(l.s)).join('\n')}</div></pre>
    <button class="btn ama gr" id="wa">Enviar PDF por WhatsApp</button>
    <div class="fila"><a class="btn" id="tx" target="_blank" rel="noopener" href="${enc(v, celular(v.tel))}">${celular(v.tel) ? 'Mensaje a ' + esc(v.tel) : 'Enviar como texto'}</a><button class="btn" id="im">Imprimir</button></div>
    ${nueva ? '<button class="btn pri gr" data-a="cerrar">Nueva venta</button>' : v.anulada ? '' : '<button class="btn rojo" id="an">Anular venta</button>'}`);
  $('#wa', d).onclick = async () => {
    const f = pdf(v, t);
    if (nat) return nat.compartir(f.name, f.type, await b64(f));
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: f.name }); } catch (e) { if (e.name !== 'AbortError') { bajarArchivo(f); aviso('Descargué el recibo. Adjúntalo en WhatsApp.'); } } }
    else { bajarArchivo(f); aviso('Descargué el recibo. Adjúntalo en WhatsApp.'); }
  };
  $('#im', d).onclick = () => {
    const l = lineas(v, t), pg = document.createElement('style');
    const alto = Math.max(81, Math.ceil(l.length * 3.9 + 12));
    pg.textContent = `@page{size:80mm ${alto}mm;margin:4mm 2mm}`;
    $('#impresion').textContent = l.map(x => x.s).join('\n');
    document.head.append(pg);
    if (nat) { nat.imprimir('Recibo ' + v.num, alto); return setTimeout(() => pg.remove(), 60000); }
    addEventListener('afterprint', () => pg.remove(), { once: true }); print();
  };
  $('#an', d)?.addEventListener('click', async () => {
    if (!await confirmar('¿Anular esta venta?', 'Deja de contar en tus totales y los productos vuelven al inventario.', 'Anular')) return;
    const { id: _, ...x } = db.leer(id); if (x.anulada) return d.close();
    await db.guardar(db.item('venta', { ...x, anulada: Date.now() }, id), ...x.items.filter(i => i.id).map(i => mov(i.id, i.q, 'anulada', { v: id })));
    d.close(); aviso('Venta anulada');
  });
}

// ---------- cierre de caja ----------
const efectivoDe = f => r2(db.ventas().filter(v => !v.anulada && v.pago === 'efectivo' && dia(v.t) === f).reduce((s, v) => s + v.total, 0));
function cierre(f) {
  const c = db.leer('cierre-' + f) || {}, ef = efectivoDe(f);
  const d = formulario('Cierre de caja', `<p class="nota">${fechaLarga(f)}</p><div class="vuelto"><span>Vendido en efectivo</span><b>${plata(ef)}</b></div>
    <div class="dos"><label>Con cuánto abriste<input name="fondo" inputmode="decimal" value="${c.fondo ?? ''}" placeholder="0.00"></label><label>Sacaste de la caja<input name="sal" inputmode="decimal" value="${c.salidas ?? ''}" placeholder="0.00"></label></div>
    <label>Cuánto hay contado<input name="con" inputmode="decimal" value="${c.contado ?? ''}"></label><p id="dif" style="font-weight:700"></p><button class="btn pri gr">Guardar cierre</button>`, async x => {
    const n = k => x[k] ? pide(x[k], 'Revisa los números.', 1) : 0;
    const contado = pide(x.con, 'Cuenta el dinero de la caja y escríbelo.', 1), esperado = r2(n('fondo') + ef - n('sal'));
    await db.guardar(db.item('cierre', { dia: f, fondo: n('fondo'), salidas: n('sal'), contado, efectivo: ef, dif: r2(contado - esperado), t: Date.now() }, 'cierre-' + f)); aviso('Cierre guardado');
  });
  const calc = () => { const g = k => num($(`[name=${k}]`, d).value) || 0, e = r2(g('fondo') + ef - g('sal')), h = $('[name=con]', d).value; $('#dif', d).textContent = `Debe haber ${plata(e)}` + (h ? ' · ' + difTxt(r2(num(h) - e)) : ''); };
  d.oninput = calc; calc();
}
const difTxt = x => !x ? 'cuadra exacto' : x > 0 ? `sobran ${plata(x)}` : x < 0 ? `faltan ${plata(-x)}` : '';
const fechaLarga = f => new Date(f + 'T12:00').toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });

// ---------- pantallas ----------
const filaP = (p, a) => { const s = db.stock(p.id), poco = p.minimo != null && s <= p.minimo;
  return `<li><button class="prod" data-a="${a}" data-id="${esc(p.id)}"><span class="x"><b>${esc(p.nombre)}</b><span>${esc(p.tam || (p.codigo ? '' : 'Sin código'))}</span></span><span class="d"><b>${plata(p.precio)}</b><span class="${poco ? 'poco' : ''}">${poco ? 'Quedan' : 'Hay'} ${cant(s)}${UNI[uni(p)]}</span></span></button></li>`; };
const filtrar = q => { const t = sinT(q).split(/\s+/).filter(Boolean); return db.productos().filter(p => t.every(x => sinT(p.nombre + ' ' + p.tam + ' ' + p.codigo).includes(x))); };
const buscador = ph => `<div class="busca"><input id="q" type="search" placeholder="${ph}" value="${esc(busq)}" autocomplete="off" enterkeyhint="search" aria-label="${ph}"></div>`;
const vacio = (t, s) => `<div class="vacio"><svg viewBox="0 0 88 64" stroke-width="3"><path d="M3 16V3h13M72 3h13v13M85 48v13H72M16 61H3V48"/><path d="M16 14v36M23 14v36M32 14v36M37 14v36M46 14v36M55 14v36M60 14v36M71 14v36" stroke-width="4" stroke-linecap="butt"/></svg><b>${t}</b><span>${s}</span></div>`;
const V = {
  vender: () => `<div class="pag vender"><div class="arr"><button class="btn pri gr todo" data-a="scanVender">${ic('scan')}Escanear productos</button>
    <div class="busca"><input id="q" type="search" placeholder="Buscar por nombre o código" autocomplete="off" aria-label="Buscar por nombre o código"><button class="btn" data-a="suelto">Sin registrar</button><ul class="lista sug" id="sug"></ul></div></div>
    <div class="carro">${carro.length ? `<ul class="lista">${carro.map((l, i) => `<li><div class="nm">${esc(l.nombre)} <span>${esc(l.tam)}</span></div><div class="sb">${plata(sub(l))}</div>
      <button class="pr" data-a="linPrecio" data-i="${i}">${plata(l.precio)}${l.uni === 'u' ? ' c/u' : ' por' + UNI[l.uni]}</button>
      <div class="pasos">${l.uni === 'u' ? `<button data-a="linMenos" data-i="${i}" aria-label="Quitar uno">${ic('menos')}</button>` : `<button data-a="linQuitar" data-i="${i}" aria-label="Quitar de la venta">${ic('x')}</button>`}<button class="q" data-a="linCant" data-i="${i}" aria-label="Cambiar cantidad">${cant(l.q)}${UNI[l.uni]}</button>${l.uni === 'u' ? `<button data-a="linMas" data-i="${i}" aria-label="Agregar uno">${ic('mas')}</button>` : ''}</div></li>`).join('')}</ul>` : vacio('Venta vacía', 'Escanea o busca un producto y el total se suma solo.')}</div>
    <div class="pie"><div><div>${carro.length ? `${carro.length} ${carro.length === 1 ? 'producto' : 'productos'} · <button data-a="vaciar" style="text-decoration:underline;min-height:32px">Vaciar</button>` : 'Total'}</div><div class="t">${plata(total())}</div></div><button class="btn pri gr" data-a="cobrar" ${carro.length ? '' : 'disabled'}>Cobrar</button></div></div>`,
  precios: () => {
    const p = verId && db.leer(verId);
    return `<div class="pag"><div style="display:grid;gap:12px"><button class="btn pri gr todo" data-a="scanPrecio">${ic('scan')}Escanear para ver el precio</button>
      ${p ? `<div class="etq"><div class="n">${esc(p.nombre)}</div><div class="g">${esc(p.tam)}</div><div class="p">${plata(p.precio)}${uni(p) === 'u' ? '' : ` <small>por${UNI[uni(p)]}</small>`}</div><div class="c">Hay ${cant(db.stock(p.id))}${UNI[uni(p)]} · ${p.codigo ? 'Código ' + esc(p.codigo) : 'Sin código'}</div></div>
      <div class="fila"><button class="btn ama" data-a="precio">Cambiar precio</button><button class="btn" data-a="editar">Editar todo</button><button class="btn" data-a="alCarro">Vender</button></div>` : ''}
      ${buscador('Buscar por nombre o código')}</div><ul class="lista" id="res">${listaRes()}</ul></div>`;
  },
  inventario: () => {
    const ps = db.productos(), pc = db.pocos(), val = ps.reduce((s, p) => s + Math.max(0, db.stock(p.id)) * (p.costo ?? 0), 0);
    return `<div class="pag"><div style="display:grid;gap:12px"><div class="fila"><button class="btn pri gr" data-a="scanInv">${ic('scan')}Escanear</button><button class="btn gr" data-a="nuevo">${ic('mas')}Sin código</button></div>
      ${ps.length ? `<p class="nota">${ps.length} ${ps.length === 1 ? 'producto' : 'productos'} · ${plata(val)} invertidos a precio de compra</p>` : ''}
      <div class="tabs"><button data-a="todos" class="${soloPocos ? '' : 'on'}">Todos</button><button data-a="pocos" class="${soloPocos ? 'on' : ''}">Quedan pocos (${pc.length})</button></div>${buscador('Buscar en el inventario')}</div>
      <ul class="lista inv" id="res">${listaRes()}</ul></div>`;
  },
  ventas: () => {
    const hoy = dia(Date.now()), d0 = new Date(diaSel + 'T12:00'); d0.setDate(d0.getDate() - rango + 1);
    const desde = dia(d0), todas = db.ventas().filter(v => dia(v.t) >= desde && dia(v.t) <= diaSel), vs = todas.filter(v => !v.anulada);
    const tot = r2(vs.reduce((s, v) => s + v.total, 0)), its = vs.flatMap(v => v.items);
    const gan = r2(its.filter(i => i.costo != null).reduce((s, i) => s + i.sub - i.costo * i.q, 0)), sinC = its.some(i => i.costo == null);
    const top = new Map(); for (const i of its) top.set(i.nombre, r2((top.get(i.nombre) || 0) + i.sub));
    const mx = [...top].sort((a, b) => b[1] - a[1]).slice(0, 6), ef = r2(vs.filter(v => v.pago === 'efectivo').reduce((s, v) => s + v.total, 0)), c = db.leer('cierre-' + diaSel);
    return `<div class="pag"><div style="display:grid;gap:10px"><div class="tabs">${[[1, 'Día'], [7, '7 días'], [30, '30 días']].map(([n, t]) => `<button data-a="rango" data-n="${n}" class="${rango === n ? 'on' : ''}">${t}</button>`).join('')}</div>
      <label>${rango === 1 ? 'Día' : 'Hasta el día'}<input type="date" id="dia" value="${diaSel}" max="${hoy}"></label></div>
      <div class="nums"><div><b>${plata(tot)}</b><span>Vendido</span></div><div><b>${gan < 0 ? '-' : ''}${plata(Math.abs(gan))}</b><span>Ganancia${sinC ? ' (faltan precios de compra)' : ''}</span></div><div><b>${plata(ef)}</b><span>En efectivo</span></div><div><b>${plata(tot - ef)}</b><span>Transferencias</span></div></div>
      ${rango === 1 ? `<div class="banda"><span>${c ? `Caja cerrada: ${difTxt(c.dif)}${c.efectivo !== efectivoDe(diaSel) ? '. Hubo cambios después, ciérrala otra vez' : ''}` : 'Caja sin cerrar'}</span><button class="btn" data-a="cierre">${c ? 'Ver cierre' : 'Cerrar caja'}</button></div>` : ''}
      <div class="cols"><section><h2>${vs.length} ${vs.length === 1 ? 'venta' : 'ventas'}</h2>${todas.length ? `<ul class="lista">${todas.slice(0, 300).map(v => `<li><button class="prod" data-a="verVenta" data-id="${esc(v.id)}"><span class="x ${v.anulada ? 'anu' : ''}"><b>${esc(v.items.map(i => i.nombre).join(', ').slice(0, 70))}</b><span>${fecha(v.t)}${v.cliente ? ' · ' + esc(v.cliente) : ''}</span></span><span class="d ${v.anulada ? 'anu' : ''}"><b>${plata(v.total)}</b><span>${v.anulada ? 'Anulada' : v.pago === 'efectivo' ? 'Efectivo' : 'Transfer.'}</span></span></button></li>`).join('')}</ul>` : '<p class="nota">No hay ventas en estas fechas.</p>'}</section>
      ${mx.length ? `<section><h2>Lo que más vendiste</h2>${mx.map(([n, s]) => `<div class="barra"><span>${esc(n)}</span><b>${plata(s)}</b><i style="width:${s / mx[0][1] * 100}%"></i></div>`).join('')}</section>` : ''}</div></div>`;
  },
  ajustes: () => {
    const t = db.tienda(), s = sync.sesion(), c = sync.config(), cop = LS('copia');
    return `<div class="pag" style="max-width:640px">
      ${instalar ? `<div class="banda"><span>Instala la app para abrirla como las demás.</span><button class="btn" data-a="instalar">Instalar</button></div>` : ''}
      <h2 style="margin-top:0">Datos de tu negocio</h2><p class="nota" style="margin-bottom:12px">Salen en el recibo.</p>
      <form id="ft"><label>Nombre<input name="nombre" value="${esc(t.nombre)}"></label><div class="dos"><label>RUC o cédula<input name="ruc" value="${esc(t.ruc)}" inputmode="numeric"></label><label>Teléfono<input name="telefono" value="${esc(t.telefono)}" inputmode="tel"></label></div>
      <label>Dirección<input name="direccion" value="${esc(t.direccion)}"></label><label>Mensaje al final<input name="mensaje" value="${esc(t.mensaje)}" placeholder="¡Gracias por su compra!"></label><button class="btn pri">Guardar</button></form>
      <h2>Teléfono y laptop conectados</h2>
      ${!c ? `<p>Falta conectar la base de datos en la nube. Mientras tanto, cada equipo guarda lo suyo.</p><p style="margin-top:12px"><button class="btn" data-a="nube">Conectar base de datos</button></p>`
      : s ? `<p>Entraste como <b>${esc(s.email)}</b>. ${esc(sync.estado.txt)}${sync.estado.t ? ', última vez ' + fecha(sync.estado.t).slice(11) : ''}</p>${sync.estado.error ? `<p style="color:var(--rojo)">${esc(sync.estado.error)}</p>` : ''}<div class="fila" style="margin-top:12px"><button class="btn" data-a="sincro">Sincronizar ahora</button><button class="btn" data-a="salir">Salir</button></div>`
      : `<p>Usa el mismo correo y clave en los dos equipos.</p><form id="fs" style="margin-top:12px"><label>Correo<input name="email" type="email" autocomplete="username"></label><label>Clave<input name="clave" type="password" autocomplete="current-password"></label><div class="fila"><button class="btn pri" value="entrar">Entrar</button><button class="btn" value="crear">Crear cuenta</button></div></form>`}
      <h2>Copia de seguridad</h2><p class="nota">${cop ? 'Última copia: ' + fecha(cop) : 'Todavía no has hecho ninguna copia.'} También sirve para pasar los datos a otro equipo.</p>
      <div class="fila" style="margin-top:12px"><button class="btn" data-a="copia">Guardar copia</button><button class="btn" data-a="restaurar">Cargar copia</button></div><input type="file" id="arch" accept=".json,application/json" hidden></div>`;
  },
};
const listaRes = () => {
  let ps = filtrar(busq); if (ruta === 'inventario' && soloPocos) ps = ps.filter(p => db.pocos().includes(p));
  if (!db.productos().length) return vacio('Todavía no hay productos', 'Escanea el primero para registrarlo.');
  if (!ps.length) return `<li class="vacio">${soloPocos && !busq ? 'Nada por acabarse.' : 'No encontré ese producto.'}</li>`;
  return ps.slice(0, 200).map(p => filaP(p, ruta === 'precios' ? 'ver' : 'detalle')).join('') + (ps.length > 200 ? `<li class="vacio">Hay ${ps.length}. Busca por nombre para ver los demás.</li>` : '');
};
function detalle(id) {
  const p = db.leer(id), ms = db.lista('mov').filter(m => m.p === id).sort((a, b) => b.t - a.t).slice(0, 12);
  const N = { inicial: 'Primer registro', entrada: 'Entrada', conteo: 'Corrección', venta: 'Venta', anulada: 'Venta anulada' };
  const d = modal(p.nombre, `<div class="etq"><div class="g">${esc(p.tam)}</div><div class="p">${cant(db.stock(id))}<small>${UNI[uni(p)] || ' en inventario'}</small></div><div class="c">Se vende a ${plata(p.precio)}${p.costo != null ? ` · Compra ${plata(p.costo)} · Ganas ${plata(p.precio - p.costo)}` : ''}</div></div>
    <div class="fila"><button class="btn pri" data-x="e">Agregar</button><button class="btn" data-x="c">Corregir</button><button class="btn" data-x="p">Editar</button></div>
    ${ms.length ? `<ul class="lista">${ms.map(m => `<li class="barra"><span>${N[m.m] || ''} <span class="nota">${fecha(m.t)}</span></span><b>${m.q > 0 ? '+' : ''}${cant(m.q)}</b></li>`).join('')}</ul>` : ''}`);
  d.addEventListener('click', e => { const x = e.target.dataset.x; if (!x) return; d.close(); ({ e: entrada, c: contar, p: fichaProducto })[x](p); });
}

function pintar() {
  const n = db.pocos().length, t = db.tienda();
  $('#nav').innerHTML = SECC.map(([r, x, i]) => `<a href="#${r}" class="${ruta === r ? 'on' : ''}" ${ruta === r ? 'aria-current="page"' : ''}>${ic(i)}${x}${r === 'inventario' && n ? `<b aria-label="${n} con poco inventario">${n}</b>` : ''}</a>`).join('');
  const s = sync.sesion(), e = sync.estado;
  $('#cab').innerHTML = `<h1>${esc(t.nombre || 'Mi tienda')}</h1><a href="#ajustes" class="nube ${s && e.txt === 'Al día' ? 'ok' : s ? 'mal' : ''}" style="text-decoration:none"><i></i>${esc(s ? e.txt || 'Conectando' : 'Solo este equipo')}</a>`;
  const m = $('#main'), y = m.scrollTop, cy = $('.carro')?.scrollTop, f = document.activeElement, foco = f?.id === 'q' && m.contains(f), val = foco ? f.value : '';
  let av = '';
  if (swNuevo) av += `<div class="banda" style="margin:12px 16px 0"><span>Hay una versión nueva de la app.</span><button class="btn" data-a="actualizar">Actualizar</button></div>`;
  if (!s && ruta !== 'vender' && ruta !== 'ajustes' && db.ventas().length > 5 && Date.now() - (LS('copia') || 0) > 7 * 864e5) av += `<div class="banda al" style="margin:12px 16px 0"><span>Haz una copia de seguridad para no perder tus datos.</span><button class="btn" data-a="copia">Guardar copia</button></div>`;
  m.innerHTML = av + V[ruta]();
  m.scrollTop = y; if ($('.carro')) $('.carro').scrollTop = cy || 0;
  if (foco && $('#q')) { const q = $('#q'); if (ruta !== 'vender') q.value = val; q.focus(); }
}
// Cambios que llegan de la nube: no borrar lo que se está escribiendo en Ajustes o en el buscador
function repintar() {
  const a = document.activeElement;
  if ($('#main').contains(a) && a.matches('input:not(#q),textarea') || ruta === 'vender' && $('#q')?.value) return;
  pintar();
}
function ir() {
  const r = location.hash.slice(1); const antes = ruta; ruta = V[r] ? r : 'vender';
  if (antes !== ruta) { busq = ''; soloPocos = false; $('#main').scrollTop = 0; }
  pintar();
  if (ruta === 'vender' && matchMedia('(min-width:900px) and (pointer:fine)').matches) $('#q').focus(); // listo para lector USB
}

// ---------- acciones ----------
const verPrecio = c => { const p = db.porCodigo(c); if (p) { pito(); verId = p.id; pintar(); } else { pito(true); fichaProducto(null, c, x => { verId = x.id; pintar(); }); } return 'cerrar'; };
const A = {
  cerrar: b => b.closest('dialog').close(),
  scanVender: () => camara('Vender', venderCodigo, '<button class="btn ama" data-a="cerrar">Listo</button>'),
  scanPrecio: () => camara('Ver precio', verPrecio),
  scanInv: () => camara('Agregar al inventario', c => { const p = db.porCodigo(c); pito(!p); const l = x => `<span>${esc(x)}</span>`; if (p) { entrada(p); return l(p.nombre); } fichaProducto(null, c); return l('Producto nuevo'); }, '<button class="btn ama" data-a="cerrar">Listo</button>'),
  suelto, cobrar, nuevo: () => fichaProducto(),
  linMas: b => { carro[b.dataset.i].q++; guardarCarro(); },
  linMenos: b => { const l = carro[b.dataset.i]; if (--l.q <= 0) carro.splice(b.dataset.i, 1); guardarCarro(); },
  linQuitar: b => { carro.splice(b.dataset.i, 1); guardarCarro(); },
  linCant: b => cambiarLinea(+b.dataset.i, 'q'), linPrecio: b => cambiarLinea(+b.dataset.i, 'precio'),
  vaciar: async () => { if (await confirmar('¿Vaciar la venta?', 'Se quitan todos los productos de esta venta.', 'Vaciar')) { carro = []; guardarCarro(); } },
  sug: b => { agregar(db.leer(b.dataset.id)); limpiarQ(); },
  ver: b => { verId = b.dataset.id; pintar(); $('#main').scrollTop = 0; },
  precio: () => cambiarPrecio(db.leer(verId)), editar: () => fichaProducto(db.leer(verId)),
  alCarro: () => { agregar(db.leer(verId)); location.hash = 'vender'; },
  detalle: b => detalle(b.dataset.id),
  todos: () => { soloPocos = false; pintar(); }, pocos: () => { soloPocos = true; pintar(); },
  rango: b => { rango = +b.dataset.n; pintar(); }, verVenta: b => verVenta(b.dataset.id), cierre: () => cierre(diaSel),
  instalar: async () => { instalar.prompt(); await instalar.userChoice; instalar = null; pintar(); },
  actualizar: () => swNuevo.postMessage('actualizar'),
  sincro: () => sync.sincronizar(), salir: async () => { if (await confirmar('¿Salir de la cuenta?', 'Los datos siguen en este equipo, pero deja de sincronizar.', 'Salir')) { sync.salir(); pintar(); } },
  nube: () => formulario('Conectar base de datos', '<p>Pega aquí el bloque <b>firebaseConfig</b> que te da Firebase.</p><textarea name="c" rows="7" aria-label="firebaseConfig"></textarea><button class="btn pri gr">Conectar</button>', async f => { sync.ponerConfig(f.c); pintar(); }),
  copia: () => {
    const f = new File([JSON.stringify({ app: 'mitienda', v: 1, t: Date.now(), items: db.crudos().map(({ dirty, ...i }) => i) })], `copia-tienda-${dia(Date.now())}.json`, { type: 'application/json' });
    bajarArchivo(f); if (nat) return; // el APK avisa con guardado() cuando termina
    LS('copia', Date.now()); aviso('Copia guardada en Descargas'); pintar();
  },
  restaurar: () => $('#arch').click(),
};
const limpiarQ = () => { const q = $('#q'); if (q) { q.value = ''; if ($('#sug')) $('#sug').innerHTML = ''; } };
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a]?.(b); });
document.addEventListener('input', e => {
  if (e.target.id !== 'q') return;
  if (ruta === 'vender') $('#sug').innerHTML = e.target.value.trim() ? filtrar(e.target.value).slice(0, 8).map(p => filaP(p, 'sug')).join('') || '<li class="vacio" style="padding:16px">No encontré ese producto.</li>' : '';
  else { busq = e.target.value; $('#res').innerHTML = listaRes(); }
});
document.addEventListener('keydown', e => { // Enter en el buscador: también sirve con lector USB
  if (e.target.id !== 'q' || e.key !== 'Enter') return;
  e.preventDefault(); const t = normal(e.target.value); if (!t) return;
  const c = db.porCodigo(t), r = filtrar(t);
  const esCod = c || /^\d{8,14}$/.test(t);
  if (ruta === 'vender') { if (esCod) { limpiarQ(); venderCodigo(t); } else if (r.length === 1) { limpiarQ(); agregar(r[0]); } }
  else if (esCod) { e.target.value = busq = ''; if (ruta === 'precios') verPrecio(t); else if (c) entrada(c); else fichaProducto(null, t); pintar(); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'dia' && e.target.value) { diaSel = e.target.value; e.target.blur(); pintar(); }
  if (e.target.id === 'arch' && e.target.files[0]) {
    try {
      const j = JSON.parse(await e.target.files[0].text());
      if (j.app !== 'mitienda' || !Array.isArray(j.items) || !j.items.every(i => i.id && i.k && i.d && i.u > 0)) throw 0;
      if (await confirmar('¿Cargar esta copia?', `Es del ${fecha(j.t)}. Se junta con lo que ya hay aquí; si algo está en los dos lados, queda lo más reciente.`, 'Cargar')) { await db.mezclar(j.items, true); sync.pronto(); aviso('Copia cargada'); }
    } catch { aviso('Ese archivo no es una copia de esta app.', true); }
    e.target.value = '';
  }
});
document.addEventListener('submit', async e => {
  const f = e.target; if (f.id !== 'ft' && f.id !== 'fs') return;
  e.preventDefault(); const x = Object.fromEntries(new FormData(f)); document.activeElement?.blur();
  if (f.id === 'ft') { await db.guardar(db.item('tienda', x, 'tienda')); return aviso('Datos guardados'); }
  try { await sync.entrar(x.email.trim(), x.clave, e.submitter?.value === 'crear'); pintar(); if (!sync.estado.error) aviso('Listo, este equipo está conectado'); } catch (er) { aviso(er.message, true); }
});
// Lo llama el APK: botón Atrás del teléfono y fin de guardar un archivo
window.atras = () => {
  const d = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (d) { d.close(); return true; }
  if (ruta !== 'vender') { location.hash = 'vender'; return true; }
  return false;
};
window.guardado = ok => { if (ok) { LS('copia', Date.now()); pintar(); } };
addEventListener('hashchange', ir);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); instalar = e; if (ruta === 'ajustes') repintar(); });

db.iniciar(local => { repintar(); if (local) sync.pronto(); }).then(() => {
  ir(); sync.iniciarSync(repintar);
  let hoy = dia(Date.now()); setInterval(() => { const h = dia(Date.now()); if (h !== hoy) { if (diaSel === hoy) diaSel = h; hoy = h; repintar(); } }, 30000);
}).catch(e => { console.error(e); $('#main').innerHTML = '<div class="pag"><h2>No se pudieron abrir los datos</h2><p>Cierra las otras ventanas de la app y ábrela otra vez. Si usas modo incógnito, ábrela en una ventana normal.</p></div>'; });

if ('serviceWorker' in navigator) {
  const habia = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => {
    const mira = w => { if (w && w.state === 'installed' && navigator.serviceWorker.controller) { swNuevo = w; repintar(); } };
    mira(r.waiting); r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => mira(w)); });
    setInterval(() => r.update().catch(() => {}), 36e5);
  }).catch(console.error);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (habia) location.reload(); });
}
