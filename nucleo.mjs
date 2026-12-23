// Núcleo de FocoForestal: ordenar, cruzar y medir. Sin red ni pantalla. Lo usan la app y el recolector.
export const limpiar = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\/\/.*$/, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const base = s => limpiar(s).replace(/ \d+$/, ''); // CONAF renombra: "Santa Rosa" pasó a "Santa Rosa 2"

// Claves para comparar lugares aunque cada fuente los escriba distinto
const ALIAS = { lacalera: 'calera', llayllay: 'llaillay', trehuaco: 'treguaco', marchihue: 'marchigue', paiguano: 'paihuano', aisen: 'aysen', coihaique: 'coyhaique', puertoaysen: 'aysen', valledelhuasco: 'huasco', monte: 'elmonte' };
export const clave = s => { const k = limpiar(s).replace(/^(provincia|comuna)s? de(l| la)? /, '').replace(/ /g, ''); return ALIAS[k] || k; };
const REGIONES = [['arica', 'arica'], ['tarapaca', 'tarapaca'], ['antofagasta', 'antofagasta'], ['atacama', 'atacama'], ['coquimbo', 'coquimbo'], ['valparaiso', 'valparaiso'], ['metropolitana', 'metropolitana'], ['higgins', 'ohiggins'], ['maule', 'maule'], ['nuble', 'nuble'], ['bio', 'biobio'], ['araucania', 'araucania'], ['rios', 'losrios'], ['lagos', 'loslagos'], ['aysen', 'aysen'], ['aisen', 'aysen'], ['magallanes', 'magallanes']];
export const claveRegion = s => { const k = limpiar(s); return REGIONES.find(([p]) => k.includes(p))?.[1] || null; };

