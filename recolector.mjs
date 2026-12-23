// Lee SENAPRED (como un visitante de su página), CONAF vía Minsal y Telegram. Escribe datos/estado.json y datos/registro.csv
import { chromium } from 'playwright';
import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import { leerAlerta, leerFoco, activo, cruzar, leerTelegram, esEvacuacion, claveEvacuacion, abrirComunas, ubicacionDudosa } from './nucleo.mjs';

const MINSAL = 'https://services3.arcgis.com/CNzkI2T3GmfwkaAR/arcgis/rest/services/';
const CAPA = process.env.CAPA_FOCOS || 'IIFF_2026_2027_CONAF_PowerBI_Puntos_Vista'; // cambia cada temporada
const ANILLOS = process.env.CAPA_ANILLOS || 'IIFF_2026_2027_Anillos_5km_Activos_Vista';
const pedir = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(25000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r; };
const arcgis = async (capa, q) => { const j = await (await pedir(`${MINSAL}${capa}/FeatureServer/0/query?f=json&returnGeometry=false&${q}`)).json(); if (j.error) throw Error(j.error.message); return j; };

async function senapred() {
  const nav = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  try {
    const p = await (await nav.newContext({ timezoneId: 'America/Santiago', locale: 'es-CL' })).newPage();
    let items = null, error = null;
    const listo = new Promise(ok => p.on('response', async r => {
      if (!r.url().includes('/graphql') || r.request().method() !== 'POST') return;
      try { const j = await r.json(), d = j.data?.alertasByDate; if (d) { items = d.items; ok(); } else if (j.errors) error = j.errors[0].message; } catch {}
    }));
    await p.goto('https://senapred.cl/alertas/', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await Promise.race([listo, p.waitForTimeout(40000)]);
    if (!items) throw Error(error || 'la página no entregó alertas');
    return { total: items.length, alertas: items.map(leerAlerta).filter(Boolean) };
  } finally { await nav.close(); }
}
async function conaf() {
  const focos = []; for (let o = 0; ; o += 1000) { const j = await arcgis(CAPA, `where=1%3D1&outFields=*&orderByFields=OBJECTID&resultRecordCount=1000&resultOffset=${o}`); focos.push(...j.features.map(leerFoco)); if (!j.exceededTransferLimit) break; }
  if (!focos.length) throw Error('capa vacía');
  let lectura = null; try { lectura = (await arcgis(ANILLOS, 'where=1%3D1&outFields=LECTURA&resultRecordCount=1')).features[0]?.attributes.LECTURA ?? null; } catch {}
  return { total: focos.length, focos, lectura: lectura && new Date(lectura).toISOString() };
}
async function telegram() {
  const m = leerTelegram(await (await pedir('https://t.me/s/SenapredChile')).text()); if (!m.length) throw Error('sin mensajes');
  return { total: m.length, mensajes: m };
}
const medir = async f => { const t = Date.now(); try { return { ok: true, ms: 0, ...(await f()), ms: Date.now() - t }; } catch (e) { return { ok: false, ms: Date.now() - t, error: String(e.message).split('\n')[0].slice(0, 160) }; } };

await mkdir('datos', { recursive: true });
const antes = await readFile('datos/estado.json', 'utf8').then(JSON.parse).catch(() => null);
const [s, c, t] = await Promise.all([medir(senapred), medir(conaf), medir(telegram)]), ahora = new Date().toISOString();
const fuente = (n, r, extra = {}) => ({ ok: r.ok, ultimo_ok: r.ok ? ahora : antes?.fuentes?.[n]?.ultimo_ok ?? null, error: r.error ?? null, ...extra });
// Si una fuente falla se conserva el último dato bueno, con su hora. Nunca se publica una lista vacía por un error.
const comunas = abrirComunas(JSON.parse(await readFile(new URL('./comunas.json', import.meta.url), 'utf8')));
const todos = c.ok ? c.focos : antes?.focos ?? [];
const alertas = s.ok ? s.alertas.map(a => ({ ...a, ...cruzar(a, todos) })) : antes?.alertas ?? [];
const usados = new Set(alertas.map(a => a.foco));
const estado = { generado: ahora, fuentes: { senapred: fuente('senapred', s), conaf: fuente('conaf', c, { lectura: c.ok ? c.lectura : antes?.fuentes?.conaf?.lectura ?? null }), telegram: fuente('telegram', t) },
  alertas, focos: todos.filter(f => activo(f) || usados.has(f.id)),
  dudosos: todos.filter(f => activo(f) && ubicacionDudosa(f, comunas)).map(f => f.id),
  evacuaciones: (t.ok ? t.mensajes.filter(esEvacuacion).map(m => ({ ...m, clave: claveEvacuacion(m) })) : antes?.evacuaciones ?? []).filter(m => Date.now() - Date.parse(m.fecha) < 864e5) };
await writeFile('datos/estado.json', JSON.stringify(estado, null, 1));
const reg = 'datos/registro.csv', cab = 'hora_utc,senapred_ok,senapred_ms,alertas_total,alertas_forestales,con_coordenada,conaf_ok,conaf_ms,focos_total,focos_activos,atraso_conaf_min,telegram_ok,telegram_ms,evacuaciones_24h,errores\n';
if (!(await readFile(reg).catch(() => null))) await writeFile(reg, cab);
const at = c.lectura ? ((Date.parse(ahora) - Date.parse(c.lectura)) / 6e4).toFixed(1) : '';
await appendFile(reg, [ahora, s.ok, s.ms, s.total ?? '', s.ok ? alertas.length : '', s.ok ? alertas.filter(a => a.foco).length : '', c.ok, c.ms, c.total ?? '', c.ok ? todos.filter(f => f.estado !== 'Extinguido').length : '', at, t.ok, t.ms, t.ok ? estado.evacuaciones.length : '', '"' + [s, c, t].map(r => r.error).filter(Boolean).join(' | ').replace(/"/g, "'") + '"'].join(',') + '\n');
console.log(JSON.stringify({ ahora, senapred: s.ok ? `${s.total} alertas, ${alertas.length} forestales` : s.error, conaf: c.ok ? `${c.total} incendios, atraso ${at} min` : c.error, telegram: t.ok ? `${t.total} mensajes` : t.error }, null, 1));
