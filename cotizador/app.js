/**
 * Cotizador Punta Pacífico · Clúster 1 (v2)
 * - Acceso obligatorio: el inventario solo llega desde /api/cotizador-acceso con sesión válida (12 h, por pestaña).
 * - 3 pasos: lote → esquema → cotización; PDF de 2 hojas armado en el navegador.
 * Fórmulas en calc.js (probadas en tests/cotizador.test.js).
 */
(function () {
  'use strict';

  const C = window.PPCalc;
  const DATA = '/cotizador/data/';
  const API = '/api/cotizador-acceso';
  const IMG = {
    color: '/assets/cotizador/img/plano-color.png',
    bn: '/assets/cotizador/img/plano-bn.png',
    render: '/assets/cotizador/img/plano-render.jpg',
    portada: '/assets/cotizador/img/portada-mar.jpg',
    logoB: '/assets/cotizador/img/logo-blanco.png',
    logoA: '/assets/cotizador/img/logo-azul.png'
  };
  const LIBS = ['/assets/cotizador/vendor/html2canvas-1.4.1.min.js', '/assets/cotizador/vendor/jspdf-2.5.1.umd.min.js'];
  const W = 1224, H = 792; // marco de coordenadas de los pines
  const TOKEN_KEY = 'pp-cotizador-sesion';
  const COL = { '2R': ['#3f9a78', '#2a6e55', '#ffffff'], '3R': ['#2e6d8e', '#1d4c66', '#ffffff'], vend: ['#d64541', '#a8302d', '#ffffff'], res: ['#f2c14e', '#c9962a', '#3d2c05'], sel: ['#d8693f', '#a94a26', '#ffffff'] };

  const AJ0 = () => ({ desc: null, precio: null, recamaras: null, ap: null, m1: null, m2: null, engOn: false, eng: null, pct1: null, mens: null, modo: null, pctMens: null });
  const S = {
    cfg: null, lotes: [], lista: '', pinesPlano: null, pinesRender: null, sesion: null,
    paso: 1, lote: null, esquema: null, descOn: false, aj: AJ0(), inicio: C.hoyISO(), vigencia: null, entrega: '', escrituracion: '',
    filtro: 'todos', modo: 'color',
    cliente: '', telefono: '', correo: '', asesor: '', obs: '', pdf: null,
    moneda: 'MXN', tc: 20.0927, idioma: 'es'
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v, total) => (v / total * 100).toFixed(3) + '%';
  const lblAp = c => c.resto > 0 ? 'Primer pago enganche' : 'Pago inicial enganche';
  const estado = l => l.vendida ? 'Vendida' : l.reservada ? 'Reservada' : 'Disponible';
  const ocupada = l => !!(l && (l.vendida || l.reservada));
  const chipEstado = l => l.vendida ? '<span class="chip off">Vendida</span>' : l.reservada ? '<span class="chip res">Reservada</span>' : '<span class="chip ok">Disponible</span>';
  const entregaTxt = L => S.entrega ? C.mesAnio(S.entrega) : C.anio(L && L.entrega);
  const entregaClave = L => S.entrega || (L && L.entrega);
  const pctF = (v, c) => (Math.round(v / c.F * 10000) / 100) + '%';
  const tipoTxt = t => t === '2R' ? '2 recámaras' : '3 recámaras';
  const tipoCotizacion = () => esq() && esq().tipo === 'flexible' && S.aj.recamaras ? S.aj.recamaras : (S.lote && S.lote.tipo);
  // ---------- Moneda e idioma de la cotización ----------
  // Los cálculos y la captura siguen en MXN; moneda/idioma solo cambian la presentación.
  const en = () => S.idioma === 'en';
  const usd = () => S.moneda === 'USD';
  const tc = () => (S.tc > 0 ? S.tc : 20.0927);
  const conv = v => usd() ? v / tc() : v;
  const M = v => (v == null || isNaN(v)) ? '—' : usd() ? 'US$' + Math.round(conv(v)).toLocaleString('en-US') : C.mx(v);
  const Mf = v => {
    if (v == null || isNaN(v)) return '—';
    if (!usd()) return C.mxf(v);
    const r = Math.round(conv(v) * 100) / 100;
    return 'US$' + r.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const Mc = v => {
    if (!usd()) return C.mxc(v);
    const u = conv(v);
    if (u >= 1e6) return 'US$' + (u / 1e6).toFixed(2) + 'M';
    if (u >= 1e3) return 'US$' + Math.round(u / 1e3) + 'k';
    return 'US$' + Math.round(u);
  };
  const notaUsd = () => !usd() ? '' : en()
    ? 'IMPORTANT: This quotation in USD is for reference only, converted at today\'s exchange rate (MXN ' + tc() + ' per US$1). The contract price is in Mexican pesos (MXN), and each payment will be calculated at the FIX exchange rate published by Banco de México (Banxico) in effect on the day the payment is made; if no rate is published that day, the most recently published FIX will apply.'
    : 'IMPORTANTE: Esta cotización en USD es solo de referencia, convertida al tipo de cambio de hoy (MXN ' + tc() + ' por US$1). El precio del contrato es en pesos mexicanos (MXN) y cada pago se calculará al tipo de cambio FIX publicado por el Banco de México (Banxico) vigente el día en que se realice el pago; si ese día no hay publicación, se tomará el último FIX publicado.';
  const notaUsdHtml = () => usd() ? '<div style="margin-top:8px;padding:7px 9px;background:#f3e8d2;border-left:3px solid #a97e43;border-radius:4px;font-size:9.5px;line-height:1.45;font-weight:700;color:#6d4f1d">' + notaUsd() + '</div>' : '';
  const notaUsdPie = () => usd() ? '<br><span style="font-weight:700;color:#a97e43">' + notaUsd() + '</span>' : '';
  // Superficies: en inglés se muestran en square feet (1 m² = 10.7639 sq ft).
  const supTxt = v => !v ? '—' : en() ? (Math.round(+v * 10.7639 * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' sq ft' : (+v).toFixed(2) + ' m²';
  const MESES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MESES_EN_C = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fechaL = d => !d ? (en() ? 'On delivery' : 'A la entrega') : en() ? MESES_EN_C[d.getMonth()] + ' ' + d.getDate() + ', ' + String(d.getFullYear()).slice(2) : C.fecha(d);
  const fechaCortaL = d => en() ? String(d.getDate()).padStart(2, '0') + '-' + MESES_EN_C[d.getMonth()] + '-' + d.getFullYear() : C.fechaCorta(d);
  const mesAnioL = ym => {
    if (!ym) return '';
    if (!en()) return C.mesAnio(ym);
    const [y, m] = String(ym).split('-').map(Number);
    return MESES_EN[m - 1] + ' ' + y;
  };
  const entregaTxtL = L => S.entrega ? mesAnioL(S.entrega) : C.anio(L && L.entrega);
  const tipoTxtL = t => en() ? (t === '2R' ? '2 bedrooms' : '3 bedrooms') : tipoTxt(t);
  const lblApL = c => en() ? (c.resto > 0 ? 'First down payment' : 'Initial down payment') : lblAp(c);
  const esqNombreL = e => {
    if (!en()) return e.nombre;
    return ({ e50: 'MXN $50,000 down payment plan', e100: 'MXN $100,000 down payment plan', e10: '10% down payment plan', e40: '40% cash down payment plan', e10e90: '10% down payment - 90% at closing plan', flex: 'Custom payment plan' })[e.id] || e.nombre;
  };
  /** Conceptos del calendario (calc.js los genera en español) al idioma de la cotización. */
  const conceptoL = k => {
    if (!en()) return k;
    return String(k)
      .replace('Primer pago enganche', 'First down payment')
      .replace('Pago inicial enganche', 'Initial down payment')
      .replace(/^Enganche /, 'Down payment ')
      .replace(/^Primer /, 'First ')
      .replace(/^Segundo /, 'Second ')
      .replace(/^Pago inicial /, 'Initial payment ')
      .replace(/^Mensualidad /, 'Monthly payment ')
      .replace(/^Contra entrega /, 'Balance on delivery ')
      .replace(/^Diferido /, 'Deferred ')
      .replace(/^Escrituración /, 'At closing ');
  };
  const T = (es, enTxt) => en() ? enTxt : es;
  const OBS_EN = 'Includes kitchen with granite countertop, stove with oven and range hood; closets in bedrooms; ceramic tile flooring; mini-split A/C in bedrooms and living-dining area; bathrooms with tempered glass shower enclosures and smart home equipment. Each home also features a roof garden with a half bathroom, counter with sink, grill and pergola, providing an additional space for gathering, relaxing and enjoying the views.';
  const REQ_EN = {
    'Identificación oficial vigente': 'Valid official ID',
    'Acta de nacimiento': 'Birth certificate',
    'CURP': 'CURP (unique population registry code)',
    'Constancia de situación fiscal': 'Tax status certificate (Constancia de situación fiscal)',
    'Comprobante de domicilio': 'Proof of address',
    'Carátula de cuenta bancaria': 'Bank account cover page',
    'Se firman después': 'Signed later'
  };
  const reqL = t => en() ? (REQ_EN[t] || t.replace('Aviso de privacidad', 'Privacy notice').replace('Formato PLD', 'AML (PLD) form')) : t;
  const legalL = k => {
    if (!en()) return texto(k);
    return ({
      legalVendida: 'Sold or reserved unit: this quote is subject to review and confirmation by General Management',
      legalPersonalizado: 'Custom payment plan subject to commercial authorization.',
      legalHoja1: 'This quote is for information purposes only and is subject to availability, validity, price changes and commercial authorization.',
      legalHoja2: 'Estimated dates from the reservation date. Illustrative value projection; it does not constitute a guarantee of return. Quote valid for ' + dias() + ' calendar days.'
    })[k] || texto(k);
  };
  const legalesL = () => [S.lote && ocupada(S.lote) ? legalL('legalVendida') : '', esq() && esq().tipo === 'flexible' ? legalL('legalPersonalizado') : ''].filter(Boolean).map(t => t.replace(/\.\s*$/, ''));


  // ---------- Datos derivados ----------
  const esq = () => S.cfg ? (S.cfg.esquemas.lista.find(e => e.id === S.esquema) || S.cfg.esquemas.lista[0]) : null;
  const precioDe = l => l ? l.precio : null;
  const puedeElegir = l => !!l && l.precio != null;
  const ajustes = () => Object.assign({ descOn: S.descOn, inicio: S.inicio, maxMeses: S.cfg.limites.mensualidadesMaxFlex }, S.aj);
  const calc = () => { const L = S.lote, e = esq(); const precio = e && e.tipo === 'flexible' && S.aj.precio != null ? S.aj.precio : L && L.precio; return L && e && precio != null ? C.calcular(precio, e, ajustes()) : null; };
  const dias = () => S.vigencia != null ? S.vigencia : S.cfg.vigenciaDias;
  const venceEl = () => C.masDias(new Date(), dias());
  const texto = k => ((S.cfg && S.cfg.textos[k]) || '').replace(/\{dias\}/g, dias());
  const legales = () => [S.lote && ocupada(S.lote) ? texto('legalVendida') : '', esq() && esq().tipo === 'flexible' ? texto('legalPersonalizado') : ''].filter(Boolean).map(t => t.replace(/\.\s*$/, ''));

  // ---------- Acceso ----------
  async function api(payload) {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), credentials: 'same-origin' });
    let j = {};
    try { j = await r.json(); } catch (e) { /* vacío */ }
    return { ok: r.ok, status: r.status, j };
  }

  function mostrarAcceso(msg) {
    $('acceso').hidden = false;
    $('top').hidden = true;
    $('pagina').hidden = true;
    const err = $('ac-err');
    err.hidden = !msg;
    err.textContent = msg || '';
    verPass(false);
    const b = $('ac-btn');
    b.disabled = false; b.textContent = 'Entrar';
    setTimeout(() => ($('ac-email').value ? $('ac-pass') : $('ac-email')).focus(), 50);
  }

  /** Muestra u oculta lo que se escribe en la contraseña (botón del ojo). */
  function verPass(ver) {
    const i = $('ac-pass'), b = $('ac-ojo');
    if (!i || !b) return;
    i.type = ver ? 'text' : 'password';
    b.setAttribute('aria-pressed', ver ? 'true' : 'false');
    b.setAttribute('aria-label', ver ? 'Ocultar contraseña' : 'Mostrar contraseña');
    b.title = ver ? 'Ocultar contraseña' : 'Mostrar contraseña';
  }

  function abrirCotizador(j, token) {
    S.sesion = { token, exp: j.exp };
    S.lotes = j.lotes || [];
    if (j.lista) S.lista = j.lista;
    if (S.lote) S.lote = S.lotes.find(l => l.num === S.lote.num) || null;
    $('acceso').hidden = true;
    $('top').hidden = false;
    $('pagina').hidden = false;
    $('ac-pass').value = '';
    verPass(false);
    render();
    programarCierre();
  }

  let cierre = null;
  function programarCierre() {
    clearTimeout(cierre);
    const falta = S.sesion.exp - Date.now();
    if (falta > 0) cierre = setTimeout(() => cerrarSesion('Tu sesión expiró. Vuelve a entrar.'), Math.min(falta, 2147483000));
  }

  function cerrarSesion(msg) {
    clearTimeout(cierre);
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* nada */ }
    S.sesion = null; S.lotes = []; S.lote = null; S.paso = 1; S.pdf = null;
    $('vista').innerHTML = ''; $('aside').innerHTML = ''; $('hojas').innerHTML = ''; $('dialogo').innerHTML = '';
    mostrarAcceso(msg);
  }

  async function entrar(email, password) {
    const b = $('ac-btn');
    b.disabled = true; b.textContent = 'Entrando…';
    $('ac-err').hidden = true;
    let msg;
    try {
      const r = await api({ email, password });
      if (r.ok && r.j.token) {
        try { sessionStorage.setItem(TOKEN_KEY, r.j.token); } catch (e) { /* modo privado */ }
        abrirCotizador(r.j, r.j.token);
        return;
      }
      msg = r.status === 401 ? 'Correo o contraseña incorrectos.'
        : r.status === 429 ? 'Demasiados intentos. Espera 15 minutos.'
        : r.status === 503 ? 'El acceso aún no está configurado en el servidor.'
        : 'No se pudo validar el acceso (' + r.status + ').';
    } catch (e) {
      msg = 'Sin conexión con el servidor.';
    }
    mostrarAcceso(msg);
  }

  async function restaurar() {
    let token = null;
    try { token = sessionStorage.getItem(TOKEN_KEY); } catch (e) { /* nada */ }
    if (!token) return mostrarAcceso();
    try {
      const r = await api({ token });
      if (r.ok) return abrirCotizador(r.j, token);
      sessionStorage.removeItem(TOKEN_KEY);
    } catch (e) { /* sin red */ }
    mostrarAcceso();
  }

  // ---------- Encabezado, pasos y resumen ----------
  function renderTop() {
    const p = S.cfg.proyecto;
    $('sub').textContent = p.cluster;
    $('top-der').innerHTML =
      '<span class="chip lista">' + esc(S.lista || p.lista) + '</span>' +
      '<span class="chip gold">Vigencia ' + dias() + ' días</span>' +
      '<button type="button" class="btn btn-sm" data-acc="salir">Salir</button>';
  }

  function renderPasos() {
    $('pasos').innerHTML = ['Lote', 'Esquema', 'Cotización'].map((t, i) => {
      const n = i + 1;
      const hecho = (n === 1 && S.lote) || (n === 2 && S.paso === 3);
      return '<button type="button" data-acc="paso" data-v="' + n + '" aria-pressed="' + (S.paso === n) + '"' + (hecho && S.paso !== n ? ' class="hecho"' : '') + '>' +
        '<span class="n">' + (hecho && S.paso !== n ? '✓' : n) + '</span><span>' + t + '</span></button>';
    }).join('');
  }

  function renderAside() {
    const L = S.lote, e = esq(), c = calc();
    let h = '<div class="res"><div class="res-cab"><div class="res-k">Resumen</div>';
    if (!L) {
      h += '<div class="res-t"><b>Sin lote</b></div></div><div class="res-vacio">Elige una casa en el plano o en la lista para empezar.</div></div>';
    } else {
      h += '<div class="res-t"><b>' + esc(L.lote) + '</b><span>' + (en() ? tipoTxtL(tipoCotizacion()) : tipoTxt(tipoCotizacion())) + ' · ' + supTxt(L.m2) + '</span></div></div>';
      if (c) {
        h += '<div class="res-precio"><div class="k">Precio final · ' + esc(e.nombre) + '</div><div class="v">' + M(c.F) + '</div>' +
          (c.D > 0 ? '<div class="t">' + M(c.P) + '</div>' : '') + '</div>';
        const seg = [[c.pri, '#d9c49a'], [c.seg, '#5fa3c4'], [c.esc, 'rgba(255,255,255,.35)']];
        h += '<div class="barra-pct">' + seg.map(([v, col]) => v > 0 ? '<i style="width:' + (v / c.F * 100).toFixed(2) + '%;background:' + col + '"></i>' : '').join('') + '</div>';
        const f = [];
        const fila = (k, v, fuerte) => f.push('<div' + (fuerte ? ' class="fuerte"' : '') + '><span>' + esc(k) + '</span><span>' + esc(v) + '</span></div>');
        if (c.D > 0) fila('Descuento ' + c.desc + '%', '−' + M(c.D));
        fila(lblAp(c), M(c.ap));
        if (c.m1 > 0) fila(c.m1 + ' mens. enganche ' + c.p1 + '%', M(c.mens1));
        if (c.m2 > 0) fila(c.flex ? c.m2 + ' mensualidades ' + c.p2 + '%' : c.m2 + ' mens. segundo ' + c.p2 + '%', M(c.mens2), c.flex);
        fila(c.flex ? 'Contra entrega ' + c.pe + '%' : 'A escritura ' + c.pe + '%', M(c.esc), !c.flex);
        h += '<div class="res-filas">' + f.join('') + '</div></div>';
      } else {
        h += '<div class="res-vacio">Precio no disponible para esta casa.</div></div>';
      }
    }
    const cta = S.paso === 3 ? 'Nueva cotización' : (S.paso === 2 ? 'Ver cotización' : 'Elegir esquema');
    h += '<div class="acciones">' +
      (S.paso === 3 ? '<button type="button" class="btn btn-gold" data-acc="generar"' + (c ? '' : ' disabled') + '>Generar PDF</button>' : '') +
      '<button type="button" class="btn ' + (S.paso === 3 ? '' : 'btn-primary') + '" data-acc="siguiente">' + cta + '</button></div>' +
      '<p class="pie">' + esc(legales().map(t => t + '.').concat(texto('pieLegal')).join(' ')) + '</p>';
    $('aside').innerHTML = h;
  }

  // ---------- Paso 1: plano y lotes ----------
  function pines() {
    const esRender = S.modo === 'render' && S.pinesRender;
    return { pts: esRender ? S.pinesRender.pts : S.pinesPlano.pts, arK: esRender ? S.pinesRender.ar / (W / H) : 1 };
  }

  function pinEstilo(n) {
    const lo = S.lotes.find(l => l.num === n);
    const sel = !!(S.lote && S.lote.num === n);
    const vend = ocupada(lo);
    const filtro = S.filtro === '2R' || S.filtro === '3R' ? S.filtro : null;
    const marcado = !!(filtro && lo && lo.tipo === filtro && !vend);
    const apagado = !!((filtro && !marcado && !sel) || (S.filtro === 'disp' && vend && !sel));
    const r = sel ? 13.5 : (marcado ? 11.5 : 10);
    const col = sel ? COL.sel : lo && lo.vendida ? COL.vend : lo && lo.reservada ? COL.res : COL[lo ? lo.tipo : '3R'];
    return {
      lo, sel, r, op: apagado ? 0.25 : 1, bw: (sel ? 2 : 1.4) + 'px',
      fill: col[0], stroke: col[1], fg: col[2],
      titulo: lo ? lo.lote + ' · ' + lo.tipo + (vend ? ' · ' + estado(lo) : '') : 'Lote ' + n,
      cursor: puedeElegir(lo) ? 'pointer' : 'not-allowed'
    };
  }

  function htmlPlano() {
    const { pts, arK } = pines();
    const btns = pts.map(([n, x, y]) => {
      const p = pinEstilo(n);
      const d = p.r * 2;
      return '<button type="button" class="pin" data-acc="pin" data-v="' + n + '" title="' + esc(p.titulo) + '" aria-label="' + esc(p.titulo) + '" aria-pressed="' + p.sel + '" style="' +
        'left:' + pct(x, W) + ';top:' + pct(y, H) + ';width:' + pct(d, W) + ';height:' + (d / H * 100 * arK).toFixed(3) + '%;' +
        'font-size:clamp(7px,' + (p.r * 1.15 / W * 100).toFixed(3) + 'vw,15px);opacity:' + p.op + ';cursor:' + p.cursor + ';' +
        'background:' + p.fill + ';color:' + p.fg + ';border-width:' + p.bw + ';border-color:' + p.stroke + '">' + n + '</button>';
    }).join('');
    const ancho = S.modo === 'render' ? 2752 : 2448, alto = S.modo === 'render' ? 1724 : 1584;
    return '<div class="plano"><img src="' + IMG[S.modo] + '" alt="Sembrado ' + esc(S.cfg.proyecto.cluster) + '" width="' + ancho + '" height="' + alto + '">' + btns + '</div>';
  }

  function htmlZoom() {
    const L = S.lote;
    const { pts } = pines();
    const p = L && pts.find(q => q[0] === L.num);
    if (!p) return '';
    const zw = 300, zh = 194;
    const zx = Math.max(0, Math.min(W - zw, p[1] - zw / 2));
    const zy = Math.max(0, Math.min(H - zh, p[2] - zh / 2));
    const marcas = pts.filter(q => q[1] > zx - 20 && q[1] < zx + zw + 20 && q[2] > zy - 20 && q[2] < zy + zh + 20).map(([n, x, y]) => {
      const s = pinEstilo(n);
      const r = s.r * 0.62;
      return '<span class="pin" style="left:' + pct(x - zx, zw) + ';top:' + pct(y - zy, zh) + ';width:' + pct(r * 2, zw) + ';height:' + pct(r * 2, zh) + ';' +
        'font-size:clamp(7px,' + (r * 1.15 / zw * 100).toFixed(3) + 'vw,13px);opacity:' + s.op + ';background:' + s.fill + ';color:' + s.fg + ';border-width:1px;border-color:' + s.stroke + '">' + n + '</span>';
    }).join('');
    return '<div class="card"><div class="card-top"><div><h2 class="h2">Ubicación de ' + esc(L.lote) + '</h2><p class="sub2">Entrega estimada ' + esc(entregaTxt(L)) + '</p></div>' +
      chipEstado(L) + '</div>' +
      '<div class="zoom" style="aspect-ratio:' + (zw / zh).toFixed(4) + '">' +
      '<img src="' + IMG[S.modo] + '" alt="Detalle del sembrado" style="left:' + pct(-zx, zw) + ';top:' + pct(-zy, zh) + ';width:' + pct(W, zw) + ';height:' + pct(H, zh) + '">' +
      marcas + '</div></div>';
  }

  function vistaLote() {
    const disp = S.lotes.filter(l => !ocupada(l)).length;
    const filtro = S.filtro;
    const seg = (acc, op, act) => '<div class="seg" role="group">' + op.map(([k, t]) =>
      '<button type="button" data-acc="' + acc + '" data-v="' + k + '" aria-pressed="' + (act === k) + '">' + t + '</button>').join('') + '</div>';
    const lotes = S.lotes.filter(l => filtro === 'todos' || (filtro === 'disp' ? !ocupada(l) : l.tipo === filtro)).map(l => {
      const sel = !!(S.lote && S.lote.num === l.num);
      const col = l.vendida ? COL.vend : l.reservada ? COL.res : COL[l.tipo];
      return '<button type="button" class="lote' + (ocupada(l) ? ' vendida' : '') + '" data-acc="lote" data-v="' + l.num + '" aria-pressed="' + sel + '"' +
        (puedeElegir(l) ? '' : ' aria-disabled="true" title="Sin precio de casa vendida"') + '>' +
        '<span class="fila"><span class="lt">' + esc(l.lote) + '</span>' + (ocupada(l) ? chipEstado(l) : '<span class="dot" style="background:' + col[0] + '"></span>') + '</span>' +
        '<span class="m">' + tipoTxt(l.tipo) + ' · ' + l.m2.toFixed(2) + ' m²</span>' +
        '<span class="p">' + (l.precio != null ? C.mx(l.precio) : '—') + '</span></button>';
    }).join('');
    const ley = (c, t) => '<span><i class="dot" style="background:' + c[0] + ';box-shadow:0 0 0 1.5px ' + c[1] + '"></i>' + t + '</span>';
    return '<div class="card">' +
        '<div class="card-top"><div><h2 class="h2">Sembrado ' + esc(S.cfg.proyecto.cluster) + '</h2><p class="sub2">' + disp + ' disponibles de ' + S.lotes.length + ' · toca un número para elegir</p></div>' +
        seg('modo', [['color', 'Plano'], ['bn', 'B/N'], ['render', 'Render']], S.modo) + '</div>' +
        htmlPlano() +
        '<div class="leyenda">' + ley(COL['2R'], '2 recámaras') + ley(COL['3R'], '3 recámaras') + ley(COL.sel, 'Seleccionada') + ley(COL.res, 'Reservada') + ley(COL.vend, 'Vendida') + '</div>' +
      '</div>' +
      htmlZoom() +
      '<div class="card"><div class="card-top"><h2 class="h2">Casas</h2>' +
        seg('filtro', [['todos', 'Todas'], ['disp', 'Disponibles'], ['2R', '2 rec'], ['3R', '3 rec']], filtro) + '</div>' +
        '<div class="lotes">' + lotes + '</div></div>';
  }

  // ---------- Paso 2: esquemas y ajustes ----------
  function notaCalc() {
    const c = calc(), e = esq();
    if (!c) return '';
    if (c.flex) {
      let t = '<b>Enganche ' + c.p1 + '%:</b> ' + M(c.pri) + ' (primer pago ' + M(c.ap) + (c.m1 ? ' + ' + c.m1 + ' × ' + M(c.mens1) : '') + '). ';
      t += c.m2 > 0 ? '<b>' + c.m2 + ' mensualidades</b> de ' + M(c.mens2) + ' = ' + M(c.seg) + ' (' + c.p2 + '%). ' : 'Sin mensualidades. ';
      t += '<b>Contra entrega:</b> ' + M(c.esc) + ' (' + c.pe + '%).';
      const cal = C.calendario(c, S.inicio, S.entrega, S.escrituracion);
      const ult = c.m2 > 0 ? cal[cal.length - 2] : null;
      t += '<br><span class="muted">Máximo ' + c.maxN + ' mensualidades' + (ult ? ' · última: ' + C.fecha(ult.d) : '') + '.</span>';
      if (c.excedido) t += ' <b style="color:var(--warn)">Se ajustó al máximo de ' + c.maxN + ' meses.</b>';
      if (c.recortado) t += ' <b style="color:var(--warn)">Se recortaron mensualidades para no rebasar el precio.</b>';
      return t;
    }
    if (c.engOn) {
      return '<b>Enganche personalizado:</b> ' + M(c.pri) + ' (' + c.p1 + '% del precio final). ' +
        (c.seg > 0 ? 'El 2º complemento de ' + M(c.seg) + ' completa el ' + c.pt + '%.' : 'Cubre el ' + (e.pct.primero + e.pct.segundo) + '% o más: el excedente reduce el saldo a escritura.');
    }
    if (e.apartadoTodo) return '<b>Apartado</b> = ' + c.p1 + '% del precio final (' + M(c.ap) + ').';
    return '';
  }

  function stats(s) {
    const ch = (t, cls) => '<span class="chip' + (cls ? ' ' + cls : '') + '">' + esc(t) + '</span>';
    if (s.tipo === 'flexible') return ch('Tú decides montos y plazos', 'gold') + ch('Saldo contra entrega');
    return ch('Apartado ' + s.apartadoTxt) + ch(s.saldo) + (s.descuento ? ch('Hasta ' + s.descuento + '% desc.', 'gold') : '');
  }

  /** Controles de moneda e idioma de la cotización (la captura sigue en MXN). */
  function htmlMonedaIdioma() {
    let h = '<div class="field"><label for="pp-moneda">Moneda de la cotización</label><div class="inp"><select id="pp-moneda" data-campo="moneda">' +
      '<option value="MXN"' + (!usd() ? ' selected' : '') + '>MXN (pesos)</option>' +
      '<option value="USD"' + (usd() ? ' selected' : '') + '>USD (dólares)</option></select></div></div>';
    if (usd()) h += '<div class="field"><label for="pp-tc">Tipo de cambio</label><div class="inp"><input id="pp-tc" data-campo="tc" type="number" inputmode="decimal" min="0.01" step="0.0001" value="' + esc(S.tc) + '"><span class="suf">MXN por US$1</span></div></div>';
    h += '<div class="field"><label for="pp-idioma">Idioma de la cotización</label><div class="inp"><select id="pp-idioma" data-campo="idioma">' +
      '<option value="es"' + (!en() ? ' selected' : '') + '>Español</option>' +
      '<option value="en"' + (en() ? ' selected' : '') + '>English</option></select></div></div>';
    if (usd()) h += '<p class="nota-pie" style="grid-column:1/-1">Captura los montos en MXN; la cotización y el PDF salen en USD al tipo de cambio indicado.</p>';
    return h;
  }

  function vistaEsquema() {
    const e = esq(), c = calc(), x = C.entradas(e, ajustes());
    const L = S.cfg.limites;
    const tarjetas = S.cfg.esquemas.lista.map(s =>
      '<button type="button" class="esq' + (s.tipo === 'flexible' ? ' flex' : '') + '" data-acc="esquema" data-v="' + esc(s.id) + '" aria-pressed="' + (s.id === e.id) + '">' +
        '<span class="cab"><span class="radio"></span><span><span class="nom">' + esc(s.nombre) + '</span></span></span>' +
        '<span class="int">' + esc(s.integracion) + '</span>' +
        '<span class="stats">' + stats(s) + '</span></button>').join('');
    const campo = (id, etq, attrs, pre, suf, val) => '<div class="field"><label for="pp-' + id + '">' + etq + '</label><div class="inp">' +
      (pre ? '<span class="pre">' + pre + '</span>' : '') + '<input id="pp-' + id + '" data-campo="' + id + '" ' + attrs + ' value="' + esc(val) + '">' +
      (suf ? '<span class="suf">' + suf + '</span>' : '') + '</div></div>';
    const sw = (acc, on, etq, txt) => '<div class="field"><span class="lbl">' + etq + '</span><button type="button" class="switch" data-acc="' + acc + '" aria-pressed="' + on + '" aria-label="' + etq + '"><span class="pista"><span class="bola"></span></span>' + txt + '</button></div>';
    const num = 'type="number" inputmode="decimal"';

    let f = sw('desc', S.descOn, 'Descuento', S.descOn ? 'Aplicado' : 'Sin descuento');
    if (S.descOn) f += campo('desc', 'Descuento aplicado', num + ' min="0" max="' + L.descuentoMax + '" step="0.5"', '', '%', x.desc);
    if (e.tipo === 'flexible') {
      const recamaras = S.aj.recamaras || (S.lote && S.lote.tipo) || '3R';
      f += '<div class="field"><label for="pp-recamaras">Número de recámaras</label><div class="inp"><select id="pp-recamaras" data-campo="recamaras"><option value="2R"' + (recamaras === '2R' ? ' selected' : '') + '>2 recámaras</option><option value="3R"' + (recamaras === '3R' ? ' selected' : '') + '>3 recámaras</option></select></div></div>';
      f += campo('precio', 'Precio de venta personalizado', num + ' min="1" step="1000"', '$', '', S.aj.precio != null ? S.aj.precio : (S.lote ? S.lote.precio : ''));
      f += campo('ap', 'Primer pago enganche', num + ' min="0" step="1000"', '$', '', x.ap);
      f += campo('pct1', 'Enganche total', num + ' min="0" max="100" step="0.5"', '', '% del precio', x.pct1);
      if (!c || c.resto > 0) f += campo('m1', 'Meses para completar enganche', num + ' min="1" max="' + L.plazoMax + '" step="1"', '', 'meses', x.m1);
      f += '<div class="field"><span class="lbl">Mensualidades por</span><div class="seg full" style="height:44px;align-items:center">' +
        [['monto', 'Monto fijo'], ['pct', '% del precio']].map(([k, t]) =>
          '<button type="button" data-acc="modo-mens" data-v="' + k + '" aria-pressed="' + (x.modo === k) + '" style="height:38px">' + t + '</button>').join('') + '</div></div>';
      if (x.modo === 'pct') f += campo('pctMens', '% a cubrir con mensualidades', num + ' min="0" max="100" step="0.5"', '', '% del precio', x.pctMens);
      else f += campo('mens', 'Mensualidad fija', num + ' min="0" step="500"', '$', '', x.mens);
      f += campo('m2', 'Número de mensualidades', num + ' min="0" max="' + (c ? c.maxN : 60) + '" step="1" placeholder="' + (c ? 'Máximo: ' + c.maxN : 'Máximo') + '"', '', 'meses', S.aj.m2 != null ? S.aj.m2 : '');
    } else {
      const editaM1 = !!(c ? c.resto > 0 : (!e.apartadoTodo && e.m1 > 0));
      if (!e.apartadoTodo) f += campo('ap', 'Anticipo de apartado', num + ' min="0" step="1000"', '$', '', x.ap);
      if (e.engLibre) f += sw('eng', !!S.aj.engOn, 'Enganche personalizado', S.aj.engOn ? 'Activo' : 'No');
      if (e.engLibre && S.aj.engOn) f += campo('eng', 'Monto del 1er enganche', num + ' min="0" step="1000"', '$', '', c ? Math.round(c.pri * 100) / 100 : '');
      if (editaM1) f += campo('m1', 'Plazo 1er enganche', num + ' min="1" max="' + L.plazoMax + '" step="1"', '', 'meses', x.m1);
      if (e.pct.segundo > 0) f += campo('m2', 'Plazo 2º enganche', num + ' min="1" max="' + L.plazoMax + '" step="1"', '', 'meses', x.m2);
    }
    f += '<div class="field"><label for="pp-inicio">Fecha de apartado</label><div class="inp"><input id="pp-inicio" data-campo="inicio" type="date" value="' + esc(S.inicio) + '"></div></div>';
    f += htmlMonedaIdioma();

    return '<div class="card"><div class="card-top"><div><h2 class="h2">Esquema de pago</h2><p class="sub2">' + esc(S.cfg.esquemas.reglas[0] || '') + ' Sin intereses.</p></div></div>' +
        '<div class="esquemas">' + tarjetas + '</div></div>' +
      '<div class="card"><div class="card-top"><div><h2 class="h2">Ajustes</h2><p class="sub2">' + esc(e.nombre) + '</p></div></div>' +
        (S.lote ? '' : '<p class="nota-calc">Elige una casa en el paso 1 para ver los importes.</p>') +
        '<div class="ajustes">' + f + '</div>' +
        '<p class="nota-calc" id="nota-calc">' + notaCalc() + '</p>' +
        '<p class="nota-pie">' + esc(e.tipo === 'flexible' ? texto('notaFlexible') : texto('notaPlazos')) + '</p></div>';
  }

  // ---------- Paso 3: cotización ----------
  function tramos(c, e) {
    const t = [];
    const fila = (k, sub, p, pagos, v, cls) => t.push({ k, sub, p, pagos, v, cls });
    fila(T('Precio de venta', 'Sale price'), c.flex && S.aj.precio != null ? T('Precio personalizado', 'Custom price') : T('Lista vigente', 'Current price list'), '', '', Mf(c.P));
    if (c.D > 0) fila(T('Descuento aplicado', 'Discount applied'), c.desc + T('% sobre precio de venta', '% off sale price'), '', '', '−' + Mf(c.D));
    fila(T('Precio final', 'Final price'), T('Base de cálculo del esquema', 'Calculation base for the payment plan'), '', '', Mf(c.F), 'total');
    if (c.ap > 0) fila(lblApL(c), T('Forma parte del enganche', 'Part of the down payment'), pctF(c.ap, c), '1', Mf(c.ap));
    // Columna % del resto: solo lo que falta del enganche, no el % total (ej. 5.02% + 4.98% = 10%).
    if (c.m1 > 0) fila((c.flex ? T('Resto del enganche ', 'Remaining down payment ') : T('Primer ', 'First ')) + c.p1 + '%', c.m1 + T(' mensualidades de ', ' monthly payments of ') + M(c.mens1), pctF(c.resto, c), String(c.m1), M(c.resto));
    else if (c.resto > 0) fila(T('Pago inicial ', 'Initial payment ') + c.p1 + '%', T('Un solo pago', 'Single payment'), pctF(c.resto, c), '1', M(c.resto));
    if (c.flex) {
      if (c.m2 > 0) fila(T('Mensualidades fijas', 'Fixed monthly payments'), c.m2 + T(' mensualidades de ', ' monthly payments of ') + M(c.mens2), c.p2 + '%', String(c.m2), M(c.seg));
      fila(T('Saldo contra entrega', 'Balance on delivery'), T('Se liquida a la escritura', 'Paid at closing (deed signing)'), c.pe + '%', '1', Mf(c.esc), 'final');
    } else {
      if (c.m2 > 0) fila(T('Segundo ', 'Second ') + c.p2 + '%', c.m2 + T(' mensualidades de ', ' monthly payments of ') + M(c.mens2), c.p2 + '%', String(c.m2), M(c.seg));
      else if (c.seg > 0) fila(T('Diferido ', 'Deferred ') + c.p2 + '%', T('Un solo pago', 'Single payment'), c.p2 + '%', '1', M(c.seg));
      fila(T('Saldo a escritura', 'Balance at closing'), c.engOn ? c.pe + T('% a escritura', '% at closing') : (en() ? c.pe + '% at closing' : e.saldo), c.pe + '%', '1', Mf(c.esc), 'final');
    }
    fila('Total', T('Precio final', 'Final price'), '100%', '', Mf(c.F), 'total');
    return t;
  }

  function datosPlusvalia() {
    const L = S.lote;
    const base = (calc() || {}).P || precioDe(L);
    const pv = C.plusvalia(base, entregaClave(L), S.cfg.plusvalia, new Date());
    const maxA = Math.max.apply(null, pv.anios.map(a => a.opt).concat([1]));
    const barras = pv.anios.map(a => ({ anio: String(a.a), et: Mc(a.con), h: (a.opt / maxA * 100).toFixed(1) + '%', hc: (a.con / a.opt * 100).toFixed(1) + '%' }));
    const delta = v => '+' + ((v / base - 1) * 100).toFixed(1) + '%';
    const ent = entregaTxtL(L) || '—';
    return {
      barras,
      proy: [
        { k: T('Hoy · ', 'Today · ') + pv.y0, v: M(base), d: S.aj.precio != null && esq().tipo === 'flexible' ? T('Precio personalizado', 'Custom price') : T('Precio de lista', 'List price'), base: true },
        { k: T('Entrega ', 'Delivery ') + ent + T(' · conservador', ' · conservative'), v: M(pv.entCon), d: delta(pv.entCon) },
        { k: T('Entrega ', 'Delivery ') + ent + T(' · optimista', ' · optimistic'), v: M(pv.entOpt), d: delta(pv.entOpt) },
        { k: T('+5 años · ', '+5 years · ') + (pv.y0 + 5) + T(' · optimista', ' · optimistic'), v: M(pv.cinco), d: delta(pv.cinco) }
      ],
      leyenda: T('Apreciación anual compuesta · conservador ', 'Compound annual appreciation · conservative ') + pv.tCon + T('% · optimista ', '% · optimistic ') + pv.tOpt + '%'
    };
  }

  function vistaCotizacion() {
    const c = calc(), e = esq();
    const campo = (id, etq, tipo, ph) => '<div class="field"><label for="pp-' + id + '">' + etq + '</label><div class="inp"><input id="pp-' + id + '" data-campo="' + id + '" type="' + tipo + '" placeholder="' + ph + '" value="' + esc(S[id]) + '"' +
      (tipo === 'tel' ? ' autocomplete="tel"' : tipo === 'email' ? ' autocomplete="email"' : '') + '></div></div>';
    let h = '<div class="card"><div class="card-top"><div><h2 class="h2">Datos de la cotización</h2><p class="sub2">Aparecen en el PDF.</p></div></div>' +
      '<div class="datos">' +
        campo('cliente', 'Nombre del prospecto', 'text', 'Nombre completo') +
        campo('telefono', 'Teléfono', 'tel', '646 000 0000') +
        campo('correo', 'Correo electrónico', 'email', 'correo@dominio.com') +
        campo('asesor', 'Asesor', 'text', 'Nombre del asesor') +
        '<div class="field"><label for="pp-vigencia">Vigencia de la cotización</label><div class="inp"><input id="pp-vigencia" data-campo="vigencia" type="number" inputmode="numeric" min="1" max="' + S.cfg.limites.vigenciaMax + '" step="1" value="' + dias() + '"><span class="suf">días</span></div></div>' +
        '<div class="field"><label for="pp-entrega">Entrega estimada (opcional)</label><div class="inp"><input id="pp-entrega" data-campo="entrega" type="month" value="' + esc(S.entrega) + '" placeholder="' + esc(C.anio(S.lote && S.lote.entrega)) + '"></div></div>' +
        '<div class="field"><label for="pp-escrituracion">Fecha de escrituración (opcional)</label><div class="inp"><input id="pp-escrituracion" data-campo="escrituracion" type="month" value="' + esc(S.escrituracion) + '"></div></div>' +
        '<div class="field"><span class="lbl">Válida hasta</span><div class="inp" style="background:var(--sand)"><input id="pp-vence" readonly tabindex="-1" value="' + esc(C.fechaLarga(venceEl())) + '"></div></div>' +
        htmlMonedaIdioma() +
      '</div>' +
      '<div class="field" style="margin-top:16px"><label for="pp-obs">Observaciones</label><textarea id="pp-obs" class="ta" rows="4" data-campo="obs">' + esc(S.obs) + '</textarea></div></div>';

    if (!c) return h + '<div class="card"><p class="nota-calc" style="margin:0">Elige una casa en el paso 1 para ver la estructura de pago.</p></div>';

    h += '<div class="card"><div class="card-top"><h2 class="h2">' + T('Estructura de pago', 'Payment structure') + '</h2><span class="chip">' + esc(esqNombreL(e)) + '</span></div>' +
      '<div style="overflow-x:auto"><table class="tabla"><thead><tr><th>' + T('Concepto', 'Item') + '</th><th class="r">%</th><th class="r">' + T('Pagos', 'Payments') + '</th><th class="r">' + T('Importe', 'Amount') + '</th></tr></thead><tbody>' +
      tramos(c, e).map(t => '<tr' + (t.cls ? ' class="' + t.cls + '"' : '') + '><td>' + esc(t.k) + '<span class="s">' + esc(t.sub) + '</span></td><td class="r">' + esc(t.p) + '</td><td class="r">' + esc(t.pagos) + '</td><td class="r">' + esc(t.v) + '</td></tr>').join('') +
      '</tbody></table></div>' + (usd() ? '<p class="nota-pie">' + notaUsd() + '</p>' : '') + '</div>';

    if (S.cfg.mostrarCalendario !== false) {
      const cal = C.calendario(c, S.inicio, S.entrega, S.escrituracion);
      h += '<div class="card"><div class="card-top"><h2 class="h2">' + T('Calendario', 'Payment schedule') + '</h2><span class="chip">' + cal.length + T(' pagos', ' payments') + '</span></div>' +
        '<div class="scroll"><table class="tabla"><thead><tr><th>#</th><th>' + T('Fecha', 'Date') + '</th><th>' + T('Concepto', 'Item') + '</th><th class="r">' + T('Pago', 'Payment') + '</th><th class="r">' + T('Acumulado', 'Cumulative') + '</th></tr></thead><tbody>' +
        cal.map((r, i) => '<tr><td class="muted">' + String(i + 1).padStart(2, '0') + '</td><td>' + fechaL(r.d) + '</td><td>' + esc(conceptoL(r.k)) + '</td><td class="r">' + M(r.v) + '</td><td class="r muted">' + M(r.acum) + '</td></tr>').join('') +
        '</tbody></table></div></div>';
    }

    if (S.cfg.plusvalia.mostrar !== false) {
      const pv = datosPlusvalia();
      h += '<div class="card"><div class="card-top"><div><h2 class="h2">' + T('Valor de la propiedad', 'Property value') + '</h2><p class="sub2">' + esc(pv.leyenda) + '</p></div></div>' +
        '<div class="graf">' + pv.barras.map(b =>
          '<div class="col"><span class="et">' + b.et + '</span><div class="area"><div class="par" style="height:' + b.h + '"><i style="background:#d9c49a;height:' + b.hc + '"></i><i style="background:var(--navy);height:100%"></i></div></div><span class="a">' + b.anio + '</span></div>').join('') +
        '</div><div class="leyenda"><span><i class="dot" style="background:#d9c49a"></i>' + T('Conservador', 'Conservative') + '</span><span><i class="dot" style="background:var(--navy)"></i>' + T('Optimista', 'Optimistic') + '</span></div>' +
        '<div class="kpis">' + pv.proy.map(p => '<div class="kpi' + (p.base ? ' base' : '') + '"><div class="k">' + esc(p.k) + '</div><div class="v">' + p.v + '</div><div class="d">' + esc(p.d) + '</div></div>').join('') + '</div></div>';
    }
    return h;
  }

  // ---------- Hojas del PDF ----------
  function hojas() {
    const L = S.lote, c = calc(), e = esq(), cfg = S.cfg, p = cfg.proyecto;
    if (!L || !c) return '';
    const hoy = new Date();
    const folio = p.prefijoFolio + L.lote.replace('LT', '');
    const fechaH = fechaCortaL(hoy);
    const vence = fechaCortaL(venceEl());
    const sup = cfg.superficies[L.tipo] || {};
    const m2 = supTxt;
    const vacio = v => esc(v && v.trim() ? v.trim() : '—');
    const leg = legalesL();
    const kv = pares => '<div class="hj-kv">' + pares.map(([k, v]) => '<span>' + k + '</span><span>' + v + '</span>').join('') + '</div>';
    const ubic = p.prefijoUbicacion + String(L.num).padStart(3, '0');

    // KPI de mensualidad principal
    const mensK = c.m2 > 0 ? [c.flex ? T('Mensualidad', 'Monthly payment') : T('Mensualidad 2º tramo', 'Monthly payment, 2nd portion'), M(c.mens2), c.m2 + T(' meses · ', ' months · ') + c.p2 + '%'] : c.m1 > 0 ? [T('Mensualidad enganche', 'Down payment monthly'), M(c.mens1), c.m1 + T(' meses', ' months')] : [T('Apartado', 'Reservation'), M(c.ap), T('un pago', 'single payment')];

    // Barra de proporciones
    const partes = [[T('Enganche', 'Down payment'), c.pri, '#b8923f'], [c.flex ? T('Mensualidades', 'Monthly payments') : T('2º enganche', '2nd down payment'), c.seg, '#2e6d8e'], [c.flex ? T('Contra entrega', 'On delivery') : T('Escritura', 'At closing'), c.esc, '#14304d']].filter(x => x[1] > 0.005);
    const barra = '<div class="hj-barra">' + partes.map(([, v, col]) => '<i style="width:' + (v / c.F * 100).toFixed(2) + '%;background:' + col + '"></i>').join('') + '</div>' +
      '<div class="hj-ley">' + partes.map(([t, v, col]) => '<span><i style="background:' + col + '"></i>' + t + ' ' + (v / c.F * 100).toFixed(1) + '%</span>').join('') + '</div>';

    // Plan de pagos: misma información que el formato oficial
    const filas = [];
    const r = (k, d, v, cls) => filas.push('<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + k + '</td><td>' + (d || '') + '</td><td>' + v + '</td></tr>');
    const grupo = t => filas.push('<tr class="grupo"><td colspan="3">' + t + '</td></tr>');
    r(T('Precio de venta', 'Sale price'), c.flex && S.aj.precio != null ? T('Precio personalizado', 'Custom price') : T('Lista vigente', 'Current price list'), Mf(c.P));
    if (c.D > 0) { r(T('Descuento aplicado', 'Discount applied'), c.desc + '%', '−' + Mf(c.D)); }
    r(T('Precio final', 'Final price'), T('Base de cálculo', 'Calculation base'), Mf(c.F), 'fuerte');
    grupo(T('Enganche ', 'Down payment ') + c.p1 + T('% · reserva de precio y ubicación', '% · price and location reserved'));
    r(T('Enganche ', 'Down payment ') + c.p1 + '%', '', Mf(c.pri));
    r(lblApL(c) + ' · ' + pctF(c.ap, c), '', Mf(c.ap));
    r(T('Remanente del enganche · ', 'Remaining down payment · ') + pctF(c.resto, c), c.m1 > 0 ? T('Plazo complemento: ', 'Completion term: ') + c.m1 + T(' meses', ' months') : 'N/A', Mf(c.resto));
    if (c.m1 > 0) r(T('Mensualidad', 'Monthly payment'), c.m1 + T(' pagos', ' payments'), Mf(c.mens1), 'mens');
    if (c.seg > 0) {
      grupo(c.flex ? T('Mensualidades fijas · ', 'Fixed monthly payments · ') + c.p2 + T('% del precio final', '% of final price') : T('Segundo complemento ', 'Second portion ') + c.p2 + T('% · total al ', '% · total down payment ') + c.pt + '%');
      r(c.flex ? T('Total mensualidades', 'Total monthly payments') : T('Segundo complemento', 'Second portion'), T('Plazo: ', 'Term: ') + c.m2 + T(' meses', ' months'), Mf(c.seg));
      r(T('Mensualidad', 'Monthly payment'), c.m2 + T(' pagos', ' payments'), Mf(c.mens2), 'mens');
    }
    r(c.flex ? T('Saldo contra entrega', 'Balance on delivery') : T('Saldo a financiar a escritura', 'Balance to finance at closing'), c.pe + '%', Mf(c.esc), 'final');

    const reqs = '<div class="hj-req">' + cfg.requisitos.entrega.map(t => '<div><i></i>' + esc(reqL(t)) + '</div>').join('') +
      '<div class="sub">' + T('Se firman después', 'Signed later') + '</div>' + cfg.requisitos.firma.map(t => '<div class="firma"><i></i>' + esc(reqL(t)) + '</div>').join('') + '</div>';

    const tw = 150, th = 92;
    const pt = S.pinesPlano.pts.find(q => q[0] === L.num);
    let tx = 0, ty = 0;
    if (pt) { tx = Math.max(0, Math.min(W - tw, pt[1] - tw / 2)); ty = Math.max(0, Math.min(H - th, pt[2] - th / 2)); }
    const pinL = pt ? pct(pt[1] - tx, tw) : '50%', pinT = pt ? pct(pt[2] - ty, th) : '50%';

    const h1 = '<div class="hoja" data-hoja="1"><div>' +
      '<div class="hj-hero"><img src="' + IMG.portada + '" alt=""><div class="vel"></div>' +
        '<div class="izq"><img class="logo" src="' + IMG.logoB + '" alt="' + esc(p.nombre) + '"></div>' +
        '<div class="der"><div class="t">' + T('Cotización', 'Quote') + '</div><dl><dt>' + T('Folio', 'Quote no.') + '</dt><dd>' + esc(folio) + '</dd><dt>' + T('Fecha', 'Date') + '</dt><dd>' + fechaH + '</dd><dt>' + T('Válida hasta', 'Valid through') + '</dt><dd>' + vence + '</dd></dl></div></div>' +
      '<div class="hj-pad">' +
        '<div class="hj-kpis">' +
          '<div class="hj-kpi"><div class="k">' + T('Casa', 'Home') + '</div><div class="v">' + esc(ubic) + '</div><div class="s">' + tipoTxtL(tipoCotizacion()) + '</div></div>' +
          '<div class="hj-kpi"><div class="k">' + T('Entrega estimada', 'Estimated delivery') + '</div><div class="v">' + esc(entregaTxtL(L)) + '</div><div class="s">' + esc(en() ? p.cluster.replace('Clúster', 'Cluster') : p.cluster) + '</div></div>' +
          '<div class="hj-kpi dest"><div class="k">' + T('Precio final', 'Final price') + '</div><div class="v">' + Mf(c.F) + '</div><div class="s">' + (c.D > 0 ? T('Incluye ', 'Includes ') + c.desc + T('% de descuento', '% discount') : esc(esqNombreL(e))) + '</div></div>' +
          '<div class="hj-kpi"><div class="k">' + mensK[0] + '</div><div class="v">' + mensK[1] + '</div><div class="s">' + mensK[2] + '</div></div>' +
        '</div>' +
        '<div class="hj-2 hj-sec">' +
          '<div><div class="hj-tit">' + T('Prospecto', 'Prospect') + '</div>' + kv([[T('Nombre', 'Name'), '<b>' + vacio(S.cliente) + '</b>'], [T('Teléfono', 'Phone'), vacio(S.telefono)], [T('Correo', 'Email'), vacio(S.correo)], [T('Asesor', 'Sales advisor'), vacio(S.asesor)]]) + '</div>' +
          '<div><div class="hj-tit">' + T('Propiedad', 'Property') + '</div>' + kv([[T('Lote / ubicación', 'Lot / location'), '<b>' + esc(ubic) + '</b> · ' + tipoTxtL(tipoCotizacion())], [T('Terreno', 'Lot size'), supTxt(L.m2)], [T('Construcción', 'Construction'), m2(sup.construccion)], ['Roof garden', m2(sup.roof)], [T('Superficie disfrutable', 'Usable area'), m2(sup.disfrutable)]]) + '</div>' +
        '</div>' +
        '<div class="hj-2 hj-sec" style="grid-template-columns:1.45fr 1fr">' +
          '<div><div class="hj-tit">' + T('Propuesta económica · ', 'Payment proposal · ') + esc(esqNombreL(e)) + '</div>' + barra + '<table class="hj-plan"><tbody>' + filas.join('') + '</tbody></table>' + notaUsdHtml() + '</div>' +
          '<div class="hj-col"><div class="hj-tit">' + T('Requisitos · persona física', 'Requirements · individual buyer') + '</div>' + reqs + '</div>' +
        '</div>' +
        '<div class="hj-sec"><div class="hj-tit">' + T('Observaciones', 'Notes') + '</div><p class="hj-obs">' + esc(en() && S.obs === (cfg.observaciones || '') ? OBS_EN : S.obs) + '</p></div>' +
      '</div></div><div>' +
      '<div class="hj-pad"><div class="hj-firmas">' +
        '<div class="hj-firma"><div class="n">' + esc(cfg.gerenteComercial) + '</div><div class="r">' + T('Gerente Comercial', 'Commercial Manager') + '</div></div>' +
        '<div class="hj-topo"><div class="marco" style="aspect-ratio:' + (tw / th).toFixed(4) + '">' +
          '<img src="' + IMG.color + '" alt="" style="left:' + pct(-tx, tw) + ';top:' + pct(-ty, th) + ';width:' + pct(W, tw) + '">' +
          '<span class="aro" style="left:' + pinL + ';top:' + pinT + '"></span><span class="nro" style="left:' + pinL + ';top:' + pinT + '">' + L.num + '</span></div>' +
          '<div class="pie-l">' + T('Lote ', 'Lot ') + L.num + ' · ' + tipoTxtL(tipoCotizacion()) + ' · ' + supTxt(L.m2) + '</div></div>' +
        '<div class="hj-firma"><div class="n">' + esc(S.cliente.trim()) + '</div><div class="r">' + T('Prospecto', 'Prospect') + '</div></div>' +
      '</div></div>' +
      '<div class="hj-pie"><div class="lema">' + esc(p.nombre + ' · ' + p.lema) + '</div><div class="leg">' +
        (leg.length ? '<span class="vend">' + esc(leg.join('. ')) + '.</span><br>' : '') + esc(legalL('legalHoja1')) + (en() ? ' Valid for ' + dias() + ' calendar days.' : ' Vigencia ' + dias() + ' días naturales.') + notaUsdPie() + '</div></div>' +
      '</div></div>';

    const cal = C.calendario(c, S.inicio, S.entrega, S.escrituracion).map((x, i) => Object.assign({ i }, x));
    const mitad = Math.ceil(cal.length / 2);
    const col = list => '<div class="g"><span class="th">#</span><span class="th">' + T('Fecha', 'Date') + '</span><span class="th">' + T('Concepto', 'Item') + '</span><span class="th r">' + T('Pago', 'Payment') + '</span>' +
      list.map(x => {
        const b = x.i === 0 || x.i === cal.length - 1 ? ' b' : '';
        return '<span class="i" data-fila>' + String(x.i + 1).padStart(2, '0') + '</span><span data-fila>' + fechaL(x.d) + '</span><span class="' + b + '" data-fila>' + esc(conceptoL(x.k)) + '</span><span class="r' + b + '" data-fila>' + M(x.v) + '</span>';
      }).join('') + '</div>';
    const na = T('No aplica', 'N/A');
    const tot = [
      [T('Pago inicial enganche', 'Initial down payment'), Mf(c.ap)],
      [c.m1 + T(' mens. enganche', ' down payment monthly'), c.m1 ? Mf(c.mens1) : na],
      c.flex ? (c.m2 > 0 ? [c.m2 + T(' mensualidades fijas', ' fixed monthly payments'), Mf(c.mens2)] : [T('Mensualidades fijas', 'Fixed monthly payments'), na])
        : (c.m2 > 0 ? [c.m2 + T(' mens. segundo tramo', ' monthly, 2nd portion'), Mf(c.mens2)] : [T('Segundo complemento', 'Second portion'), na]),
      [c.flex ? T('Contra entrega', 'On delivery') : T('A escrituración', 'At closing'), Mf(c.esc)]
    ];
    const destacado = c.m2 > 0 ? 2 : 3;
    let plus = '';
    if (cfg.plusvalia.mostrar !== false) {
      const pv = datosPlusvalia();
      plus = '<div class="hj-sec"><div class="hj-tit">' + T('Valor de la propiedad', 'Property value') + '</div>' +
        '<div style="margin:-4px 0 8px;font-size:9px;color:var(--muted)">' + esc(pv.leyenda) + '</div>' +
        '<div class="hj-graf" data-crece>' + pv.barras.map(b =>
          '<div class="col"><span class="et">' + b.et + '</span><div class="area"><div class="par" style="height:' + b.h + '"><i style="background:#d9c49a;height:' + b.hc + '"></i><i style="background:#14304d;height:100%"></i></div></div><span class="a">' + b.anio + '</span></div>').join('') + '</div>' +
        '<div class="hj-ley" style="margin-top:6px"><span><i style="background:#d9c49a"></i>' + T('Conservador', 'Conservative') + '</span><span><i style="background:#14304d"></i>' + T('Optimista', 'Optimistic') + '</span></div>' +
        '<div class="hj-tot">' + pv.proy.map(q => '<div><div class="k">' + esc(q.k) + '</div><div class="v">' + q.v + '</div><div class="d"' + (q.base ? ' style="color:var(--muted)"' : '') + '>' + esc(q.d) + '</div></div>').join('') + '</div></div>';
    }
    const h2 = '<div class="hoja" data-hoja="2">' +
      '<div class="hj-cab2"><img class="logo" src="' + IMG.logoA + '" alt="' + esc(p.nombre) + '">' +
        '<div class="der"><div>' + T('Folio', 'Quote no.') + ' <b>' + esc(folio) + '</b> · ' + fechaH + T(' · válida hasta ', ' · valid through ') + vence + '</div><div>' + vacio(S.cliente) + ' · ' + esc(ubic) + ' · ' + esc(esqNombreL(e)) + '</div></div></div>' +
      '<div class="hj-pad"><div class="hj-sec"><div class="hj-tit">' + T('Calendario de pagos', 'Payment schedule') + '</div>' +
        '<div class="hj-cal">' + col(cal.slice(0, mitad)) + col(cal.slice(mitad)) + '</div>' +
        '<div class="hj-tot">' + tot.map((t, i) => '<div' + (i === destacado ? ' class="dest"' : '') + '><div class="k">' + esc(t[0]) + '</div><div class="v">' + t[1] + '</div></div>').join('') + '</div></div>' +
        plus + '</div>' +
      '<div class="hj-pie2">' + (leg.length ? '<div class="vend">' + esc(leg.join('. ')) + '.</div>' : '') + esc(legalL('legalHoja2')) + notaUsdPie() + '</div>' +
      '</div>';
    return h1 + h2;
  }

  /** Ajusta cada hoja (816 px) a la caja imprimible de carta (~1066 px): reparte el sobrante entre renglones y gráfica. */
  function ajustarHojas(conZoom) {
    const Z = 0.924, T = 1066;
    const raiz = document.documentElement;
    raiz.classList.add('midiendo');
    document.querySelectorAll('.hoja').forEach(h => {
      h.style.zoom = ''; h.style.height = '';
      h.querySelectorAll('[data-fila]').forEach(s => { s.style.paddingTop = ''; s.style.paddingBottom = ''; });
      h.querySelectorAll('[data-crece]').forEach(g => { g.style.height = ''; });
    });
    document.querySelectorAll('.hoja').forEach(h => {
      const alto = h.getBoundingClientRect().height || 1;
      if (alto > T) { if (conZoom) h.style.zoom = String(Math.floor(Z * T / alto * 1000) / 1000); return; }
      let extra = T - alto;
      const filas = h.querySelectorAll('[data-fila]');
      const graf = h.querySelector('[data-crece]');
      if (filas.length) {
        const renglones = Math.ceil(filas.length / 8);
        const porFila = Math.min(8, (extra * (graf ? 0.45 : 1)) / renglones);
        filas.forEach(s => { s.style.paddingTop = (3 + porFila / 2) + 'px'; s.style.paddingBottom = (3 + porFila / 2) + 'px'; });
        extra -= porFila * renglones;
      }
      if (graf) graf.style.height = Math.round(Math.min(260, 130 + Math.max(0, extra - 4))) + 'px';
      let sobra = h.getBoundingClientRect().height - T;
      if (sobra > 0 && graf) { graf.style.height = Math.max(110, parseFloat(graf.style.height) - sobra - 2) + 'px'; sobra = h.getBoundingClientRect().height - T; }
      if (sobra > 0 && filas.length) { filas.forEach(s => { s.style.paddingTop = ''; s.style.paddingBottom = ''; }); sobra = h.getBoundingClientRect().height - T; }
      if (sobra > 0) { if (conZoom) h.style.zoom = String(Math.floor(Z * T / (T + sobra) * 1000) / 1000); return; }
      h.style.height = T + 'px';
      if (conZoom) h.style.zoom = String(Z);
    });
    raiz.classList.remove('midiendo');
  }

  const cargarScript = src => new Promise((res, rej) => {
    if (document.querySelector('script[src="' + src + '"]')) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('No cargó ' + src));
    document.head.appendChild(s);
  });
  const esperarImagenes = el => Promise.all(Array.from(el.querySelectorAll('img')).map(im =>
    im.complete ? Promise.resolve() : new Promise(r => { im.onload = im.onerror = r; })));

  let pdfToken = 0, pdfUrl = null, pdfFile = null, pdfImgs = [];
  async function generarPdf() {
    const L = S.lote;
    if (!L || !calc()) { S.paso = 1; render(); return; }
    const yo = ++pdfToken;
    const vigente = () => yo === pdfToken;
    if (pdfUrl) { URL.revokeObjectURL(pdfUrl); pdfUrl = null; }
    pdfFile = null; pdfImgs = [];
    S.pdf = { estado: 'generando' };
    renderDialogo();
    const raiz = document.documentElement;
    try {
      await Promise.all(LIBS.map(cargarScript));
      $('hojas').innerHTML = hojas();
      await esperarImagenes($('hojas'));
      if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);
      if (!vigente()) return;
      ajustarHojas(false);
      raiz.classList.add('capturando');
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait', compress: true });
      const PW = 215.9, PH = 279.4, M = 8;
      const lista = Array.from(document.querySelectorAll('.hoja'));
      for (let i = 0; i < lista.length; i++) {
        if (!vigente()) return;
        const cv = await window.html2canvas(lista[i], { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true, windowWidth: 1280 });
        const r = Math.min((PW - 2 * M) / cv.width, (PH - 2 * M) / cv.height);
        const w = cv.width * r, h = cv.height * r;
        if (i > 0) pdf.addPage('letter', 'portrait');
        const jpg = cv.toDataURL('image/jpeg', 0.92);
        pdfImgs.push(jpg);
        pdf.addImage(jpg, 'JPEG', (PW - w) / 2, M, w, h);
      }
      if (!vigente()) return;
      const cliente = S.cliente.trim();
      const nombre = ('Cotizacion ' + S.cfg.proyecto.prefijoFolio + L.lote.replace('LT', '') + (cliente ? ' ' + cliente : '')).replace(/[\\/:*?"<>|]+/g, '') + '.pdf';
      const blob = pdf.output('blob');
      pdfUrl = URL.createObjectURL(blob);
      try { pdfFile = new File([blob], nombre, { type: 'application/pdf' }); } catch (e) { pdfFile = null; }
      S.pdf = { estado: 'listo', url: pdfUrl, nombre, compartir: !!(pdfFile && navigator.canShare && navigator.canShare({ files: [pdfFile] })) };
    } catch (err) {
      console.warn('No se pudo generar el PDF', err);
      if (vigente()) S.pdf = { estado: 'error' };
    } finally {
      raiz.classList.remove('capturando');
      if (vigente()) renderDialogo();
    }
  }

  // "Imprimir" usa las mismas imágenes del PDF (no depende de que el navegador imprima fondos).
  function imprimir() {
    if (pdfImgs.length) {
      $('hojas').innerHTML = pdfImgs.map((src, i) => '<img class="hoja-img" src="' + src + '" alt="Hoja ' + (i + 1) + '">').join('');
      esperarImagenes($('hojas')).then(() => window.print());
      return;
    }
    $('hojas').innerHTML = hojas();
    esperarImagenes($('hojas')).then(() => { ajustarHojas(true); window.print(); });
  }

  function renderDialogo() {
    const d = $('dialogo');
    if (!S.pdf) { d.innerHTML = ''; return; }
    const p = S.pdf;
    const titulo = p.estado === 'listo' ? 'Cotización lista' : p.estado === 'error' ? 'No se pudo generar' : 'Generando cotización';
    const txt = p.estado === 'listo' ? p.nombre : p.estado === 'error' ? 'Intenta de nuevo. Si sigue fallando, abre el cotizador en Safari o Chrome.' : 'Preparando el PDF, tarda unos segundos…';
    const tactil = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    d.innerHTML = '<div class="fondo" data-acc="cerrar-fondo"><div class="dialogo" role="dialog" aria-modal="true" aria-labelledby="t-pdf">' +
      '<h2 id="t-pdf">' + titulo + '</h2>' + (p.estado === 'generando' ? '<div class="spinner" aria-hidden="true"></div>' : '') + '<p>' + esc(txt) + '</p>' +
      '<div class="botones"><button type="button" class="btn btn-ghost" data-acc="cerrar">Cerrar</button>' +
      (p.estado !== 'generando' && !tactil ? '<button type="button" class="btn" data-acc="imprimir">Imprimir</button>' : '') +
      (p.estado === 'error' ? '<button type="button" class="btn btn-primary" data-acc="generar">Reintentar</button>' : '') +
      (p.compartir ? '<button type="button" class="btn" data-acc="compartir">Compartir</button>' : '') +
      (p.estado === 'listo' ? '<a class="btn btn-primary" href="' + p.url + '" download="' + esc(p.nombre) + '">Descargar PDF</a>' : '') +
      '</div></div></div>';
  }

  // ---------- Render y eventos ----------
  function render() {
    if (!S.sesion) return;
    renderTop();
    renderPasos();
    $('vista').innerHTML = S.paso === 1 ? vistaLote() : S.paso === 2 ? vistaEsquema() : vistaCotizacion();
    renderAside();
    renderDialogo();
  }

  function irPaso(n) {
    S.paso = n;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function nueva() {
    S.lote = null; S.aj = AJ0(); S.descOn = false; S.cliente = ''; S.telefono = ''; S.correo = ''; S.vigencia = null; S.entrega = ''; S.escrituracion = '';
    S.obs = S.cfg.observaciones || ''; S.inicio = C.hoyISO();
    irPaso(1);
  }

  function cerrarDialogo() {
    if (S.pdf) { pdfToken++; pdfImgs = []; }
    S.pdf = null;
    renderDialogo();
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-acc]');
    if (!el || !S.cfg) return;
    const acc = el.dataset.acc, v = el.dataset.v;
    switch (acc) {
      case 'paso': irPaso(+v); break;
      case 'siguiente': if (S.paso === 3) nueva(); else irPaso(S.paso + 1); break;
      case 'modo': S.modo = v; render(); break;
      case 'filtro': S.filtro = v; render(); break;
      case 'pin': { const l = S.lotes.find(x => x.num === +v); if (puedeElegir(l)) { S.lote = l; render(); } break; }
      case 'lote': { const l = S.lotes.find(x => x.num === +v); if (puedeElegir(l)) { S.lote = l; irPaso(2); } break; }
      case 'esquema': S.esquema = v; S.aj = AJ0(); render(); break;
      case 'desc': S.descOn = !S.descOn; S.aj.desc = null; render(); break;
      case 'eng': S.aj.engOn = !S.aj.engOn; S.aj.eng = null; render(); break;
      case 'modo-mens': S.aj.modo = v; render(); break;
      case 'generar': generarPdf(); break;
      case 'imprimir': imprimir(); break;
      case 'compartir': if (pdfFile && navigator.share) navigator.share({ files: [pdfFile], title: pdfFile.name }).catch(() => {}); break;
      case 'salir': cerrarSesion(); break;
      case 'cerrar': cerrarDialogo(); break;
      case 'cerrar-fondo': if (ev.target === el) cerrarDialogo(); break;
    }
  });

  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && S.pdf) cerrarDialogo(); });

  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('#ac-ojo');
    if (!b) return;
    verPass($('ac-pass').type === 'password');
    $('ac-pass').focus();
  });

  document.addEventListener('submit', ev => {
    if (ev.target.id !== 'form-acceso') return;
    ev.preventDefault();
    entrar($('ac-email').value.trim(), $('ac-pass').value);
  });

  // Al escribir se recalcula sin volver a pintar el formulario (no se pierde el foco).
  const num = t => { const n = parseFloat(t); return isNaN(n) ? null : n; };
  document.addEventListener('input', ev => {
    const id = ev.target.dataset && ev.target.dataset.campo;
    if (!id || !S.cfg) return;
    const t = ev.target.value, n = num(t), lim = S.cfg.limites;
    switch (id) {
      case 'desc': S.aj.desc = n == null ? 0 : Math.max(0, Math.min(lim.descuentoMax, n)); break;
      case 'precio': S.aj.precio = n == null ? null : Math.max(1, n); break;
      case 'recamaras': S.aj.recamaras = t === '2R' ? '2R' : '3R'; renderAside(); return;
      case 'ap': S.aj.ap = Math.max(0, n || 0); break;
      case 'eng': S.aj.eng = n == null ? 0 : Math.max(0, n); break;
      case 'm1': S.aj.m1 = Math.max(1, Math.min(lim.plazoMax, Math.round(n) || 1)); break;
      case 'm2':
        if (esq().tipo === 'flexible') S.aj.m2 = n == null ? null : Math.max(0, Math.min(lim.mensualidadesMax || 120, Math.round(n)));
        else S.aj.m2 = Math.max(1, Math.min(lim.plazoMax, Math.round(n) || 1));
        break;
      case 'pct1': S.aj.pct1 = n == null ? 0 : Math.max(0, Math.min(100, n)); break;
      case 'mens': S.aj.mens = Math.max(0, n || 0); break;
      case 'pctMens': S.aj.pctMens = n == null ? 0 : Math.max(0, Math.min(100, n)); break;
      case 'inicio': if (/^\d{4}-\d{2}-\d{2}$/.test(t)) S.inicio = t; break;
      case 'moneda': S.moneda = t === 'USD' ? 'USD' : 'MXN'; render(); return;
      case 'idioma': S.idioma = t === 'en' ? 'en' : 'es'; render(); return;
      case 'tc': if (n != null && n > 0) S.tc = n; break;
      case 'entrega': S.entrega = /^\d{4}-\d{2}$/.test(t) ? t : ''; if (S.paso === 3) $('vista').innerHTML = vistaCotizacion(); renderAside(); return;
      case 'escrituracion': S.escrituracion = /^\d{4}-\d{2}$/.test(t) ? t : ''; if (S.paso === 3) $('vista').innerHTML = vistaCotizacion(); renderAside(); return;
      case 'vigencia':
        if (n != null && n >= 1) {
          S.vigencia = Math.min(lim.vigenciaMax || 90, Math.round(n));
          const v = $('pp-vence'); if (v) v.value = C.fechaLarga(venceEl());
          renderTop();
        }
        renderAside();
        return;
      default: S[id] = t; return; // datos del prospecto
    }
    renderAside();
    const nota = $('nota-calc');
    if (nota) nota.innerHTML = notaCalc();
  });
  document.addEventListener('change', ev => {
    const id = ev.target.dataset && ev.target.dataset.campo;
    if (id && ['desc', 'precio', 'recamaras', 'ap', 'eng', 'm1', 'm2', 'inicio', 'pct1', 'mens', 'pctMens', 'vigencia', 'tc'].includes(id)) render();
  });

  window.addEventListener('beforeprint', () => {
    if (S.paso === 3 && S.lote && !$('hojas').querySelector('.hoja-img')) { $('hojas').innerHTML = hojas(); ajustarHojas(true); }
  });

  // ---------- Arranque ----------
  const leer = f => fetch(DATA + f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
  Promise.all([leer('config.json'), leer('pines-plano.json'), leer('pines-render.json')])
    .then(([cfg, pp, pr]) => {
      S.cfg = cfg; S.pinesPlano = pp; S.pinesRender = pr;
      S.esquema = cfg.esquemas.lista[0].id;
      S.obs = cfg.observaciones || '';
      restaurar();
    })
    .catch(err => { console.error(err); mostrarAcceso('No se pudo cargar el cotizador. Recarga la página.'); });
})();