export const texto = h => (h || '').replace(/<\/(p|tr|div|li)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\u200b/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
const campo = (t, n) => t.match(new RegExp('(?:^|\\n)' + n + '\\s*:?\\s*\\n?\\s*([^\\n]+)', 'i'))?.[1]?.trim() ?? null;
const lista = s => (s || '').split(/,| y (?=[A-ZÁÉÍÓÚÑ])/).map(x => x.trim()).filter(Boolean);
const FIN = '(?=,? por |,? regi[oó]n |,? provincias? de| y (?:la |las )?(?:comunas?|provincias?) de|$)';

export function leerAlerta(a) {
  let m = {}; try { m = JSON.parse(a.metaData || '{}'); } catch {}
  const titulo = (a.titulo || '').replace(/\s+/g, ' ').trim();
  if (!/incendio.*forestal/i.test((m.nombreVariable || a.variableRiesgo?.nombre || '') + ' ' + titulo)) return null;
  const t = texto(a.contenido);
  const nivel = /alerta roja/i.test(titulo) ? 'roja' : /alerta amarilla/i.test(titulo) ? 'amarilla' : /preventiva/i.test(titulo) ? 'preventiva' : { r: 'roja', a: 'amarilla', v: 'preventiva' }[m.codigoAlertaEvento] || null;
  // SENAPRED a veces deja vacíos los campos de zona: se completa con el título
  const comunas = lista(m.comunas || titulo.match(new RegExp('comunas? de (.+?)' + FIN, 'i'))?.[1]);
  const provT = lista(titulo.match(new RegExp('provincias? del? (.+?)' + FIN, 'i'))?.[1]);
  const provincias = provT.length ? provT : comunas.length ? [] : lista(m.provincias);
  const region = m.regiones || titulo.match(/regi[oó]n [^,]+?(?= por |$)/i)?.[0] || null;
  const ha = campo(t, 'Superficie')?.match(/\d[\d.,]*/)?.[0];
  return { id: a.id, nivel, titulo, comunas, provincias, region, cancelada: /se cancela alerta/i.test(titulo),
    claves: { comunas: comunas.map(clave), provincias: provincias.map(clave), region: comunas.length || provincias.length ? null : claveRegion(region) },
    fecha: a.fechaHora, incendio: campo(t, 'Nombre del incendio'), superficie_ha: ha ? Number(ha.replace(/[.,]$/, '').replace(',', '.')) : null,
    estado: campo(t, 'Estado'), texto: t, enlace: 'https://senapred.cl/alerta/' + a.urlAccess };
}
/** ¿La alerta cubre este lugar? Devuelve 'comuna', 'provincia', 'region' o null. */
export function alcance(al, lugar) {
  const k = al.claves; if (!k || !lugar?.comuna) return null;
  if (k.comunas.includes(clave(lugar.comuna))) return 'comuna';
  if (k.provincias.includes(clave(lugar.provincia))) return 'provincia';
  return k.region && k.region === claveRegion(lugar.region) ? 'region' : null;
}

export function leerFoco(f) {
  const a = f.attributes || f, ok = a.lat != null && a.lon != null && a.lat < -17 && a.lat > -56.6 && a.lon < -66 && a.lon > -110;
  return { id: String(a.id), nombre: nombrePropio(a.nombre), estado: a.estado || 'Sin estado', comuna: a.comuna, region: a.region, superficie_ha: a.sup_total,
    inicio: a.fecha_inicio, lat: ok ? a.lat : null, lon: ok ? a.lon : null, cambio: a.ultima_modificacion ? new Date(a.ultima_modificacion).toISOString() : null };
}
export const nombrePropio = s => (s || 'Sin nombre').replace(/\/\/.*$/, '').trim().toLocaleLowerCase('es').replace(/(^|[\s\-(.])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('es'))
  .replace(/ (De|Del|La|Las|Los|El|Y|En)(?= )/g, m => m.toLowerCase()).replace(/\b(Ii|Iii|Iv|Km)\b/g, m => m === 'Km' ? 'km' : m.toUpperCase()).replace(/\b\p{L}{2}-\d+/gu, m => m.toUpperCase());
export const activo = f => !/extinguido/i.test(f.estado);
// Activo y sin controlar. Un estado nuevo o desconocido (por ejemplo "En trayecto") cuenta como peligroso.
export const enCombate = f => activo(f) && !/controlado|observaci/i.test(f.estado);

// Solo une alerta y foco si hay un único candidato. Ante la duda, no inventa.
export function cruzar(al, focos) {
  if (!al.incendio) return { cruce: 'sin nombre de incendio', foco: null };
  const dia = Date.parse(al.fecha);
  const c = focos.filter(f => base(f.nombre) === base(al.incendio) && al.claves.comunas.includes(clave(f.comuna)) && Math.abs(dia - Date.parse(f.inicio)) < 15 * 864e5);
  const exacto = c.filter(f => limpiar(f.nombre) === limpiar(al.incendio)), r = exacto.length === 1 ? exacto : c;
  return r.length === 1 ? { cruce: 'ok', foco: r[0].id } : { cruce: r.length ? 'ambiguo' : 'sin coincidencia', foco: null };
}

export function leerTelegram(html) {
  return html.split('data-post="').slice(1).map(b => ({ id: b.slice(0, b.indexOf('"')), fecha: [...b.matchAll(/<time[^>]*datetime="([^"]+)"/g)].at(-1)?.[1] ?? null,
    texto: texto(b.match(/js-message_text[^>]*>([\s\S]*?)<\/div>/)?.[1]) })).filter(m => m.texto);
}
export const esEvacuacion = m => /incendio forestal/i.test(m.texto) && /evacu/i.test(m.texto) && /solicita|reitera|solicitamos|evac[uú]e/i.test(m.texto) && !/YoMePreparo/i.test(m.texto);
export const claveEvacuacion = m => { const c = m.texto.match(/comunas? de (?:#\s*)?([^,.(]+)/i)?.[1]; return c ? clave(c.replace(/([a-zñáéíóú])([A-ZÑ])/g, '$1 $2')) : null; };

const R = Math.PI / 180;
export function distanciaKm(a, b, c, d) { const h = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); }
export function rumbo(a, b, c, d) { const y = Math.sin((d - b) * R) * Math.cos(c * R), x = Math.cos(a * R) * Math.sin(c * R) - Math.sin(a * R) * Math.cos(c * R) * Math.cos((d - b) * R); return (Math.atan2(y, x) / R + 360) % 360; }
export const cardinal = g => ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'][Math.round(g / 45) % 8];
export function circulo(lat, lon, km, n = 72) { const p = []; for (let i = 0; i <= n; i++) { const t = i / n * 2 * Math.PI, d = km / 6371, a = Math.asin(Math.sin(lat * R) * Math.cos(d) + Math.cos(lat * R) * Math.sin(d) * Math.cos(t)); p.push([lon + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(lat * R), Math.cos(d) - Math.sin(lat * R) * Math.sin(a)) / R, a / R]); } return p; }

// Comunas (TopoJSON de la BCN)
export function abrirComunas(t) {
  const { scale: s, translate: o } = t.transform;
  const arcos = t.arcs.map(a => { let x = 0, y = 0; return a.map(p => [(x += p[0]) * s[0] + o[0], (y += p[1]) * s[1] + o[1]]); });
  const anillo = ids => { const r = []; for (const i of ids) { const a = i < 0 ? [...arcos[~i]].reverse() : arcos[i]; r.push(...(r.length ? a.slice(1) : a)); } return r; };
  return t.objects.c.geometries.map(g => {
    const pol = (g.type === 'Polygon' ? [g.arcs] : g.arcs || []).map(p => p.map(anillo)); let w = 180, S = 90, e = -180, n = -90;
    for (const p of pol) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); S = Math.min(S, y); n = Math.max(n, y); }
    return { nombre: g.properties.n, provincia: g.properties.p, region: g.properties.r, pol, caja: [w, S, e, n] };
  });
}
const dentro = (x, y, r) => { let d = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) d = !d; return d; };
export const comunaEn = (cs, lat, lon) => cs.find(c => lon >= c.caja[0] && lon <= c.caja[2] && lat >= c.caja[1] && lat <= c.caja[3] && c.pol.some(p => dentro(lon, lat, p[0]) && !p.slice(1).some(h => dentro(lon, lat, h)))) || null;
/** CONAF a veces publica la coordenada mal: si el punto queda a más de 5 km de su comuna, se marca. */
export function ubicacionDudosa(f, cs) {
  if (f.lat == null) return false;
  const c = cs.filter(c => clave(c.nombre) === clave(f.comuna)); if (!c.length) return false;
  if (comunaEn(c, f.lat, f.lon)) return false;
  let m = 1e9; const kx = 111.32 * Math.cos(f.lat * R);
  for (const g of c) for (const p of g.pol) for (let i = 1, r = p[0]; i < r.length; i++) { const ax = (r[i - 1][0] - f.lon) * kx, ay = (r[i - 1][1] - f.lat) * 111.2, bx = (r[i][0] - f.lon) * kx, by = (r[i][1] - f.lat) * 111.2, dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(ax + u * dx, ay + u * dy)); }
  return m > 5;
}
