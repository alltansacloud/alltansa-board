/* ===================================================================
   ALLTANSA Board — BITÁCORA POR PEDIDO (chat) · PROTOTIPO dic 2026
   ===================================================================
   ARCHIVO AISLADO. Todo el chat vive aquí (pantalla) y en chat.gs (servidor).
   index.html solo tiene enganches protegidos (chatBtn / chatHeaderBtns) que
   regresan '' si este archivo no está cargado o está apagado.

   APAGAR RÁPIDO: cambia CHAT_ACTIVO a false y sube este archivo.
   QUITAR DEL TODO: ver instrucciones en INSTALAR_CHAT.md.

   Usa del Board (solo lectura): CU (sesión), orders, apiPost, PROD_STAGES,
   showAlert, renderActiveView. No modifica pedidos ni ningún dato del Board.
   =================================================================== */
(function () {
  'use strict';
  var CHAT_ACTIVO = true;
  var CHAT_VERSION = '2026-12-16-1900';
  var POLL_MS = 120000;           // resumen (campana + contadores) cada 2 min
  var MAX_TEXTO = 2000;

  if (!CHAT_ACTIVO) { window.ChatPedidos = { activo: false }; return; }

  // ── Estado ────────────────────────────────────────────
  var S = {
    porFolio: {}, menciones: [], usuarios: [], areas: [],
    alertasMias: [], alertasTodas: [], esDireccion: false, diasRojo: 5, puedeTodos: false,
    hilo: null, folio: null, filtro: 'todo', enviando: false,
    ac: { abierto: false, items: [], idx: 0, inicio: -1 },
    act: { dias: 7, tipo: 'todo', area: '', q: '', datos: null },
    iniciado: false, pollTimer: null
  };

  // ── Utilidades ────────────────────────────────────────
  function cu() { try { return (typeof CU !== 'undefined' && CU && CU.token) ? CU : null; } catch (e) { return null; } }
  function pedidos() { try { return (typeof orders !== 'undefined' && orders) ? orders : []; } catch (e) { return []; } }
  function pedidoDe(folio) { var L = pedidos(); for (var i = 0; i < L.length; i++) { if ((L[i].folio || L[i].id) === folio) return L[i]; } return null; }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function api(params) {
    if (typeof apiPost !== 'function') return Promise.resolve({ error: 'Board no cargado' });
    return apiPost(params).catch(function (e) { return { error: 'Sin conexión: ' + (e && e.message || e) }; });
  }
  function alerta(msg, ic) { try { if (typeof showAlert === 'function') return showAlert(msg, ic || '⚠️'); } catch (e) {} window.alert(msg); }
  function iniciales(n) { return String(n || '?').split(' ').filter(Boolean).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase(); }
  var COL_AREA = { 'Dirección': '#1B2A4A', 'Contabilidad': '#00796B', 'Producción': '#34A853', 'Compras': '#F4511E', 'Calidad': '#9C27B0', 'Ingeniería de ventas': '#E37400', 'Ventas / Embarques': '#1a73e8', 'Mantenimiento': '#795548', 'Almacén': '#E65100' };
  function colArea(a) { return COL_AREA[a] || '#6B7A99'; }
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fecha(ts, conHora) {
    if (!ts) return '';
    var d = new Date(Number(ts));
    var s = d.getDate() + ' ' + MESES[d.getMonth()];
    if (d.getFullYear() !== new Date().getFullYear()) s += ' ' + d.getFullYear();
    if (conHora !== false) s += ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return s;
  }
  function diasAbierta(ts) {
    var d = Math.floor((Date.now() - ts) / 864e5);
    var txt = d === 0 ? 'abierta hoy' : d + ' día' + (d === 1 ? '' : 's');
    return (Date.now() - ts) > S.diasRojo * 864e5 ? '<b style="color:#fff;background:#C0391B;border-radius:6px;padding:0 5px">⚠ ' + txt + '</b>' : txt;
  }
  function hace(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'ahora'; if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60); if (h < 24) return 'hace ' + h + ' h';
    return fecha(ts, false);
  }
  var TIPOS = { nota: { ic: '📝', lbl: 'Nota', col: '#1B2A4A', bg: '#EEF1F7' }, avance: { ic: '🔧', lbl: 'Avance', col: '#137333', bg: '#E6F4EA' }, alerta: { ic: '🔴', lbl: 'Alerta', col: '#C0391B', bg: '#FCE8E6' } };

  // Etapa actual del pedido (para guardar en qué etapa se escribió cada mensaje)
  function etapaDe(o) {
    if (!o) return '';
    var ps = o.prod_stages, st = o.stages;
    try { if (typeof ps === 'string') ps = JSON.parse(ps || '{}'); } catch (e) { ps = {}; }
    try { if (typeof st === 'string') st = JSON.parse(st || '{}'); } catch (e) { st = {}; }
    ps = ps || {}; st = st || {};
    if (o.cancelado) return 'Cancelado';
    if (st.cerrado && st.cerrado.done) return 'Cerrado';
    if (ps.embarque && ps.embarque.done) return 'Embarcado';
    if (ps.lib_calidad && ps.lib_calidad.done) return 'Liberado por Calidad';
    var etapas = (typeof PROD_STAGES !== 'undefined' && PROD_STAGES) ? PROD_STAGES : [];
    var alguna = etapas.some(function (s) { return ps[s.key] && ps[s.key].done; });
    if (!alguna && !(st.orden_prod && st.orden_prod.done)) return 'Antes de producción';
    for (var i = 0; i < etapas.length; i++) { if (!(ps[etapas[i].key] && ps[etapas[i].key].done)) return etapas[i].label; }
    return etapas.length ? 'Producción terminada' : '';
  }

  // Solo los mencionados (persona o área) y Dirección pueden resolver/reabrir una alerta.
  // El servidor lo vuelve a validar; aquí solo es para no mostrar el botón a quien no puede.
  function puedeResolver(c) {
    var yo = cu(); if (!yo) return false;
    if (yo.area === 'Dirección') return true;
    var mu = (c.menciones_usuarios || []).map(function (x) { return String(x).toLowerCase(); });
    return mu.indexOf(String(yo.email || '').toLowerCase()) >= 0 || (c.menciones_areas || []).indexOf(yo.area) >= 0;
  }
  function totalCampana() { return S.alertasMias.length + S.menciones.length; }

  // Texto → HTML con @menciones resaltadas y #folios como enlace
  function textoHtml(t) {
    var h = esc(t);
    var etiquetas = S.usuarios.map(function (u) { return u.nombre; }).concat(S.areas).filter(Boolean).sort(function (a, b) { return b.length - a.length; });
    etiquetas.forEach(function (lbl) {
      var e = esc('@' + lbl);
      var i = h.toLowerCase().indexOf(e.toLowerCase());
      while (i >= 0) {
        var orig = h.substr(i, e.length);
        var span = '<span class="chatp-men">' + orig + '</span>';
        h = h.slice(0, i) + span + h.slice(i + e.length);
        i = h.toLowerCase().indexOf(e.toLowerCase(), i + span.length);
      }
    });
    h = h.replace(/(^|\s)(@todos)(?=$|[\s.,;:!?<])/gi, '$1<span class="chatp-men" style="background:#1B2A4A;color:#fff">$2</span>');
    h = h.replace(/#((?:A|AC|FLE|STK)-\d{4}-\d{2,3})/gi, function (m, f) { f = f.toUpperCase(); return '<a href="#" class="chatp-ref" data-folio="' + f + '">#' + f + '</a>'; });
    return h.replace(/\n/g, '<br>');
  }

  // Detecta menciones en el texto (nombres y áreas registrados)
  function detectarMenciones(t) {
    var low = ' ' + String(t).toLowerCase();
    var cands = S.usuarios.map(function (u) { return { k: 'u', lbl: u.nombre, v: u.email }; })
      .concat(S.areas.map(function (a) { return { k: 'a', lbl: a, v: a }; }))
      .filter(function (c) { return c.lbl; })
      .sort(function (a, b) { return b.lbl.length - a.lbl.length; });
    var U = [], A = [], todos = false;
    // @todos: palabra completa (no confundir con un nombre que empiece con "Todos…")
    low = low.replace(/(^|\s)@todos(?=$|[\s.,;:!?])/g, function (m0, pre) { todos = true; return pre + '      '; });
    cands.forEach(function (c) {
      var tok = '@' + c.lbl.toLowerCase();
      var i = low.indexOf(tok);
      if (i >= 0) {
        low = low.slice(0, i) + new Array(tok.length + 1).join(' ') + low.slice(i + tok.length);
        if (c.k === 'u') { if (U.indexOf(c.v) < 0) U.push(c.v); } else if (A.indexOf(c.v) < 0) A.push(c.v);
      }
    });
    return { usuarios: U, areas: A, todos: todos };
  }

  // ── Estilos (se inyectan una sola vez) ────────────────
  function css() {
    if (document.getElementById('chatpCss')) return;
    var st = document.createElement('style');
    st.id = 'chatpCss';
    st.textContent = [
      '.chatp-btn{display:inline-flex;align-items:center;gap:3px;margin:0 0 0 4px;padding:1px 7px;border-radius:10px;border:1px solid var(--border,#DDE1EA);background:#fff;color:#6B7A99;font-size:11px;font-weight:600;cursor:pointer;line-height:16px;position:relative;white-space:nowrap;vertical-align:middle}',
      '.chatp-btn:hover{border-color:#1a73e8;color:#1a73e8}',
      '.chatp-btn.vacio{border-color:transparent;background:transparent;padding:1px 3px;opacity:.35;filter:grayscale(1)}',
      '.chatp-btn.vacio:hover{opacity:1;filter:none;border-color:#DDE1EA;background:#fff}',
      '.chatp-hbtn,.chatp-abtn{padding:5px 9px!important;font-size:13px!important}',
      '.chatp-btn.nuevo{background:#1a73e8;border-color:#1a73e8;color:#fff}',
      '.chatp-btn.alerta{box-shadow:0 0 0 2px #FCE8E6}',
      '.chatp-btn .chatp-al{background:#C0391B;color:#fff;border-radius:8px;padding:0 5px;font-size:10px;margin-left:2px}',
      '.chatp-hbtn{position:relative}',
      '.chatp-hn{background:#C0391B;color:#fff;border-radius:9px;padding:0 6px;font-size:10px;font-weight:700;margin-left:4px}',
      '.chatp-hn:empty{display:none}',
      '#chatpBack{position:fixed;inset:0;background:rgba(27,42,74,.25);z-index:9000}',
      '#chatpDrawer{position:fixed;top:0;right:0;height:100vh;width:min(470px,100vw);background:#F8F9FC;z-index:9001;box-shadow:-6px 0 24px rgba(0,0,0,.18);display:flex;flex-direction:column;font-size:13px;color:#1B2A4A}',
      '#chatpDrawer *{box-sizing:border-box}',
      '.chatp-head{background:#1B2A4A;color:#fff;padding:14px 16px 10px}',
      '.chatp-head .t{font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px}',
      '.chatp-head .s{font-size:12px;opacity:.75;margin-top:2px}',
      '.chatp-head .x{margin-left:auto;background:none;border:none;color:#fff;font-size:20px;cursor:pointer;line-height:1}',
      '.chatp-head .r{background:rgba(255,255,255,.15);border:none;color:#fff;border-radius:6px;padding:3px 8px;font-size:11px;cursor:pointer}',
      '.chatp-etapa{display:inline-block;background:rgba(255,255,255,.15);border-radius:10px;padding:1px 8px;font-size:11px;margin-top:6px}',
      '.chatp-filtros{display:flex;gap:6px;padding:8px 12px;background:#fff;border-bottom:1px solid #DDE1EA;flex-wrap:wrap}',
      '.chatp-f{border:1px solid #DDE1EA;background:#fff;border-radius:14px;padding:3px 10px;font-size:11.5px;cursor:pointer;color:#6B7A99}',
      '.chatp-f.on{background:#1B2A4A;border-color:#1B2A4A;color:#fff}',
      '.chatp-lista{flex:1;overflow-y:auto;padding:12px}',
      '.chatp-vacio{text-align:center;color:#6B7A99;padding:40px 20px;font-size:12.5px;line-height:1.6}',
      '.chatp-msg{display:flex;gap:9px;margin-bottom:12px}',
      '.chatp-av{width:30px;height:30px;border-radius:50%;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0}',
      '.chatp-bur{flex:1;min-width:0;background:#fff;border:1px solid #DDE1EA;border-radius:10px;padding:8px 10px}',
      '.chatp-msg.mio .chatp-bur{background:#EEF4FF;border-color:#C6DAFC}',
      '.chatp-msg.alerta .chatp-bur{border-left:4px solid #C0391B}',
      '.chatp-msg.alerta.res .chatp-bur{border-left-color:#34A853}',
      '.chatp-msg.pend{opacity:.55}',
      '.chatp-meta{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;font-size:11px;color:#6B7A99;margin-bottom:3px}',
      '.chatp-meta b{color:#1B2A4A;font-size:12px}',
      '.chatp-tag{border-radius:8px;padding:0 6px;font-size:10px;font-weight:700}',
      '.chatp-txt{font-size:13px;line-height:1.45;word-wrap:break-word;overflow-wrap:anywhere}',
      '.chatp-men{background:#E8F0FE;color:#1a73e8;border-radius:4px;padding:0 3px;font-weight:600}',
      '.chatp-ref{color:#8430CE;font-weight:700;text-decoration:none}',
      '.chatp-pie{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:10.5px;color:#6B7A99}',
      '.chatp-pie button{border:1px solid #DDE1EA;background:#fff;border-radius:6px;padding:2px 8px;font-size:10.5px;cursor:pointer;color:#1B2A4A}',
      '.chatp-dia{text-align:center;font-size:10.5px;color:#6B7A99;margin:6px 0 10px;text-transform:uppercase;letter-spacing:.4px}',
      '.chatp-comp{background:#fff;border-top:1px solid #DDE1EA;padding:10px 12px;position:relative}',
      '.chatp-comp .fila{display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap}',
      '.chatp-comp select{border:1px solid #DDE1EA;border-radius:6px;padding:4px 6px;font-size:12px;background:#fff}',
      '.chatp-comp label{font-size:11.5px;color:#6B7A99;display:flex;align-items:center;gap:4px;cursor:pointer}',
      '#chatpDrawer .chatp-comp select{width:auto;flex:1;min-width:0;padding:5px 8px;border-radius:6px}',
      '#chatpDrawer .chatp-comp label{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-weight:600;font-size:11.5px;margin:0}',
      '#chatpDrawer .chatp-comp input[type=checkbox]{width:auto;margin:0;padding:0}',
      '#chatpAct .bar select{width:auto;flex:0 0 auto}',
      '#chatpAct .bar input{width:auto;flex:1}',
      '.chatp-comp textarea{width:100%;min-height:62px;max-height:180px;resize:vertical;border:1px solid #DDE1EA;border-radius:8px;padding:8px;font:inherit;font-size:13px}',
      '.chatp-comp textarea:focus{outline:none;border-color:#1a73e8}',
      '.chatp-send{background:#1B2A4A;color:#fff;border:none;border-radius:8px;padding:7px 16px;font-size:12.5px;font-weight:600;cursor:pointer;margin-left:auto}',
      '.chatp-send:disabled{opacity:.5;cursor:default}',
      '.chatp-hint{font-size:10.5px;color:#6B7A99}',
      '.chatp-ac{position:absolute;left:12px;right:12px;bottom:100%;background:#fff;border:1px solid #DDE1EA;border-radius:8px;box-shadow:0 -4px 16px rgba(0,0,0,.12);max-height:240px;overflow-y:auto;z-index:2}',
      '.chatp-ac div{padding:6px 10px;cursor:pointer;font-size:12.5px;display:flex;gap:8px;align-items:center}',
      '.chatp-ac div.on,.chatp-ac div:hover{background:#E8F0FE}',
      '.chatp-ac small{color:#6B7A99;margin-left:auto}',
      '#chatpCampana{position:fixed;z-index:9002;width:min(380px,94vw);max-height:70vh;overflow-y:auto;background:#fff;border:1px solid #DDE1EA;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);font-size:12.5px;color:#1B2A4A}',
      '#chatpCampana .h{padding:10px 12px;font-weight:700;border-bottom:1px solid #DDE1EA;display:flex;align-items:center}',
      '#chatpCampana .it{padding:9px 12px;border-bottom:1px solid #F0F2F7;cursor:pointer}',
      '#chatpCampana .it:hover{background:#F8F9FC}',
      '#chatpAct{position:fixed;inset:0;z-index:8990;background:#F4F5F7;display:flex;flex-direction:column;font-size:13px;color:#1B2A4A}',
      '#chatpAct *{box-sizing:border-box}',
      '#chatpAct .top{background:#1B2A4A;color:#fff;padding:12px 18px;display:flex;align-items:center;gap:12px}',
      '#chatpAct .bar{background:#fff;border-bottom:1px solid #DDE1EA;padding:10px 18px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '#chatpAct .bar select,#chatpAct .bar input{border:1px solid #DDE1EA;border-radius:6px;padding:6px 8px;font-size:12.5px}',
      '#chatpAct .cuerpo{flex:1;overflow-y:auto;padding:14px 18px;max-width:1000px;width:100%;margin:0 auto}',
      '.chatp-arow{background:#fff;border:1px solid #DDE1EA;border-radius:10px;padding:9px 12px;margin-bottom:8px;cursor:pointer;display:flex;gap:10px}',
      '.chatp-arow:hover{border-color:#1a73e8}',
      '.chatp-arow .fo{font-weight:700;color:#1B2A4A;white-space:nowrap}',
      '.chatp-arow .tx{font-size:12.5px;line-height:1.4;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    ].join('\n');
    document.head.appendChild(st);
  }

  // ── Botón 💬 en las tablas (llamado desde chatBtn(o) en index.html) ──
  function infoBoton(folio) {
    var s = S.porFolio[folio];
    var n = s ? s.n : 0, nuevos = s ? s.nuevos : 0, al = s ? s.alertas : 0;
    var cls = 'chatp-btn' + (n ? '' : ' vacio') + (nuevos ? ' nuevo' : '') + (al ? ' alerta' : '');
    var tit = 'Bitácora del pedido ' + folio + (n ? '' : ' (sin mensajes)');
    if (s && s.ult) tit += '\nÚltimo (' + hace(s.ult.ts) + ') — ' + s.ult.autor + ': ' + s.ult.texto;
    if (nuevos) tit += '\n' + nuevos + ' nuevo' + (nuevos === 1 ? '' : 's');
    if (al) tit += '\n' + al + ' alerta' + (al === 1 ? '' : 's') + ' abierta' + (al === 1 ? '' : 's');
    var inner = '💬<span class="chatp-n">' + (n || '') + '</span>' + (al ? '<span class="chatp-al">' + al + '</span>' : '');
    return { cls: cls, tit: tit, inner: inner };
  }
  function btn(o) {
    var folio = o.folio || o.id;
    if (!folio) return '';
    css();
    var b = infoBoton(folio);
    return '<button type="button" class="' + b.cls + '" data-chat-folio="' + esc(folio) + '" title="' + esc(b.tit) + '" onclick="event.stopPropagation();ChatPedidos.abrir(this.getAttribute(\'data-chat-folio\'))">' + b.inner + '</button>';
  }
  function refrescarBotones() {
    var L = document.querySelectorAll('.chatp-btn[data-chat-folio]');
    for (var i = 0; i < L.length; i++) {
      var b = infoBoton(L[i].getAttribute('data-chat-folio'));
      L[i].className = b.cls; L[i].title = b.tit; L[i].innerHTML = b.inner;
    }
    var n = totalCampana();
    var H = document.querySelectorAll('.chatp-hn');
    for (var j = 0; j < H.length; j++) H[j].textContent = n ? String(n) : '';
  }

  // ── Botones del encabezado (campana + actividad) ──────
  function headerHtml() {
    css();
    var n = totalCampana();
    return '<button class="tbtn chatp-hbtn" title="Alertas abiertas para ti y menciones nuevas" onclick="ChatPedidos.campana(event)">🔔<span class="chatp-hn">' + (n || '') + '</span></button>' +
      '<button class="tbtn chatp-abtn" title="Actividad reciente de todas las bitácoras" onclick="ChatPedidos.actividad()">💬</button>';
  }
  function inyectarHeader() {
    var navs = document.querySelectorAll('[id$="NavBtns"]');
    for (var i = 0; i < navs.length; i++) {
      if (!navs[i].querySelector('.chatp-hbtn')) navs[i].insertAdjacentHTML('afterbegin', headerHtml());
    }
  }

  // ── Datos ─────────────────────────────────────────────
  function cargarUsuarios() {
    return api({ action: 'chat_usuarios' }).then(function (r) {
      if (r && r.ok) { S.usuarios = r.usuarios || []; S.areas = r.areas || []; S.puedeTodos = !!r.puedeTodos; }
    });
  }
  function cargarResumen() {
    if (!cu()) return Promise.resolve();
    return api({ action: 'chat_resumen' }).then(function (r) {
      if (!r || !r.ok) return;
      S.porFolio = r.porFolio || {}; S.menciones = r.menciones || [];
      S.alertasMias = r.alertasMias || []; S.alertasTodas = r.alertasTodas || []; S.esDireccion = !!r.esDireccion; S.diasRojo = r.diasRojo || 5;
      refrescarBotones();
      if (S.folio && S.hilo && S.porFolio[S.folio] && S.porFolio[S.folio].n !== S.hilo.comentarios.length && !S.enviando) cargarHilo(S.folio, true);
    });
  }

  // ── Panel de la bitácora ──────────────────────────────
  function abrir(folio) {
    if (!cu()) return;
    css(); cerrarCampana();
    folio = String(folio || '').toUpperCase();
    S.folio = folio; S.filtro = 'todo'; S.hilo = null;
    var back = document.getElementById('chatpBack');
    if (!back) {
      back = document.createElement('div'); back.id = 'chatpBack'; back.onclick = cerrar; document.body.appendChild(back);
      var d = document.createElement('div'); d.id = 'chatpDrawer'; document.body.appendChild(d);
    }
    pintarDrawer();
    cargarHilo(folio, false);
  }
  function cerrar() {
    S.folio = null; S.hilo = null;
    var a = document.getElementById('chatpBack'), b = document.getElementById('chatpDrawer');
    if (a) a.remove(); if (b) b.remove();
  }
  function cargarHilo(folio, silencioso) {
    if (!silencioso) pintarLista();
    return api({ action: 'chat_hilo', folio: folio }).then(function (r) {
      if (S.folio !== folio) return;
      if (!r || !r.ok) { if (!silencioso) pintarLista((r && r.error) || 'No se pudo cargar la bitácora.'); return; }
      S.hilo = r;
      // ya lo leí: quitar "nuevos" y menciones de este pedido sin esperar al siguiente resumen
      if (S.porFolio[folio]) S.porFolio[folio].nuevos = 0;
      S.menciones = S.menciones.filter(function (m) { return m.folio !== folio; });
      var al = r.comentarios.filter(function (c) { return c.tipo === 'alerta' && c.estatus_alerta !== 'resuelta'; }).length;
      S.porFolio[folio] = { n: r.comentarios.length, nuevos: 0, alertas: al, ult: r.comentarios.length ? (function (c) { return { ts: c.ts, autor: c.autor_nombre, area: c.autor_area, tipo: c.tipo, texto: c.texto.slice(0, 140) }; })(r.comentarios[r.comentarios.length - 1]) : null };
      refrescarBotones();
      pintarFiltros(); pintarLista();
    });
  }
  function pintarDrawer() {
    var d = document.getElementById('chatpDrawer'); if (!d) return;
    var o = pedidoDe(S.folio);
    var sub = o ? [o.tipo === 'stk' ? 'Almacén (STK)' : (o.client || ''), o.desc || '', o.qty ? o.qty + ' ud' + (o.qty == 1 ? '' : 's') : ''].filter(Boolean).join(' · ') : 'Pedido no encontrado en la vista actual';
    d.innerHTML =
      '<div class="chatp-head"><div class="t">💬 Bitácora · ' + esc(S.folio) +
        '<button class="r" onclick="ChatPedidos.recargar()" title="Actualizar">↻</button><button class="x" onclick="ChatPedidos.cerrar()" title="Cerrar">×</button></div>' +
        '<div class="s">' + esc(sub) + '</div>' + (o ? '<span class="chatp-etapa">Etapa: ' + esc(etapaDe(o)) + '</span>' : '') + '</div>' +
      '<div class="chatp-filtros" id="chatpFiltros"></div>' +
      '<div class="chatp-lista" id="chatpLista"></div>' +
      '<div class="chatp-comp">' +
        '<div class="chatp-ac" id="chatpAc" style="display:none"></div>' +
        '<div class="fila"><select id="chatpTipo" title="Tipo de mensaje"><option value="nota">📝 Nota</option><option value="avance">🔧 Avance de fabricación</option><option value="alerta">🔴 Alerta (queda abierta)</option></select>' +
          '<label title="Manda correo a las personas o áreas mencionadas"><input type="checkbox" id="chatpUrg"> Urgente (correo)</label></div>' +
        '<textarea id="chatpTxt" maxlength="' + MAX_TEXTO + '" placeholder="Escribe una nota… usa @ para mencionar a alguien o a un área, y #A-2612-05 para referir otro pedido"></textarea>' +
        '<div class="fila" style="margin:6px 0 0"><span class="chatp-hint">Ctrl + Enter para enviar · lo ven todas las áreas</span><button class="chatp-send" id="chatpSend" onclick="ChatPedidos.enviar()">Enviar</button></div>' +
      '</div>';
    var ta = document.getElementById('chatpTxt');
    ta.addEventListener('input', acActualizar);
    ta.addEventListener('keydown', acTecla);
    ta.addEventListener('blur', function () { setTimeout(acCerrar, 150); });
    d.addEventListener('click', function (ev) {
      var a = ev.target.closest && ev.target.closest('.chatp-ref');
      if (a) { ev.preventDefault(); abrir(a.getAttribute('data-folio')); }
    });
    pintarFiltros();
  }
  function pintarFiltros() {
    var el = document.getElementById('chatpFiltros'); if (!el) return;
    var C = S.hilo ? S.hilo.comentarios : [];
    var cnt = { todo: C.length, nota: 0, avance: 0, alerta: 0 }, ab = 0;
    C.forEach(function (c) { cnt[c.tipo] = (cnt[c.tipo] || 0) + 1; if (c.tipo === 'alerta' && c.estatus_alerta !== 'resuelta') ab++; });
    var f = [['todo', 'Todo (' + cnt.todo + ')'], ['nota', '📝 Notas (' + cnt.nota + ')'], ['avance', '🔧 Avances (' + cnt.avance + ')'], ['alerta', '🔴 Alertas (' + cnt.alerta + (ab ? ' · ' + ab + ' abiertas' : '') + ')']];
    el.innerHTML = f.map(function (x) { return '<button class="chatp-f' + (S.filtro === x[0] ? ' on' : '') + '" onclick="ChatPedidos.filtro(\'' + x[0] + '\')">' + x[1] + '</button>'; }).join('');
  }
  function vistoPor(c) {
    if (!S.hilo) return [];
    var me = (cu() || {}).email;
    return S.hilo.lecturas.filter(function (l) { return l.ts >= c.ts && l.email !== c.autor_email; })
      .map(function (l) { return l.email === String(me || '').toLowerCase() ? 'tú' : l.nombre.split(' ')[0]; });
  }
  function pintarLista(error) {
    var el = document.getElementById('chatpLista'); if (!el) return;
    if (error) { el.innerHTML = '<div class="chatp-vacio" style="color:#C0391B">' + esc(error) + '<br><br><button class="chatp-f" onclick="ChatPedidos.recargar()">Reintentar</button></div>'; return; }
    if (!S.hilo) { el.innerHTML = '<div class="chatp-vacio">Cargando bitácora…</div>'; return; }
    var me = String((cu() || {}).email || '').toLowerCase();
    var C = S.hilo.comentarios.filter(function (c) { return S.filtro === 'todo' || c.tipo === S.filtro; });
    if (!C.length) {
      el.innerHTML = '<div class="chatp-vacio">' + (S.filtro === 'todo' ? 'Este pedido todavía no tiene comentarios.<br>Escribe la primera nota: avances, pendientes, acuerdos con el cliente…' : 'No hay mensajes de este tipo.') + '</div>';
      return;
    }
    var ultimo = C[C.length - 1];
    var html = '', diaAnt = '';
    C.forEach(function (c) {
      var dia = fecha(c.ts, false);
      if (dia !== diaAnt) { html += '<div class="chatp-dia">' + dia + '</div>'; diaAnt = dia; }
      var T = TIPOS[c.tipo] || TIPOS.nota;
      var res = c.tipo === 'alerta' && c.estatus_alerta === 'resuelta';
      var vis = (c === ultimo || c.tipo === 'alerta') && !c._pend ? vistoPor(c) : [];
      html += '<div class="chatp-msg' + (c.autor_email === me ? ' mio' : '') + (c.tipo === 'alerta' ? ' alerta' : '') + (res ? ' res' : '') + (c._pend ? ' pend' : '') + '">' +
        '<div class="chatp-av" style="background:' + colArea(c.autor_area) + '" title="' + esc(c.autor_area) + '">' + esc(iniciales(c.autor_nombre)) + '</div>' +
        '<div class="chatp-bur"><div class="chatp-meta"><b>' + esc(c.autor_nombre) + '</b><span>' + esc(c.autor_area) + '</span><span>· ' + String(new Date(c.ts).getHours()).padStart(2, '0') + ':' + String(new Date(c.ts).getMinutes()).padStart(2, '0') + '</span>' +
          (c.tipo !== 'nota' ? '<span class="chatp-tag" style="background:' + T.bg + ';color:' + T.col + '">' + T.ic + ' ' + T.lbl.toUpperCase() + '</span>' : '') +
          (c.urgente ? '<span class="chatp-tag" style="background:#C0391B;color:#fff">URGENTE</span>' : '') +
          (c.etapa ? '<span title="Etapa del pedido cuando se escribió">· ' + esc(c.etapa) + '</span>' : '') + '</div>' +
          '<div class="chatp-txt">' + textoHtml(c.texto) + '</div>' +
          ((c.tipo === 'alerta' && !c._pend) || vis.length || c._pend ? '<div class="chatp-pie">' +
            (c._pend ? '<span>Enviando…</span>' : '') +
            (c.tipo === 'alerta' && !c._pend ? (res
              ? '<span style="color:#137333;font-weight:600">✓ Resuelta por ' + esc(c.resuelta_por) + ' · ' + fecha(c.resuelta_ts) + '</span>' + (puedeResolver(c) ? '<button onclick="ChatPedidos.resolver(\'' + esc(c.id) + '\',\'abierta\')">Reabrir</button>' : '')
              : '<span style="color:#C0391B;font-weight:600">● Abierta · ' + diasAbierta(c.ts) + '</span>' + (puedeResolver(c) ? '<button onclick="ChatPedidos.resolver(\'' + esc(c.id) + '\',\'resuelta\')">✓ Marcar resuelta</button>' : '<span title="Solo las personas o áreas mencionadas, o Dirección, pueden cerrarla">🔒 la cierran los mencionados o Dirección</span>')) : '') +
            (vis.length ? '<span title="Abrieron la bitácora después de este mensaje">👁 Visto por: ' + esc(vis.join(', ')) + '</span>' : '') +
          '</div>' : '') +
        '</div></div>';
    });
    el.innerHTML = html;
    el.scrollTop = el.scrollHeight;
  }

  // ── Enviar ────────────────────────────────────────────
  function enviar() {
    if (S.enviando || !S.folio) return;
    var ta = document.getElementById('chatpTxt'); if (!ta) return;
    var texto = ta.value.trim();
    if (!texto) { ta.focus(); return; }
    var tipo = document.getElementById('chatpTipo').value;
    var urg = document.getElementById('chatpUrg').checked;
    var men = detectarMenciones(texto);
    if (men.todos && !S.puedeTodos) { alerta('@todos solo lo puede usar Dirección. Menciona a las personas o áreas que necesitas.'); return; }
    if (men.todos && tipo === 'alerta') { alerta('@todos no se puede usar en alertas: una alerta necesita un responsable específico (persona o área). Úsalo en una nota o un avance.'); return; }
    if (urg && men.todos && !window.confirm('Urgente + @todos manda correo a TODO el equipo (' + S.usuarios.length + ' personas) y gasta cupo diario de correo. ¿Continuar?')) return;
    if (urg && !men.todos && !men.usuarios.length && !men.areas.length) { alerta('Para marcarlo como urgente menciona con @ a la persona o al área que debe recibir el correo.'); return; }
    if (tipo === 'alerta' && !men.usuarios.length && !men.areas.length) { alerta('Una alerta necesita responsable: menciona con @ a la persona o al área que debe resolverla.'); return; }
    var o = pedidoDe(S.folio);
    var yo = cu();
    var data = { folio: S.folio, tipo: tipo, texto: texto, urgente: urg, menciones_usuarios: men.usuarios, menciones_areas: men.areas, menciona_todos: men.todos, etapa: etapaDe(o) };
    var temp = { id: 'tmp' + Date.now(), folio: S.folio, ts: Date.now(), autor_email: String(yo.email || '').toLowerCase(), autor_nombre: yo.name, autor_area: yo.area, tipo: tipo, texto: texto, urgente: urg, etapa: data.etapa, estatus_alerta: tipo === 'alerta' ? 'abierta' : '', menciones_usuarios: men.usuarios, menciones_areas: men.areas, _pend: true };
    if (!S.hilo) S.hilo = { comentarios: [], lecturas: [] };
    S.hilo.comentarios.push(temp);
    S.enviando = true; ta.value = ''; document.getElementById('chatpUrg').checked = false;
    var bs = document.getElementById('chatpSend'); if (bs) bs.disabled = true;
    pintarLista();
    var folio = S.folio;
    api({ action: 'chat_publicar', data: JSON.stringify(data) }).then(function (r) {
      S.enviando = false;
      var b2 = document.getElementById('chatpSend'); if (b2) b2.disabled = false;
      if (S.folio !== folio || !S.hilo) return;
      var i = S.hilo.comentarios.indexOf(temp);
      if (!r || !r.ok) {
        if (i >= 0) S.hilo.comentarios.splice(i, 1);
        var t2 = document.getElementById('chatpTxt'); if (t2 && !t2.value) t2.value = texto;
        pintarLista();
        alerta('No se envió el mensaje: ' + ((r && r.error) || 'error desconocido') + '. Tu texto sigue en el cuadro para reintentar.');
        return;
      }
      if (i >= 0) S.hilo.comentarios[i] = r.comentario;
      if (r.correo === 'sin cupo') alerta('Mensaje guardado, pero NO se mandó el correo urgente: se agotó el cupo diario de correos de la cuenta. Avísales por otro medio.');
      cargarHilo(folio, true);
    });
  }
  function resolver(id, estado) {
    api({ action: 'chat_resolver', id: id, estado: estado }).then(function (r) {
      if (!r || !r.ok) { alerta('No se pudo actualizar la alerta: ' + ((r && r.error) || '')); return; }
      if (S.folio) cargarHilo(S.folio, true);
      cargarResumen();
    });
  }

  // ── Autocompletado de @menciones ──────────────────────
  function acActualizar() {
    var ta = document.getElementById('chatpTxt'); if (!ta) return;
    var antes = ta.value.slice(0, ta.selectionStart);
    var at = antes.lastIndexOf('@');
    if (at < 0 || (at > 0 && /[\w@]/.test(antes.charAt(at - 1)))) return acCerrar();
    var q = antes.slice(at + 1);
    if (q.length > 30 || /\n/.test(q)) return acCerrar();
    var ql = q.toLowerCase();
    var itemTodos = (S.puedeTodos && 'todos'.indexOf(ql) === 0) ? [{ lbl: 'todos', sub: 'Todo el equipo (' + S.usuarios.length + ' personas) · solo notas y avances', ic: '📣' }] : [];
    var items = itemTodos.concat(S.areas.filter(function (a) { return a.toLowerCase().indexOf(ql) === 0 || a.toLowerCase().indexOf(' ' + ql) >= 0; }).map(function (a) { return { lbl: a, sub: 'Toda el área', ic: '👥' }; }))
      .concat(S.usuarios.filter(function (u) { return u.nombre.toLowerCase().indexOf(ql) >= 0; }).map(function (u) { return { lbl: u.nombre, sub: u.area, ic: '👤' }; }))
      .slice(0, 8);
    if (!items.length) return acCerrar();
    S.ac = { abierto: true, items: items, idx: 0, inicio: at };
    pintarAc();
  }
  function pintarAc() {
    var el = document.getElementById('chatpAc'); if (!el) return;
    el.style.display = '';
    el.innerHTML = S.ac.items.map(function (it, i) { return '<div class="' + (i === S.ac.idx ? 'on' : '') + '" onmousedown="event.preventDefault();ChatPedidos._acElegir(' + i + ')">' + it.ic + ' ' + esc(it.lbl) + '<small>' + esc(it.sub) + '</small></div>'; }).join('');
  }
  function acCerrar() { S.ac.abierto = false; var el = document.getElementById('chatpAc'); if (el) el.style.display = 'none'; }
  function acElegir(i) {
    var ta = document.getElementById('chatpTxt'); var it = S.ac.items[i]; if (!ta || !it) return;
    var pos = ta.selectionStart;
    ta.value = ta.value.slice(0, S.ac.inicio) + '@' + it.lbl + ' ' + ta.value.slice(pos);
    var np = S.ac.inicio + it.lbl.length + 2;
    ta.focus(); ta.setSelectionRange(np, np);
    acCerrar();
  }
  function acTecla(ev) {
    if (S.ac.abierto) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); S.ac.idx = (S.ac.idx + 1) % S.ac.items.length; pintarAc(); return; }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); S.ac.idx = (S.ac.idx - 1 + S.ac.items.length) % S.ac.items.length; pintarAc(); return; }
      if (ev.key === 'Enter' || ev.key === 'Tab') { ev.preventDefault(); acElegir(S.ac.idx); return; }
      if (ev.key === 'Escape') { acCerrar(); return; }
    }
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); enviar(); }
  }

  // ── Campana: alertas abiertas para mí (no se quitan al leer) + menciones nuevas
  //    + (solo Dirección) todas las alertas abiertas de todas las áreas ──
  function itemAlerta(a, verResp) {
    var o = pedidoDe(a.folio);
    var roja = a.vencida;
    return '<div class="it" data-folio="' + esc(a.folio) + '" style="' + (roja ? 'background:#FFF5F4' : '') + '"><div style="display:flex;gap:6px;align-items:baseline"><b>' + esc(a.folio) + '</b><span style="color:#6B7A99;font-size:11px">' + esc(o ? (o.client || '') : '') + '</span>' +
      '<span style="margin-left:auto;font-size:10.5px;white-space:nowrap">' + diasAbierta(a.ts) + '</span></div>' +
      '<div style="font-size:11.5px;color:#6B7A99;margin:2px 0">' + (a.urgente ? '<b style="color:#C0391B">URGENTE · </b>' : '') + '🔴 ' + esc(a.autor) + ' (' + esc(a.area) + ') → ' + esc([].concat(a.para || [], (a.paraNombres || []).map(function (n) { return '@' + n; })).join(', ')) + '</div>' +
      '<div style="font-size:12px;line-height:1.35">' + esc(a.texto) + '</div>' +
      (verResp ? '<div style="font-size:10.5px;margin-top:3px;color:#6B7A99">' +
        (a.vieron && a.vieron.length ? '👁 La vieron: ' + esc(a.vieron.join(', ')) : '') +
        (a.faltan && a.faltan.length ? (a.vieron && a.vieron.length ? ' · ' : '') + '<span style="color:#C0391B">no la han visto: ' + esc(a.faltan.join(', ')) + '</span>' : '') +
      '</div>' : '') + '</div>';
  }
  function campana(ev) {
    if (ev) ev.stopPropagation();
    var ya = document.getElementById('chatpCampana');
    if (ya) { cerrarCampana(); return; }
    css();
    var b = ev && ev.currentTarget ? ev.currentTarget.getBoundingClientRect() : { bottom: 60, right: window.innerWidth - 20 };
    var d = document.createElement('div'); d.id = 'chatpCampana';
    d.style.top = (b.bottom + 6) + 'px';
    d.style.right = Math.max(8, window.innerWidth - b.right) + 'px';
    if (S.esDireccion) d.style.width = 'min(460px,94vw)';
    var M = S.menciones, AM = S.alertasMias, AT = S.alertasTodas;
    var sec = function (t, extra) { return '<div class="h" style="background:#F8F9FC">' + t + '<span style="margin-left:auto;font-weight:400;color:#6B7A99;font-size:11px">' + extra + '</span></div>'; };
    var html = '';
    html += sec('🔴 Alertas abiertas para ti', AM.length + ' — siguen aquí hasta que se resuelvan');
    html += AM.length ? AM.map(function (a) { return itemAlerta(a, false); }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">Ninguna. 👌</div>';
    html += sec('💬 Menciones nuevas', M.length + ' sin leer');
    html += M.length ? M.map(function (m) {
      var o = pedidoDe(m.folio);
      return '<div class="it" data-folio="' + esc(m.folio) + '"><div style="display:flex;gap:6px;align-items:baseline"><b>' + esc(m.folio) + '</b><span style="color:#6B7A99;font-size:11px">' + esc(o ? (o.client || '') : '') + '</span><span style="margin-left:auto;color:#6B7A99;font-size:10.5px">' + hace(m.ts) + '</span></div>' +
        '<div style="font-size:11.5px;color:#6B7A99;margin:2px 0">' + (m.urgente ? '<b style="color:#C0391B">URGENTE · </b>' : '') + (TIPOS[m.tipo] || TIPOS.nota).ic + ' ' + esc(m.autor) + ' (' + esc(m.area) + ')</div>' +
        '<div style="font-size:12px;line-height:1.35">' + esc(m.texto) + '</div></div>';
    }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">Sin menciones nuevas.</div>';
    if (S.esDireccion) {
      var venc = AT.filter(function (a) { return a.vencida; }).length;
      html += sec('📋 Todas las alertas abiertas (Dirección)', AT.length + (venc ? ' · <b style="color:#C0391B">' + venc + ' con más de ' + S.diasRojo + ' días</b>' : ''));
      html += AT.length ? AT.map(function (a) { return itemAlerta(a, true); }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">No hay alertas abiertas. 👌</div>';
    }
    d.innerHTML = html;
    d.addEventListener('click', function (e2) { e2.stopPropagation(); var it = e2.target.closest('.it'); if (it) abrir(it.getAttribute('data-folio')); });
    document.body.appendChild(d);
    setTimeout(function () { document.addEventListener('click', cerrarCampana, { once: true }); }, 0);
  }
  function cerrarCampana() { var d = document.getElementById('chatpCampana'); if (d) d.remove(); }

  // ── Actividad reciente (todas las bitácoras, solo lectura) ──
  function actividad() {
    if (!cu()) return;
    css(); cerrarCampana();
    var w = document.getElementById('chatpAct');
    if (!w) { w = document.createElement('div'); w.id = 'chatpAct'; document.body.appendChild(w); }
    var A = S.act;
    w.innerHTML = '<div class="top"><div style="font-size:16px;font-weight:700">💬 Actividad reciente de las bitácoras</div>' +
        '<button onclick="ChatPedidos.cerrarActividad()" style="margin-left:auto;background:rgba(255,255,255,.15);border:none;color:#fff;border-radius:6px;padding:6px 14px;cursor:pointer;font-size:12.5px">✕ Cerrar</button></div>' +
      '<div class="bar">' +
        '<select id="chatpAD" onchange="ChatPedidos._act()"><option value="1">Últimas 24 h</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option></select>' +
        '<select id="chatpAT" onchange="ChatPedidos._act(true)"><option value="todo">Todos los tipos</option><option value="nota">📝 Notas</option><option value="avance">🔧 Avances</option><option value="alerta">🔴 Alertas (todas)</option><option value="abiertas">🔴 Solo alertas abiertas</option></select>' +
        '<select id="chatpAA" onchange="ChatPedidos._act(true)"><option value="">Todas las áreas</option>' + S.areas.map(function (a) { return '<option>' + esc(a) + '</option>'; }).join('') + '</select>' +
        '<input id="chatpAQ" placeholder="Buscar folio, cliente o texto…" oninput="ChatPedidos._act(true)" style="flex:1;min-width:180px">' +
      '</div><div class="cuerpo" id="chatpACuerpo"><div class="chatp-vacio">Cargando…</div></div>';
    document.getElementById('chatpAD').value = String(A.dias);
    document.getElementById('chatpAT').value = A.tipo;
    document.getElementById('chatpAA').value = A.area;
    document.getElementById('chatpAQ').value = A.q;
    w.querySelector('#chatpACuerpo').addEventListener('click', function (ev) {
      var r = ev.target.closest('[data-folio]'); if (r) { ev.preventDefault(); abrir(r.getAttribute('data-folio')); }
    });
    act(false);
  }
  function act(soloFiltro) {
    var A = S.act;
    var dS = document.getElementById('chatpAD'); if (!dS) return;
    var dias = parseInt(dS.value, 10) || 7;
    A.tipo = document.getElementById('chatpAT').value; A.area = document.getElementById('chatpAA').value; A.q = document.getElementById('chatpAQ').value.trim().toLowerCase();
    if (soloFiltro && A.datos && A.dias === dias) return pintarActividad();
    A.dias = dias;
    document.getElementById('chatpACuerpo').innerHTML = '<div class="chatp-vacio">Cargando…</div>';
    api({ action: 'chat_actividad', dias: dias }).then(function (r) {
      if (!document.getElementById('chatpAct')) return;
      if (!r || !r.ok) { document.getElementById('chatpACuerpo').innerHTML = '<div class="chatp-vacio" style="color:#C0391B">' + esc((r && r.error) || 'No se pudo cargar.') + '</div>'; return; }
      A.datos = r.comentarios || []; pintarActividad();
    });
  }
  function pintarActividad() {
    var A = S.act, el = document.getElementById('chatpACuerpo'); if (!el) return;
    var desde = Date.now() - A.dias * 864e5;
    var L = (A.datos || []).filter(function (c) {
      if (A.tipo === 'abiertas') { if (!(c.tipo === 'alerta' && c.estatus_alerta !== 'resuelta')) return false; }
      else { if (c.ts < desde) return false; if (A.tipo !== 'todo' && c.tipo !== A.tipo) return false; }
      if (A.area && c.autor_area !== A.area) return false;
      if (A.q) { var o = pedidoDe(c.folio); var hay = (c.folio + ' ' + (o ? o.client || '' : '') + ' ' + c.texto + ' ' + c.autor_nombre).toLowerCase(); if (hay.indexOf(A.q) < 0) return false; }
      return true;
    });
    if (!L.length) { el.innerHTML = '<div class="chatp-vacio">Sin mensajes con estos filtros.</div>'; return; }
    var html = '', diaAnt = '';
    L.forEach(function (c) {
      var dia = fecha(c.ts, false); if (dia !== diaAnt) { html += '<div class="chatp-dia" style="text-align:left">' + dia + '</div>'; diaAnt = dia; }
      var o = pedidoDe(c.folio), T = TIPOS[c.tipo] || TIPOS.nota, res = c.tipo === 'alerta' && c.estatus_alerta === 'resuelta';
      html += '<div class="chatp-arow" data-folio="' + esc(c.folio) + '"><div class="chatp-av" style="background:' + colArea(c.autor_area) + '">' + esc(iniciales(c.autor_nombre)) + '</div>' +
        '<div style="flex:1;min-width:0"><div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><span class="fo">' + esc(c.folio) + '</span><span style="color:#6B7A99;font-size:12px">' + esc(o ? (o.tipo === 'stk' ? 'Almacén' : (o.client || '')) : '') + '</span>' +
          (c.tipo !== 'nota' ? '<span class="chatp-tag" style="background:' + T.bg + ';color:' + T.col + '">' + T.ic + ' ' + T.lbl.toUpperCase() + (c.tipo === 'alerta' ? (res ? ' · RESUELTA' : ' · ABIERTA') : '') + '</span>' : '') +
          (c.urgente ? '<span class="chatp-tag" style="background:#C0391B;color:#fff">URGENTE</span>' : '') +
          '<span style="margin-left:auto;color:#6B7A99;font-size:11px">' + esc(c.autor_nombre) + ' · ' + esc(c.autor_area) + ' · ' + fecha(c.ts) + '</span></div>' +
          '<div class="tx">' + textoHtml(c.texto) + '</div></div></div>';
    });
    el.innerHTML = html;
  }
  function cerrarActividad() { var w = document.getElementById('chatpAct'); if (w) w.remove(); }

  // ── Arranque: espera a que haya sesión, luego resumen cada 2 min ──
  function arrancar() {
    if (S.iniciado) return;
    if (!cu()) return;
    S.iniciado = true;
    css();
    inyectarHeader();
    cargarUsuarios().then(cargarResumen).then(function () {
      // Las tablas pudieron pintarse antes de que este archivo cargara: repintar una vez con los 💬
      try { if (typeof renderActiveView === 'function') renderActiveView(); } catch (e) {}
      inyectarHeader(); refrescarBotones();
    });
    S.pollTimer = setInterval(function () {
      if (!cu()) return;
      if (document.hidden) return;
      inyectarHeader();
      cargarResumen();
    }, POLL_MS);
  }
  setInterval(function () { if (!S.iniciado) arrancar(); }, 2000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && S.iniciado && cu()) cargarResumen(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    if (document.getElementById('chatpCampana')) return cerrarCampana();
    if (document.getElementById('chatpDrawer')) return cerrar();
    if (document.getElementById('chatpAct')) return cerrarActividad();
  });

  // ── API pública ───────────────────────────────────────
  window.ChatPedidos = {
    activo: true, version: CHAT_VERSION,
    btn: btn, headerHtml: headerHtml,
    abrir: abrir, cerrar: cerrar, enviar: enviar, resolver: resolver,
    recargar: function () { if (S.folio) cargarHilo(S.folio, false); },
    filtro: function (f) { S.filtro = f; pintarFiltros(); pintarLista(); },
    campana: campana, actividad: actividad, cerrarActividad: cerrarActividad,
    refrescar: cargarResumen,
    _acElegir: acElegir, _act: act
  };
})();
