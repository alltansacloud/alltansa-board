/* ===================================================================
   ALLTANSA Board — BITÁCORA POR PEDIDO (chat) · PROTOTIPO dic 2026
   ===================================================================
   ARCHIVO AISLADO. Todo el chat vive aquí (pantalla) y en chat.gs (servidor).
   index.html solo tiene enganches protegidos (chatBtn / chatHeaderBtns) que
   regresan '' si este archivo no está cargado o está apagado.

   APAGAR RÁPIDO: cambia CHAT_ACTIVO a false y sube este archivo.
   APAGAR SOLO LA PANTALLA OBLIGATORIA DE PENDIENTES: BLOQUEO_ACTIVO = false
   (la campana y los botones "✓ Enterado" siguen funcionando).
   QUITAR DEL TODO: ver instrucciones en INSTALAR_CHAT.md.

   Usa del Board (solo lectura): CU (sesión), orders, apiPost, PROD_STAGES,
   showAlert, renderActiveView. No modifica pedidos ni ningún dato del Board.
   =================================================================== */
(function () {
  'use strict';
  var CHAT_ACTIVO = true;
  var CHAT_VERSION = '2026-12-30-1700';
  var HORAS_EDICION = 24;          // editar: solo autor o Dirección, primeras 24 h (el servidor lo vuelve a validar)
  var BLOQUEO_ACTIVO = true;      // pantalla de pendientes al entrar (dic 2026, opción C de Alex)
  var POLL_MS = 120000;           // resumen (campana + contadores) cada 2 min
  var MAX_TEXTO = 2000;

  if (!CHAT_ACTIVO) { window.ChatPedidos = { activo: false }; return; }

  // ── Estado ────────────────────────────────────────────
  var S = {
    porFolio: {}, menciones: [], usuarios: [], areas: [],
    alertasMias: [], alertasTodas: [], esDireccion: false, diasRojo: 5, puedeTodos: false,
    pendientes: [], hoy: '', email: '',
    vistos: {},        // pendientes ya mostrados en esta pestaña (para distinguir lo nuevo a media sesión)
    pend: { abierto: false, obligatorio: false, error: '', enviando: {} },
    hilo: null, folio: null, filtro: 'todo', enviando: false,
    editId: null, editando: false, verHist: {},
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
  function puedoEditar(c) {
    var yo = cu(); if (!yo || !c || c._pend) return false;
    if (Date.now() - c.ts > HORAS_EDICION * 3600e3) return false;
    return String(c.autor_email || '') === String(yo.email || '').toLowerCase() || yo.area === 'Dirección';
  }
  function tagEditado(ts, por) { return ts ? '<span class="chatp-tag chatp-edtag" title="Editado' + (por ? ' por ' + esc(por) : '') + ' · ' + esc(fecha(ts)) + '">✏️ EDITADO</span>' : ''; }
  function totalCampana() { return S.alertasMias.length + S.menciones.length + mantCuenta(); }

  // ── Mantenimiento preventivo en la campana (dic 2026) ──
  // Los datos los trae index.html (window.MANT_ALERTAS: vencidos y ≤15 días),
  // solo para Dirección y Mantenimiento. Suman al número de la 🔔 los vencidos
  // y los de esta semana (≤7 días); los de 8–15 días se listan sin sumar.
  // Nunca activan la pantalla obligatoria de pendientes ni el latido.
  function mantLista() {
    var yo = cu();
    if (!yo || ['Dirección', 'Mantenimiento'].indexOf(yo.area) < 0) return [];
    return Array.isArray(window.MANT_ALERTAS) ? window.MANT_ALERTAS : [];
  }
  function mantCuenta() { return mantLista().filter(function (a) { return a.nivel === 'vencido' || a.nivel === 'semana'; }).length; }
  var DIAS_SEM = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  function mantPill(a) {
    if (a.dias < 0) return '<span style="background:#FCE8E6;color:#C0391B;border-radius:9px;padding:1px 8px;font-weight:700;font-size:11px;white-space:nowrap">Vencido hace ' + Math.abs(a.dias) + ' d</span>';
    var p = String(a.proxima_fecha || '').split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    var txt = a.dias === 0 ? 'Hoy' : (isNaN(d) ? a.proxima_fecha : DIAS_SEM[d.getDay()] + ' ' + d.getDate() + ' ' + MESES[d.getMonth()]);
    var sem = a.nivel === 'semana';
    return '<span style="background:' + (sem ? '#FEEFE3' : '#FEF7E0') + ';color:' + (sem ? '#B3530A' : '#B06000') + ';border-radius:9px;padding:1px 8px;font-weight:700;font-size:11px;white-space:nowrap">' + esc(txt) + '</span>';
  }
  function mantSeccion(sec) {
    var L = mantLista();
    if (!L.length) return '';
    var c = mantCuenta();
    return sec('🔧 Mantenimiento preventivo', c ? c + ' requiere' + (c === 1 ? '' : 'n') + ' atención' : 'próximos 15 días') + L.map(function (a) {
      var per = a.periodicidad ? 'cada ' + a.periodicidad + ' mes' + (String(a.periodicidad) === '1' ? '' : 'es') : '';
      var falta = a.dias < 0 ? 'tocaba el ' + fecha(new Date(String(a.proxima_fecha) + 'T12:00:00').getTime(), false) : (a.dias === 0 ? 'toca hoy' : 'faltan ' + a.dias + ' día' + (a.dias === 1 ? '' : 's'));
      return '<div class="it" data-mant="1" title="Abrir Mantenimiento" style="' + (a.dias < 0 ? 'background:#FFF5F4' : '') + '"><div style="display:flex;gap:6px;align-items:baseline"><b>' + esc(a.equipo_nombre) + '</b><span style="margin-left:auto">' + mantPill(a) + '</span></div>' +
        '<div style="font-size:11.5px;color:#6B7A99;margin-top:2px">' + esc([a.area, falta, per].filter(Boolean).join(' · ')) + (a.nota ? '<br>' + esc(a.nota) : '') + '</div></div>';
    }).join('');
  }
  // ¿Este mensaje me pide "✓ Enterado"? (mención sin Enterado, alerta nueva o alerta vencida sin Enterado de hoy)
  function esPendiente(id) { for (var i = 0; i < S.pendientes.length; i++) if (S.pendientes[i].id === id) return S.pendientes[i]; return null; }
  function clavePend(p) { return p.id + (p.kind === 'alerta_vencida' ? '|' + S.hoy : ''); }
  function hora(ts) { var d = new Date(Number(ts)); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function cuando(ts) {
    if (!ts) return '';
    var d = new Date(Number(ts)), h = new Date();
    if (d.toDateString() === h.toDateString()) return 'hoy ' + hora(ts);
    var ay = new Date(h.getTime() - 864e5); if (d.toDateString() === ay.toDateString()) return 'ayer ' + hora(ts);
    return fecha(ts);
  }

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
      // Campana: amarilla cuando hay algo; con latido cuando falta dar "Enterado"
      '.chatp-hbtn.hay{background:#FBBC04!important;border-color:#FBBC04!important;color:#1B2A4A!important;font-weight:700}',
      '.chatp-hbtn.hay:hover{background:#FDD663!important}',
      '.chatp-hbtn.late{animation:chatpLatido 1.3s ease-in-out infinite}',
      '@keyframes chatpLatido{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(251,188,4,.75)}14%{transform:scale(1.2)}28%{transform:scale(1)}42%{transform:scale(1.13)}70%{transform:scale(1);box-shadow:0 0 0 11px rgba(251,188,4,0)}}',
      '@media (prefers-reduced-motion:reduce){.chatp-hbtn.late{animation:none;box-shadow:0 0 0 3px #fff}}',
      // Botón "✓ Enterado"
      '.chatp-ent{background:#FBBC04;border:1px solid #E8A600;color:#1B2A4A;border-radius:7px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}',
      '.chatp-ent:hover{background:#FDD663}',
      '.chatp-ent:disabled{opacity:.5;cursor:default}',
      '.chatp-ent.sm{padding:2px 9px;font-size:11px}',
      '.chatp-pie .chatp-ent{background:#FBBC04;border-color:#E8A600;color:#1B2A4A;font-weight:700}',
      '.chatp-msg.pendme .chatp-bur{box-shadow:0 0 0 2px #FBBC04;background:#FFFBEA}',
      // Edición
      '.chatp-edtag{background:#EEF1F7;color:#6B7A99;cursor:help}',
      '.chatp-meta .chatp-edbtn{margin-left:auto;border:none;background:none;color:#1a73e8;font-size:11px;cursor:pointer;padding:0 2px}',
      '.chatp-meta .chatp-edbtn:hover{text-decoration:underline}',
      '.chatp-hist{margin-top:6px;border-top:1px dashed #DDE1EA;padding-top:5px;font-size:11.5px;color:#6B7A99}',
      '.chatp-hist div{margin-top:3px;text-decoration:line-through;text-decoration-color:rgba(107,122,153,.5)}',
      '.chatp-hist b{text-decoration:none;display:inline-block}',
      '.chatp-edit textarea{width:100%;min-height:70px;resize:vertical;border:1px solid #1a73e8;border-radius:8px;padding:7px;font:inherit;font-size:13px;margin-top:4px}',
      '.chatp-edit .nota{font-size:10.5px;color:#B06000;margin:4px 0 6px;line-height:1.4}',
      '.chatp-edit .bt{display:flex;gap:6px;justify-content:flex-end}',
      '.chatp-edit .bt button{border-radius:7px;padding:4px 12px;font-size:12px;cursor:pointer;border:1px solid #DDE1EA;background:#fff;color:#1B2A4A}',
      '.chatp-edit .bt .g{background:#1B2A4A;border-color:#1B2A4A;color:#fff;font-weight:700}',
      // Pantalla de pendientes
      '#chatpPend{position:fixed;inset:0;z-index:8995;background:rgba(27,42,74,.72);display:flex;align-items:flex-start;justify-content:center;padding:28px 12px;overflow-y:auto;font-size:13px;color:#1B2A4A}',
      '#chatpPend *{box-sizing:border-box}',
      '#chatpPend .pp{background:#F8F9FC;border-radius:14px;width:min(760px,100%);box-shadow:0 20px 60px rgba(0,0,0,.35);overflow:hidden}',
      '#chatpPend .ph{background:#FBBC04;padding:16px 20px;display:flex;gap:12px;align-items:flex-start}',
      '#chatpPend .ph .ic{font-size:30px;line-height:1}',
      '#chatpPend .ph .t{font-size:17px;font-weight:800}',
      '#chatpPend .ph .s{font-size:12.5px;margin-top:3px;line-height:1.45}',
      '#chatpPend .ph .x{margin-left:auto;background:rgba(27,42,74,.12);border:none;border-radius:7px;padding:5px 11px;cursor:pointer;font-size:12px;font-weight:700;color:#1B2A4A}',
      '#chatpPend .pl{padding:14px 16px;max-height:calc(100vh - 230px);overflow-y:auto}',
      '#chatpPend .pc{background:#fff;border:1px solid #DDE1EA;border-left:5px solid #1a73e8;border-radius:10px;padding:11px 13px;margin-bottom:10px;transition:opacity .3s,transform .3s}',
      '#chatpPend .pc.alerta{border-left-color:#C0391B}',
      '#chatpPend .pc.venc{border-left-color:#C0391B;background:#FFF5F4}',
      '#chatpPend .pc.fuera{opacity:0;transform:translateX(30px)}',
      '#chatpPend .pc .m{display:flex;gap:7px;align-items:baseline;flex-wrap:wrap;font-size:11.5px;color:#6B7A99}',
      '#chatpPend .pc .m b.f{color:#1B2A4A;font-size:13.5px}',
      '#chatpPend .pc .tx{font-size:13.5px;line-height:1.5;margin:7px 0 9px;overflow-wrap:anywhere}',
      '#chatpPend .pc .ac{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
      '#chatpPend .pc .ac .ab{background:#fff;border:1px solid #DDE1EA;border-radius:7px;padding:5px 11px;font-size:12px;cursor:pointer;color:#1B2A4A}',
      '#chatpPend .pc .ac .ab:hover{border-color:#1a73e8;color:#1a73e8}',
      '#chatpPend .pc .ac .ent{margin-left:auto}',
      '#chatpPend .venc-b{background:#C0391B;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700}',
      '#chatpPend .pf{background:#fff;border-top:1px solid #DDE1EA;padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}',
      '#chatpPend .pf .cont{margin-left:auto;background:#1B2A4A;color:#fff;border:none;border-radius:8px;padding:9px 18px;font-weight:700;font-size:13px;cursor:pointer}',
      '#chatpPend .pf .cont:disabled{opacity:.35;cursor:not-allowed}',
      '#chatpPend .err{background:#FCE8E6;color:#C0391B;border-radius:8px;padding:8px 12px;margin:0 16px 10px;font-size:12px}',
      '#chatpPend .err a{color:#C0391B;font-weight:700;margin-left:6px;cursor:pointer;text-decoration:underline}',
      // Aviso flotante (lo nuevo que llega a media sesión)
      '#chatpToast{position:fixed;right:18px;bottom:18px;z-index:8996;background:#FBBC04;color:#1B2A4A;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.28);padding:12px 14px;display:flex;gap:10px;align-items:center;max-width:min(380px,92vw);font-size:13px;animation:chatpToastIn .35s ease-out}',
      '#chatpToast .ic{font-size:22px;animation:chatpLatido 1.3s ease-in-out infinite;border-radius:50%}',
      '#chatpToast button{border:none;border-radius:7px;cursor:pointer;font-weight:700;font-size:12px}',
      '#chatpToast .rv{background:#1B2A4A;color:#fff;padding:6px 12px}',
      '#chatpToast .cx{background:transparent;color:#1B2A4A;font-size:16px;padding:2px 6px}',
      '@keyframes chatpToastIn{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}',
      '#chatpCampana .ent-ok{font-size:10.5px;color:#137333;margin-top:3px}',
      '#chatpCampana .rev{margin:8px 12px;width:calc(100% - 24px);background:#FBBC04;border:none;border-radius:8px;padding:8px;font-weight:700;cursor:pointer;color:#1B2A4A;font-size:12.5px}',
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
    var B = document.querySelectorAll('.chatp-hbtn');
    for (var k = 0; k < B.length; k++) { B[k].className = claseCampana(); B[k].title = tituloCampana(); }
  }
  function claseCampana() { return 'tbtn chatp-hbtn' + (totalCampana() ? ' hay' : '') + (S.pendientes.length ? ' late' : ''); }
  function tituloCampana() {
    var p = S.pendientes.length, mc = mantCuenta();
    if (!p && !S.alertasMias.length && mc) return mc + ' mantenimiento' + (mc === 1 ? '' : 's') + ' preventivo' + (mc === 1 ? '' : 's') + ' vencido' + (mc === 1 ? '' : 's') + ' o de esta semana';
    return p ? p + ' pendiente' + (p === 1 ? '' : 's') + ' por dar ✓ Enterado — clic para revisar'
      : (S.alertasMias.length ? S.alertasMias.length + ' alerta' + (S.alertasMias.length === 1 ? '' : 's') + ' abierta' + (S.alertasMias.length === 1 ? '' : 's') + ' para ti (siguen aquí hasta que se resuelvan)' : 'Alertas abiertas para ti y menciones nuevas');
  }

  // ── Botones del encabezado (campana + actividad) ──────
  function headerHtml() {
    css();
    var n = totalCampana();
    return '<button class="' + claseCampana() + '" title="' + esc(tituloCampana()) + '" onclick="ChatPedidos.campana(event)">🔔<span class="chatp-hn">' + (n || '') + '</span></button>' +
      '<button class="tbtn chatp-abtn" title="Actividad reciente de todas las bitácoras" onclick="ChatPedidos.actividad()">💬</button>';
  }
  // Solo la 🔔 (para la barra del celular, dic 2026; la Actividad va en el menú "Más")
  function campanaHtml() {
    css();
    var n = totalCampana();
    return '<button class="' + claseCampana() + '" title="' + esc(tituloCampana()) + '" onclick="ChatPedidos.campana(event)">🔔<span class="chatp-hn">' + (n || '') + '</span></button>';
  }
  function inyectarHeader() {
    var navs = document.querySelectorAll('[id$="NavBtns"]');
    for (var i = 0; i < navs.length; i++) {
      if (!navs[i].querySelector('.chatp-hbtn')) navs[i].insertAdjacentHTML('afterbegin', headerHtml());
    }
    var slots = document.querySelectorAll('.mob-bellslot');
    for (var j = 0; j < slots.length; j++) {
      if (!slots[j].querySelector('.chatp-hbtn')) slots[j].innerHTML = campanaHtml();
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
      S.pendientes = r.pendientes || []; S.hoy = r.hoy || '';
      refrescarBotones();
      revisarPendientes();
      if (document.getElementById('chatpDrawer') && S.hilo) pintarLista();
      if (S.folio && S.hilo && S.porFolio[S.folio] && S.porFolio[S.folio].n !== S.hilo.comentarios.length && !S.enviando) cargarHilo(S.folio, true);
    });
  }

  // ── Panel de la bitácora ──────────────────────────────
  function abrir(folio) {
    if (!cu()) return;
    css(); cerrarCampana();
    folio = String(folio || '').toUpperCase();
    S.folio = folio; S.filtro = 'todo'; S.hilo = null; S.editId = null;
    var back = document.getElementById('chatpBack');
    if (!back) {
      back = document.createElement('div'); back.id = 'chatpBack'; back.onclick = cerrar; document.body.appendChild(back);
      var d = document.createElement('div'); d.id = 'chatpDrawer'; document.body.appendChild(d);
    }
    pintarDrawer();
    cargarHilo(folio, false);
  }
  function cerrar() {
    if (S.editId && document.getElementById('chatpEdTxt') && !window.confirm('Estás editando un mensaje. ¿Cerrar sin guardar?')) return;
    S.folio = null; S.hilo = null; S.editId = null;
    var a = document.getElementById('chatpBack'), b = document.getElementById('chatpDrawer');
    if (a) a.remove(); if (b) b.remove();
  }
  function cargarHilo(folio, silencioso) {
    if (!silencioso) pintarLista();
    return api({ action: 'chat_hilo', folio: folio }).then(function (r) {
      if (S.folio !== folio) return;
      if (!r || !r.ok) { if (!silencioso) pintarLista((r && r.error) || 'No se pudo cargar la bitácora.'); return; }
      S.hilo = r;
      // ya lo leí: quitar "nuevos" (las menciones NO se quitan al leer: solo con "✓ Enterado")
      if (S.porFolio[folio]) S.porFolio[folio].nuevos = 0;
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
    var edAnt = document.getElementById('chatpEdTxt'), edVal = edAnt ? edAnt.value : null, scrollAnt = el.scrollTop;
    var html = '', diaAnt = '';
    C.forEach(function (c) {
      var dia = fecha(c.ts, false);
      if (dia !== diaAnt) { html += '<div class="chatp-dia">' + dia + '</div>'; diaAnt = dia; }
      var T = TIPOS[c.tipo] || TIPOS.nota;
      var res = c.tipo === 'alerta' && c.estatus_alerta === 'resuelta';
      var vis = (c === ultimo || c.tipo === 'alerta') && !c._pend ? vistoPor(c) : [];
      var pm = esPendiente(c.id);
      html += '<div class="chatp-msg' + (c.autor_email === me ? ' mio' : '') + (c.tipo === 'alerta' ? ' alerta' : '') + (res ? ' res' : '') + (c._pend ? ' pend' : '') + (pm ? ' pendme' : '') + '">' +
        '<div class="chatp-av" style="background:' + colArea(c.autor_area) + '" title="' + esc(c.autor_area) + '">' + esc(iniciales(c.autor_nombre)) + '</div>' +
        '<div class="chatp-bur"><div class="chatp-meta"><b>' + esc(c.autor_nombre) + '</b><span>' + esc(c.autor_area) + '</span><span>· ' + String(new Date(c.ts).getHours()).padStart(2, '0') + ':' + String(new Date(c.ts).getMinutes()).padStart(2, '0') + '</span>' +
          (c.tipo !== 'nota' ? '<span class="chatp-tag" style="background:' + T.bg + ';color:' + T.col + '">' + T.ic + ' ' + T.lbl.toUpperCase() + '</span>' : '') +
          (c.urgente ? '<span class="chatp-tag" style="background:#C0391B;color:#fff">URGENTE</span>' : '') +
          (c.etapa ? '<span title="Etapa del pedido cuando se escribió">· ' + esc(c.etapa) + '</span>' : '') +
          (c.editado_ts ? '<span onclick="ChatPedidos._hist(\'' + esc(c.id) + '\')" style="cursor:pointer">' + tagEditado(c.editado_ts, c.editado_por) + '</span>' : '') +
          (puedoEditar(c) && S.editId !== c.id ? '<button class="chatp-edbtn" title="Puedes editarlo hasta ' + esc(fecha(c.ts + HORAS_EDICION * 3600e3)) + '" onclick="ChatPedidos._editar(\'' + esc(c.id) + '\')">✏️ Editar</button>' : '') + '</div>' +
          (S.editId === c.id ? cajaEdicion(c) : '<div class="chatp-txt">' + textoHtml(c.texto) + '</div>') +
          (c.editado_ts && S.verHist[c.id] && c.historial && c.historial.length ? '<div class="chatp-hist"><b>Versiones anteriores:</b>' + c.historial.map(function (v) { return '<div><b>' + esc(v.por || '') + ' · ' + esc(fecha(v.ts)) + ':</b> ' + esc(v.texto) + '</div>'; }).join('') + '<div style="text-decoration:none"><b>Editado por ' + esc(c.editado_por) + ' · ' + esc(fecha(c.editado_ts)) + '</b></div></div>' : '') +
          (pm ? '<div class="chatp-pie" style="margin-top:7px"><span style="color:#B06000;font-weight:700">📌 ' + (pm.kind === 'alerta_vencida' ? 'Alerta vencida: confirma que la sigues viendo' : 'Te mencionaron') + '</span><button class="chatp-ent sm" onclick="ChatPedidos.enterado(\'' + esc(c.id) + '\',this)">✓ Enterado</button></div>' : '') +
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
    var ed = document.getElementById('chatpEdTxt');
    if (ed) { if (edVal !== null) ed.value = edVal; el.scrollTop = scrollAnt; }
    else el.scrollTop = S.mantenerScroll ? scrollAnt : el.scrollHeight;
    S.mantenerScroll = false;
  }
  // ── Editar (autor o Dirección, primeras 24 h) ─────────
  function cajaEdicion(c) {
    var men = (c.menciones_usuarios || []).length + (c.menciones_areas || []).length;
    return '<div class="chatp-edit"><textarea id="chatpEdTxt" maxlength="' + MAX_TEXTO + '">' + esc(c.texto) + '</textarea>' +
      '<div class="nota">' + (men ? '⚠ Al guardar, los mencionados tendrán que volver a dar ✓ Enterado. ' : '') + 'El texto anterior queda guardado y el mensaje se marca como editado.' + (c.urgente ? ' No se vuelve a mandar el correo urgente.' : '') + ' Escribe las @menciones completas (ej. @Producción).</div>' +
      '<div class="bt"><button onclick="ChatPedidos._editarCancelar()">Cancelar</button><button class="g" id="chatpEdOk" onclick="ChatPedidos._editarGuardar()">' + (S.editando ? 'Guardando…' : 'Guardar cambios') + '</button></div></div>';
  }
  function comentarioDe(id) { var L = S.hilo ? S.hilo.comentarios : []; for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i]; return null; }
  function editar(id) {
    var c = comentarioDe(id); if (!c) return;
    if (!puedoEditar(c)) { alerta('Ya no se puede editar: solo el autor o Dirección, y solo durante las primeras ' + HORAS_EDICION + ' h.'); return; }
    S.editId = id; S.mantenerScroll = true; pintarLista();
    var t = document.getElementById('chatpEdTxt'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }
  document.addEventListener('keydown', function (ev) {
    if (ev.target && ev.target.id === 'chatpEdTxt') {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); editarGuardar(); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); editarCancelar(); }
    }
  }, true);
  function editarCancelar() { S.editId = null; S.mantenerScroll = true; pintarLista(); }
  function editarGuardar() {
    if (S.editando) return;
    var c = comentarioDe(S.editId); var t = document.getElementById('chatpEdTxt'); if (!c || !t) return;
    var texto = t.value.trim();
    if (!texto) { alerta('El mensaje no puede quedar vacío.'); return; }
    if (texto === c.texto) { editarCancelar(); return; }
    var men = detectarMenciones(texto);
    if (men.todos && !S.puedeTodos) { alerta('@todos solo lo puede usar Dirección.'); return; }
    if (men.todos && c.tipo === 'alerta') { alerta('@todos no se puede usar en alertas: una alerta necesita un responsable específico (persona o área).'); return; }
    if (c.tipo === 'alerta' && !men.usuarios.length && !men.areas.length) { alerta('Una alerta necesita responsable: deja al menos una mención con @ a la persona o al área.'); return; }
    S.editando = true; var b = document.getElementById('chatpEdOk'); if (b) { b.disabled = true; b.textContent = 'Guardando…'; }
    var folio = S.folio;
    api({ action: 'chat_editar', id: c.id, data: JSON.stringify({ texto: texto, menciones_usuarios: men.usuarios, menciones_areas: men.areas, menciona_todos: men.todos }) }).then(function (r) {
      S.editando = false;
      if (!r || !r.ok) { var b2 = document.getElementById('chatpEdOk'); if (b2) { b2.disabled = false; b2.textContent = 'Guardar cambios'; } alerta('No se guardó la edición: ' + ((r && r.error) || 'error desconocido') + '. Tu texto sigue en el cuadro.'); return; }
      S.editId = null; S.mantenerScroll = true;
      if (S.folio === folio) cargarHilo(folio, true);
      cargarResumen();
    });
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
      '<div style="font-size:12px;line-height:1.35">' + (a.editado_ts ? tagEditado(a.editado_ts) + ' ' : '') + esc(a.texto) + '</div>' +
      (verResp ? '<div style="font-size:10.5px;margin-top:3px;color:#6B7A99;line-height:1.5">' + detalleAcuses(a) + '</div>'
        : (esPendiente(a.id) ? '<div style="margin-top:5px"><button class="chatp-ent sm" data-ent="' + esc(a.id) + '">✓ Enterado</button>' + (a.vencida ? ' <span style="font-size:10.5px;color:#C0391B">vencida: se pide una vez al día</span>' : '') + '</div>'
          : (a.acusesN ? '<div class="ent-ok">✓ Diste Enterado ' + (a.acusesN > 1 ? a.acusesN + ' veces · última ' : '') + esc(cuando(a.ultAcuse)) + ' · sigue abierta</div>' : ''))) + '</div>';
  }
  // Para Dirección: quién de los responsables dio Enterado, cuántas veces y cuándo
  function detalleAcuses(a) {
    var L = a.acuses || [];
    if (!L.length) return '<span style="color:#C0391B">sin responsables registrados</span>';
    return L.map(function (x) {
      var nom = esc(String(x.nombre).split(' ')[0]);
      if (x.n) return '<span style="color:#137333">✓ ' + nom + ' (' + x.n + '× · últ. ' + esc(cuando(x.ult)) + ')</span>' + (a.vencida && !x.hoy ? ' <span style="color:#B06000">hoy no</span>' : '');
      if (x.enterado) return '<span style="color:#137333">✓ ' + nom + ' (la leyó)</span>';
      return '<span style="color:#C0391B;font-weight:600">✗ ' + nom + ' sin Enterado</span>';
    }).join(' · ');
  }
  function campana(ev) {
    if (ev) ev.stopPropagation();
    var ya = document.getElementById('chatpCampana');
    if (ya) { cerrarCampana(); return; }
    css();
    var b = ev && ev.currentTarget ? ev.currentTarget.getBoundingClientRect() : { bottom: 60, right: window.innerWidth - 20 };
    var d = document.createElement('div'); d.id = 'chatpCampana';
    d.style.top = (b.bottom + 6) + 'px';
    // dic 2026: nunca salirse de la pantalla. En celular la 🔔 no está en la orilla (a su derecha
    // quedan + y ⋯): se limita el ancho a la pantalla y se recorre para que quepa completa.
    var ancho = Math.min(S.esDireccion ? 460 : 380, window.innerWidth - 16);
    var der = Math.max(8, window.innerWidth - b.right);
    if (window.innerWidth - der - ancho < 8) der = Math.max(8, window.innerWidth - ancho - 8);
    d.style.width = ancho + 'px';
    d.style.right = der + 'px';
    var M = S.menciones, AM = S.alertasMias, AT = S.alertasTodas;
    var sec = function (t, extra) { return '<div class="h" style="background:#F8F9FC">' + t + '<span style="margin-left:auto;font-weight:400;color:#6B7A99;font-size:11px">' + extra + '</span></div>'; };
    var html = '';
    if (S.pendientes.length) html += '<button class="rev" data-rev="1">📌 Revisar mis ' + S.pendientes.length + ' pendiente' + (S.pendientes.length === 1 ? '' : 's') + ' uno por uno</button>';
    html += mantSeccion(sec);
    html += sec('🔴 Alertas abiertas para ti', AM.length + ' — siguen aquí hasta que se resuelvan');
    html += AM.length ? AM.map(function (a) { return itemAlerta(a, false); }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">Ninguna. 👌</div>';
    html += sec('💬 Menciones', M.length + ' sin Enterado');
    html += M.length ? M.map(function (m) {
      var o = pedidoDe(m.folio);
      return '<div class="it" data-folio="' + esc(m.folio) + '"><div style="display:flex;gap:6px;align-items:baseline"><b>' + esc(m.folio) + '</b><span style="color:#6B7A99;font-size:11px">' + esc(o ? (o.client || '') : '') + '</span><span style="margin-left:auto;color:#6B7A99;font-size:10.5px">' + hace(m.ts) + '</span></div>' +
        '<div style="font-size:11.5px;color:#6B7A99;margin:2px 0">' + (m.urgente ? '<b style="color:#C0391B">URGENTE · </b>' : '') + (TIPOS[m.tipo] || TIPOS.nota).ic + ' ' + esc(m.autor) + ' (' + esc(m.area) + ')</div>' +
        '<div style="font-size:12px;line-height:1.35">' + (m.editado_ts ? tagEditado(m.editado_ts) + ' ' : '') + esc(m.texto.slice(0, 200)) + '</div>' +
        '<div style="margin-top:5px"><button class="chatp-ent sm" data-ent="' + esc(m.id) + '">✓ Enterado</button></div></div>';
    }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">Sin menciones pendientes.</div>';
    if (S.esDireccion) {
      var venc = AT.filter(function (a) { return a.vencida; }).length;
      html += sec('📋 Todas las alertas abiertas (Dirección)', AT.length + (venc ? ' · <b style="color:#C0391B">' + venc + ' con más de ' + S.diasRojo + ' días</b>' : ''));
      html += AT.length ? AT.map(function (a) { return itemAlerta(a, true); }).join('') : '<div style="padding:12px;color:#6B7A99;text-align:center">No hay alertas abiertas. 👌</div>';
    }
    d.innerHTML = html;
    d.addEventListener('click', function (e2) {
      e2.stopPropagation();
      var be = e2.target.closest('[data-ent]');
      if (be) { enterado(be.getAttribute('data-ent'), be); return; }
      if (e2.target.closest('[data-rev]')) { cerrarCampana(); mostrarPendientes(false); return; }
      if (e2.target.closest('[data-mant]')) { cerrarCampana(); window.open('mantenimiento.html?f=atencion', '_blank'); return; }
      var it = e2.target.closest('.it'); if (it) abrir(it.getAttribute('data-folio'));
    });
    document.body.appendChild(d);
    setTimeout(function () { document.addEventListener('click', cerrarCampana, { once: true }); }, 0);
  }
  function cerrarCampana() { var d = document.getElementById('chatpCampana'); if (d) d.remove(); }

  // ── "✓ Enterado" ──────────────────────────────────────
  // Lo registra el servidor (hoja AcusesChat). Hasta que no hay Enterado, la mención sigue en la campana.
  function enterado(ids, boton) {
    if (typeof ids === 'string') ids = [ids];
    ids = ids.filter(function (id) { return id && !S.pend.enviando[id]; });
    if (!ids.length) return Promise.resolve();
    ids.forEach(function (id) { S.pend.enviando[id] = true; });
    if (boton && boton.tagName) { boton.disabled = true; boton.textContent = 'Registrando…'; }
    return api({ action: 'chat_enterado', ids: ids.join(',') }).then(function (r) {
      ids.forEach(function (id) { delete S.pend.enviando[id]; });
      if (!r || !r.ok) {
        S.pend.error = (r && r.error) || 'No se pudo registrar.';
        if (boton && boton.tagName) { boton.disabled = false; boton.textContent = '✓ Enterado'; }
        if (S.pend.abierto) pintarPendientes(); else alerta('No se registró el Enterado: ' + S.pend.error);
        return;
      }
      S.pend.error = '';
      var listos = r.registrados || [];
      // quitar de inmediato (sin esperar al siguiente resumen)
      S.pendientes = S.pendientes.filter(function (p) { return listos.indexOf(p.id) < 0; });
      S.menciones = S.menciones.filter(function (m) { return listos.indexOf(m.id) < 0; });
      S.alertasMias.forEach(function (a) { if (listos.indexOf(a.id) >= 0) { a.enterado = true; a.enteradoHoy = true; a.acusesN = (a.acusesN || 0) + 1; a.ultAcuse = r.ts; } });
      (r.omitidos || []).forEach(function (o) { S.pendientes = S.pendientes.filter(function (p) { return p.id !== o.id; }); });
      refrescarBotones();
      if (S.pend.abierto) quitarTarjetas(listos.concat((r.omitidos || []).map(function (o) { return o.id; })));
      if (boton && boton.tagName && boton.closest && boton.closest('#chatpCampana')) {
        // en la campana: la mención se va; la alerta se queda (sigue abierta) con su palomita
        var it = boton.closest('.it'), esMen = it && !S.alertasMias.some(function (a) { return a.id === ids[0]; });
        if (esMen && it) it.remove(); else boton.outerHTML = '<div class="ent-ok">✓ Enterado registrado · sigue abierta hasta que se resuelva</div>';
      }
      if (document.getElementById('chatpDrawer') && S.hilo) pintarLista();
      actualizarToast();
      setTimeout(cargarResumen, 400);
    });
  }

  // ── Pantalla de pendientes ────────────────────────────
  // obligatorio=true: al entrar al Board (y una vez al día por cada alerta vencida).
  //   No tiene botón de cerrar: "Continuar al Board" se habilita al dar Enterado a todo.
  // obligatorio=false: abierta a mano (campana o aviso flotante); se puede cerrar.
  function mostrarPendientes(obligatorio) {
    if (!cu() || !S.pendientes.length) return;
    css(); cerrarCampana(); quitarToast();
    S.pend.abierto = true;
    S.pend.obligatorio = !!(obligatorio || S.pend.obligatorio);
    S.pendientes.forEach(function (p) { S.vistos[clavePend(p)] = true; });
    var w = document.getElementById('chatpPend');
    if (!w) { w = document.createElement('div'); w.id = 'chatpPend'; document.body.appendChild(w); w.addEventListener('click', clicPendientes); }
    pintarPendientes();
  }
  function tarjetaPend(p) {
    var o = pedidoDe(p.folio), T = TIPOS[p.tipo] || TIPOS.nota;
    var venc = p.kind === 'alerta_vencida', esAl = p.tipo === 'alerta';
    var puedeRes = esAl; // a la pantalla solo llegan alertas donde me mencionaron → puedo resolverla (el servidor lo vuelve a validar)
    return '<div class="pc' + (esAl ? ' alerta' : '') + (venc ? ' venc' : '') + '" data-pid="' + esc(p.id) + '">' +
      '<div class="m"><b class="f">' + esc(p.folio) + '</b><span>' + esc(o ? (o.tipo === 'stk' ? 'Almacén (STK)' : (o.client || '')) : '') + (o && o.desc ? ' · ' + esc(o.desc) : '') + '</span>' +
        '<span class="chatp-tag" style="background:' + T.bg + ';color:' + T.col + '">' + T.ic + ' ' + T.lbl.toUpperCase() + '</span>' +
        (p.urgente ? '<span class="chatp-tag" style="background:#C0391B;color:#fff">URGENTE</span>' : '') +
        tagEditado(p.editado_ts) +
        (venc ? '<span class="venc-b">⚠ ' + p.dias + ' días abierta</span>' : '') +
        '<span style="margin-left:auto">' + esc(p.autor) + ' · ' + esc(p.area) + ' · ' + esc(cuando(p.ts)) + '</span></div>' +
      '<div class="tx">' + textoHtml(p.texto) + (p.cortado ? ' <i style="color:#6B7A99">… (sigue en la bitácora)</i>' : '') + '</div>' +
      (venc ? '<div style="font-size:11.5px;color:#C0391B;margin:-3px 0 8px">Sigue sin resolverse. Ya diste Enterado ' + p.acusesN + ' ' + (p.acusesN === 1 ? 'vez' : 'veces') + (p.ultAcuse ? ' (la última ' + esc(cuando(p.ultAcuse)) + ')' : '') + '. Se te pide una vez al día hasta que se marque resuelta.</div>' : '') +
      '<div class="ac"><button class="ab" data-abrir="' + esc(p.folio) + '">💬 Abrir bitácora del pedido</button>' +
        (puedeRes ? '<button class="ab" data-resolver="' + esc(p.id) + '" title="Solo si el problema ya quedó atendido">✓ Ya quedó: marcar resuelta</button>' : '') +
        '<button class="chatp-ent ent" data-ent="' + esc(p.id) + '"' + (S.pend.enviando[p.id] ? ' disabled' : '') + '>' + (S.pend.enviando[p.id] ? 'Registrando…' : '✓ Enterado') + '</button></div>' +
    '</div>';
  }
  function pintarPendientes() {
    var w = document.getElementById('chatpPend'); if (!w) return;
    var plAnt = w.querySelector('.pl'), scroll = plAnt ? plAnt.scrollTop : 0;
    var P = S.pendientes, n = P.length;
    var venc = P.filter(function (p) { return p.kind === 'alerta_vencida'; }).length;
    var al = P.filter(function (p) { return p.kind === 'alerta'; }).length;
    var men = n - venc - al;
    var partes = [];
    if (venc) partes.push(venc + ' alerta' + (venc === 1 ? '' : 's') + ' vencida' + (venc === 1 ? '' : 's'));
    if (al) partes.push(al + ' alerta' + (al === 1 ? '' : 's') + ' nueva' + (al === 1 ? '' : 's'));
    if (men) partes.push(men + ' mensaje' + (men === 1 ? '' : 's') + ' donde te mencionaron');
    var yo = cu() || {};
    w.innerHTML = '<div class="pp" role="dialog" aria-modal="true" aria-label="Pendientes de las bitácoras">' +
      '<div class="ph"><div class="ic">🔔</div><div><div class="t">' + (S.pend.obligatorio ? 'Antes de empezar, ' + esc(String(yo.name || '').split(' ')[0] || '') + ': revisa tus pendientes' : 'Tus pendientes de las bitácoras') + '</div>' +
        '<div class="s">' + (n ? 'Tienes <b>' + partes.join(', ') + '</b>. Léelos y da <b>✓ Enterado</b> a cada uno' + (S.pend.obligatorio ? ' para continuar al Board' : '') + '. Las alertas siguen en tu campana hasta que alguien las marque resueltas.' : '¡Listo! Ya no tienes pendientes.') + '</div></div>' +
        (S.pend.obligatorio ? '' : '<button class="x" data-cerrar="1">Cerrar</button>') + '</div>' +
      (S.pend.error ? '<div class="err" style="margin-top:12px">⚠ No se pudo registrar: ' + esc(S.pend.error) + '<a data-reint="1">Reintentar</a>' + (S.pend.obligatorio ? '<a data-saltar="1">Entrar sin registrar (se te volverá a pedir)</a>' : '') + '</div>' : '') +
      '<div class="pl">' + (n ? P.map(tarjetaPend).join('') : '<div class="chatp-vacio" style="padding:30px">✓ Todo revisado. 👌</div>') + '</div>' +
      '<div class="pf"><span style="font-size:12px;color:#6B7A99">' + (n ? 'Te falta' + (n === 1 ? '' : 'n') + ' <b style="color:#1B2A4A">' + n + '</b>' : 'Todo revisado') + '</span>' +
        '<button class="cont" data-cont="1"' + (n && S.pend.obligatorio ? ' disabled title="Da ✓ Enterado a cada pendiente para continuar"' : '') + '>' + (S.pend.obligatorio ? 'Continuar al Board →' : 'Cerrar') + '</button></div>' +
    '</div>';
    var pl = w.querySelector('.pl'); if (pl && scroll) pl.scrollTop = scroll;
  }
  function quitarTarjetas(ids) {
    var w = document.getElementById('chatpPend'); if (!w) return;
    ids.forEach(function (id) { var c = w.querySelector('.pc[data-pid="' + String(id).replace(/"/g, '') + '"]'); if (c) c.classList.add('fuera'); });
    setTimeout(function () {
      if (!document.getElementById('chatpPend')) return;
      if (!S.pendientes.length) { pintarPendientes(); setTimeout(function () { if (!S.pendientes.length) cerrarPendientes(); }, 900); }
      else pintarPendientes();
    }, 320);
  }
  function clicPendientes(ev) {
    var t = ev.target;
    var b;
    if ((b = t.closest('[data-ent]'))) return enterado(b.getAttribute('data-ent'), b);
    if ((b = t.closest('[data-abrir]'))) return abrir(b.getAttribute('data-abrir'));
    if ((b = t.closest('[data-resolver]'))) {
      if (!window.confirm('¿Marcar esta alerta como RESUELTA? Hazlo solo si el problema ya quedó atendido.')) return;
      var id = b.getAttribute('data-resolver');
      b.disabled = true;
      return api({ action: 'chat_resolver', id: id, estado: 'resuelta' }).then(function (r) {
        if (!r || !r.ok) { b.disabled = false; alerta('No se pudo resolver: ' + ((r && r.error) || '')); return; }
        S.pendientes = S.pendientes.filter(function (p) { return p.id !== id; });
        S.alertasMias = S.alertasMias.filter(function (a) { return a.id !== id; });
        refrescarBotones(); quitarTarjetas([id]); cargarResumen();
      });
    }
    if (t.closest('[data-reint]')) { S.pend.error = ''; pintarPendientes(); return cargarResumen(); }
    if (t.closest('[data-saltar]')) { S.pend.error = ''; return cerrarPendientes(); }
    if (t.closest('[data-cerrar]')) return cerrarPendientes();
    if ((b = t.closest('[data-cont]')) && !b.disabled) return cerrarPendientes();
  }
  function cerrarPendientes() {
    S.pend.abierto = false; S.pend.obligatorio = false; S.pend.error = '';
    var w = document.getElementById('chatpPend'); if (w) w.remove();
    actualizarToast();
  }

  // Revisa el resumen recién llegado:
  //   - al entrar (primer resumen de la pestaña): pantalla obligatoria si hay pendientes
  //   - a media sesión: alerta vencida que hoy no ha tenido Enterado → pantalla obligatoria;
  //     cualquier otra cosa nueva → aviso flotante (no interrumpe)
  function revisarPendientes() {
    if (!cu()) return;
    if (S.pend.abierto) { S.pendientes.forEach(function (p) { S.vistos[clavePend(p)] = true; }); pintarPendientes(); return; }
    var nuevos = S.pendientes.filter(function (p) { return !S.vistos[clavePend(p)]; });
    if (!S.primerRevisado) {
      S.primerRevisado = true;
      if (BLOQUEO_ACTIVO && S.pendientes.length) { mostrarPendientes(true); return; }
    } else if (BLOQUEO_ACTIVO && nuevos.some(function (p) { return p.kind === 'alerta_vencida'; })) { mostrarPendientes(true); return; }
    if (nuevos.length) { S.toastN = (S.toastN || 0) + nuevos.length; nuevos.forEach(function (p) { S.vistos[clavePend(p)] = true; }); }
    actualizarToast();
  }
  function actualizarToast() {
    if (S.pend.abierto || !S.pendientes.length || !S.toastN) { quitarToast(); if (!S.pendientes.length) S.toastN = 0; return; }
    css();
    var t = document.getElementById('chatpToast');
    if (!t) {
      t = document.createElement('div'); t.id = 'chatpToast'; document.body.appendChild(t);
      t.addEventListener('click', function (ev) {
        if (ev.target.closest('.cx')) { S.toastN = 0; quitarToast(); return; }
        mostrarPendientes(false);
      });
    }
    var n = S.pendientes.length;
    t.style.cursor = 'pointer';
    t.innerHTML = '<span class="ic">🔔</span><div><b>' + (S.toastN === 1 ? 'Te llegó algo nuevo' : 'Te llegaron ' + S.toastN + ' cosas nuevas') + ' en las bitácoras</b><div style="font-size:11.5px">' + n + ' pendiente' + (n === 1 ? '' : 's') + ' por dar ✓ Enterado</div></div>' +
      '<button class="rv">Revisar</button><button class="cx" title="Ocultar (siguen en la campana)">×</button>';
  }
  function quitarToast() { var t = document.getElementById('chatpToast'); if (t) t.remove(); }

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
          tagEditado(c.editado_ts, c.editado_por) +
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
    S.email = String(cu().email || '').toLowerCase();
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
  // Cerró sesión o entró otro usuario sin recargar: limpiar y volver a empezar (con su pantalla de pendientes)
  function reiniciar() {
    S.editId = null; cerrarPendientes(); quitarToast(); cerrarCampana(); cerrar(); cerrarActividad();
    if (S.pollTimer) clearInterval(S.pollTimer);
    S.iniciado = false; S.primerRevisado = false; S.vistos = {}; S.toastN = 0;
    S.pendientes = []; S.menciones = []; S.alertasMias = []; S.alertasTodas = []; S.porFolio = {}; S.email = '';
  }
  setInterval(function () {
    var yo = cu();
    if (S.iniciado && (!yo || String(yo.email || '').toLowerCase() !== S.email)) reiniciar();
    if (!S.iniciado) arrancar();
  }, 2000);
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
    btn: btn, headerHtml: headerHtml, campanaHtml: campanaHtml,
    abrir: abrir, cerrar: cerrar, enviar: enviar, resolver: resolver,
    recargar: function () { if (S.folio) cargarHilo(S.folio, false); },
    filtro: function (f) { S.filtro = f; pintarFiltros(); pintarLista(); },
    campana: campana, actividad: actividad, cerrarActividad: cerrarActividad,
    refrescar: cargarResumen,
    mantActualizado: function () { try { refrescarBotones(); } catch (e) {} },
    enterado: function (id, b) { return enterado(id, b); },
    pendientes: function () { mostrarPendientes(false); },
    _acElegir: acElegir, _act: act,
    _editar: editar, _editarCancelar: editarCancelar, _editarGuardar: editarGuardar,
    _hist: function (id) { S.verHist[id] = !S.verHist[id]; S.mantenerScroll = true; pintarLista(); }
  };
})();
