// Sincronización con Firestore por REST: sube lo cambiado, baja lo nuevo. Sin internet, la app sigue y esto espera.
import { FIREBASE } from './config.js';
import { crudos, crudo, guardarCrudos, mezclar } from './db.js';

const L = (k, v) => v === undefined ? JSON.parse(localStorage.getItem('sync.' + k) || 'null')
  : v === null ? localStorage.removeItem('sync.' + k) : localStorage.setItem('sync.' + k, JSON.stringify(v));
export const config = () => L('config') || (FIREBASE.apiKey ? FIREBASE : null);
export const sesion = () => L('sesion');
export const estado = { txt: '', error: '' };
let avisar = () => {}, token = null, vence = 0, corriendo = null, otra = false, espera;

const emu = () => config()?.emulador; // solo para pruebas
const urlAuth = () => emu() ? `http://${emu()}:9099/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
const urlTok = () => emu() ? `http://${emu()}:9099/securetoken.googleapis.com` : 'https://securetoken.googleapis.com';
const urlDb = () => (emu() ? `http://${emu()}:8080` : 'https://firestore.googleapis.com') + '/v1/' + raiz();
const raiz = () => `projects/${config().projectId}/databases/(default)/documents`;

export function ponerConfig(texto) {
  const v = n => texto.match(new RegExp(`["']?${n}["']?\\s*:\\s*["']([^"']+)["']`))?.[1];
  const c = { apiKey: v('apiKey'), projectId: v('projectId') };
  if (!c.apiKey || !c.projectId) throw Error('Ahí no encuentro apiKey y projectId. Copia el bloque completo de Firebase.');
  L('config', c);
}

const ERR = {
  EMAIL_EXISTS: 'Ese correo ya tiene cuenta. Toca "Entrar".',
  EMAIL_NOT_FOUND: 'No hay cuenta con ese correo.', INVALID_PASSWORD: 'Clave incorrecta.',
  INVALID_LOGIN_CREDENTIALS: 'Correo o clave incorrectos.', INVALID_EMAIL: 'Ese correo no es válido.',
  WEAK_PASSWORD: 'La clave debe tener al menos 6 caracteres.', MISSING_PASSWORD: 'Escribe la clave.',
  OPERATION_NOT_ALLOWED: 'Falta activar "Correo electrónico/contraseña" en Firebase.',
  CONFIGURATION_NOT_FOUND: 'Falta activar Authentication en Firebase.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Demasiados intentos. Espera unos minutos.',
};
async function pedir(url, op) {
  let r;
  try { r = await fetch(url, op); } catch { throw Object.assign(Error('Sin conexión'), { red: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = (Array.isArray(j) ? j[0] : j).error || {}, clave = String(e.message || '').split(/[ :]/)[0];
    throw Object.assign(Error(ERR[clave] || (r.status === 403 ? 'Firebase no dio permiso. Revisa las reglas de Firestore.' : r.status === 404 ? 'Falta crear la base de datos Firestore.' : e.message || 'Error ' + r.status)), { status: r.status, clave });
  }
  return j;
}
const post = (url, body, h = {}) => pedir(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(body) });

export async function entrar(email, password, nueva) {
  const r = await post(`${urlAuth()}/v1/accounts:${nueva ? 'signUp' : 'signInWithPassword'}?key=${config().apiKey}`, { email, password, returnSecureToken: true });
  if (L('uid') !== r.localId) { // cuenta distinta: hay que subir todo lo de este equipo
    await guardarCrudos(crudos().map(i => ({ ...i, dirty: 1 })), false);
    L('cursor', null); L('uid', r.localId);
  }
  token = r.idToken; vence = Date.now() + r.expiresIn * 1000 - 60000;
  L('sesion', { uid: r.localId, email: r.email, refresh: r.refreshToken });
  await sincronizar();
}
export function salir() { L('sesion', null); token = null; estado.txt = estado.error = ''; avisar(); }

async function auth() {
  if (!token || Date.now() > vence) {
    const s = sesion();
    let r;
    try {
      r = await pedir(`${urlTok()}/v1/token?key=${config().apiKey}`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh }) });
    } catch (e) {
      if (/TOKEN_EXPIRED|USER_|INVALID_REFRESH/.test(e.clave || '')) { L('sesion', null); throw Error('La sesión venció. Vuelve a entrar en Ajustes.'); }
      throw e;
    }
    token = r.id_token; vence = Date.now() + r.expires_in * 1000 - 60000;
    L('sesion', { ...s, refresh: r.refresh_token });
  }
  return { Authorization: 'Bearer ' + token };
}

