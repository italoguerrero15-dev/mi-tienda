// Datos locales (IndexedDB). Todo se guarda como "items": {id, k: tipo, u: fecha de cambio, d: datos, del, dirty}
// Tipos: producto, mov (movimiento de inventario), venta, cierre, tienda (datos del negocio)
const items = new Map();
let db, onChange = () => {};
const canal = 'BroadcastChannel' in self ? new BroadcastChannel('ventas') : null;

const abrir = () => new Promise((ok, mal) => {
  const r = indexedDB.open('ventas', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => mal(r.error);
});
const cargar = () => new Promise((ok, mal) => {
  const r = db.transaction('items').objectStore('items').getAll();
  r.onsuccess = () => { items.clear(); for (const i of r.result) items.set(i.id, i); invalidar(); ok(); };
  r.onerror = () => mal(r.error);
});

export async function iniciar(cb) {
  db = await abrir();
  await cargar();
  onChange = cb;
  if (canal) canal.onmessage = async () => { await cargar(); onChange(false); };
  navigator.storage?.persist?.().catch(() => {});
}

// Escribe varios items en una sola transacción: o se guardan todos o ninguno
export function guardarCrudos(lista, local = true) {
  if (!lista.length) return Promise.resolve();
  return new Promise((ok, mal) => {
    const t = db.transaction('items', 'readwrite'), s = t.objectStore('items');
    for (const i of lista) s.put(i);
    t.oncomplete = () => {
      for (const i of lista) items.set(i.id, i);
      invalidar(); canal?.postMessage(1); onChange(local); ok();
    };
    t.onerror = t.onabort = () => mal(t.error);
  });
}
export const nuevoId = () => crypto.randomUUID();
export function item(k, d, id = nuevoId(), del = false) {
  const antes = items.get(id);
  return { id, k, d, u: Math.max(Date.now(), (antes?.u || 0) + 1), del, dirty: 1 };
}
export const guardar = (...lista) => guardarCrudos(lista);
export const crudo = id => items.get(id);
export const crudos = () => [...items.values()];
export const leer = id => { const i = items.get(id); return i && !i.del ? { id, ...i.d } : null; };

// ---- vistas calculadas, se rehacen solo cuando algo cambia ----
let cache = {};
const invalidar = () => { cache = {}; };
const memo = (n, f) => cache[n] ??= f();
export const lista = k => memo('l' + k, () => crudos().filter(i => i.k === k && !i.del).map(i => ({ id: i.id, ...i.d })));
export const productos = () => memo('prod', () => lista('producto').slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
export const ventas = () => memo('ven', () => lista('venta').slice().sort((a, b) => b.t - a.t));
const stocks = () => memo('stk', () => {
  const m = new Map();
  for (const v of lista('mov')) m.set(v.p, (m.get(v.p) || 0) + v.q);
  return m;
});
export const stock = id => Math.round((stocks().get(id) || 0) * 1000) / 1000;
export const porCodigo = c => memo('cod', () => new Map(productos().filter(p => p.codigo).map(p => [p.codigo, p]))).get(c);
export const pocos = () => productos().filter(p => p.minimo != null && stock(p.id) <= p.minimo);
export const tienda = () => leer('tienda') || { nombre: 'Mi tienda' };

// Junta datos de otro equipo o de una copia: gana el cambio más reciente
export function mezclar(nuevos, sucio) {
  const van = [];
  for (const n of nuevos) {
    const l = items.get(n.id);
    if (!l || n.u > l.u) van.push({ id: n.id, k: n.k, u: n.u, d: n.d, del: !!n.del, dirty: sucio ? 1 : 0 });
    else if (l.u > n.u && !l.dirty) van.push({ ...l, dirty: 1 });
  }
  return guardarCrudos(van, false).then(() => van.length);
}