async function bajar(uid) {
  const desde = L('cursor') || '1970-01-01T00:00:00Z';
  const orden = [{ field: { fieldPath: 's' } }, { field: { fieldPath: '__name__' } }];
  let sigue = null, max = desde, leido;
  for (;;) {
    const q = { from: [{ collectionId: 'items' }], orderBy: orden, limit: 300,
      where: { fieldFilter: { field: { fieldPath: 's' }, op: 'GREATER_THAN', value: { timestampValue: desde } } } };
    if (sigue) q.startAt = { values: sigue, before: false };
    const r = await post(`${urlDb()}/tiendas/${uid}:runQuery`, { structuredQuery: q }, await auth());
    leido ??= r.find(x => x.readTime)?.readTime;
    const docs = r.filter(x => x.document).map(x => x.document);
    await mezclar(docs.map(({ name, fields: f }) => ({ id: name.split('/').pop(), k: f.k.stringValue, u: +f.u.integerValue, d: JSON.parse(f.d.stringValue), del: f.del.booleanValue })), false);
    if (docs.length) { const u = docs.at(-1); max = u.fields.s.timestampValue; sigue = [{ timestampValue: max }, { referenceValue: u.name }]; }
    if (docs.length < 300) break;
  }
  // margen de 15 s por si otro equipo estaba guardando en ese mismo instante
  if (max !== desde) {
    const tope = new Date(Date.parse(leido) - 15000).toISOString();
    L('cursor', Date.parse(max) < Date.parse(tope) ? max : Date.parse(tope) > Date.parse(desde) ? tope : desde);
  }
}
async function subir(uid) {
  for (;;) {
    const van = crudos().filter(i => i.dirty).slice(0, 200);
    if (!van.length) return;
    await post(`${urlDb()}:commit`, { writes: van.map(i => ({
      update: { name: `${raiz()}/tiendas/${uid}/items/${i.id}`, fields: { k: { stringValue: i.k }, u: { integerValue: String(i.u) }, d: { stringValue: JSON.stringify(i.d) }, del: { booleanValue: !!i.del } } },
      updateTransforms: [{ fieldPath: 's', setToServerValue: 'REQUEST_TIME' }] })) }, await auth());
    await guardarCrudos(van.filter(i => crudo(i.id).u === i.u).map(i => ({ ...i, dirty: 0 })), false);
  }
}
async function vuelta() {
  const s = sesion();
  if (!config() || !s) return;
  if (!navigator.onLine) { estado.txt = 'Sin internet'; estado.error = ''; return avisar(); }
  try {
    await bajar(s.uid); await subir(s.uid);
    estado.txt = 'Al día'; estado.error = ''; estado.t = Date.now();
  } catch (e) { estado.txt = e.red ? 'Sin internet' : 'No se pudo sincronizar'; estado.error = e.red ? '' : e.message; }
  avisar();
}
export function sincronizar() {
  if (corriendo) { otra = true; return corriendo; }
  corriendo = (async () => { do { otra = false; await vuelta(); } while (otra); })().finally(() => { corriendo = null; });
  return corriendo;
}
export const pronto = () => { clearTimeout(espera); espera = setTimeout(sincronizar, 1200); };
export function iniciarSync(cb) {
  avisar = cb;
  addEventListener('online', sincronizar);
  addEventListener('offline', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => { if (!document.hidden) sincronizar(); }, 25000);
  sincronizar();
}
