// ─── INIT ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initLogin();
  aplicarLinkRRLL();
  document.getElementById('btnLogout').addEventListener('click', cerrarSesion);
  ssoDesdeRRLL();   // ingreso directo si viene con pase del Sistema RR.LL
});

// ── SSO desde el Sistema RR.LL: pase de un solo uso en la dirección ──
// #sso=<pase>.<firma> válido y vigente (90 s) → entra directo sin login.
// El pase se borra de la barra al instante: la URL copiada lleva al login.
async function ssoDesdeRRLL() {
  try {
    /* _SSO_SOLO_SERVIDOR_V1 (10-nov-2026): solo vale el pase firmado por el SERVIDOR (sso2). El pase antiguo (#sso=)
       se firmaba con un secreto visible en el navegador: cualquiera podia fabricar un pase a nombre de otro usuario.
       Sin pase valido se muestra el login de siempre (misma clave del Sistema RR.LL.). */
    const m2 = location.hash.match(/[#&]sso2=([A-Za-z0-9_\-\.]+)/);
    if (/[#&]sso2?=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);  // borrar el pase
    if (!m2) return;
    let jv = null;
    try {
      const ctl0 = new AbortController(); const t0 = setTimeout(() => ctl0.abort(), 8000);
      const r0 = await fetch('https://exdjzbfinppzatjyimxn.supabase.co/functions/v1/api/auth/sso?forceFunctionRegion=sa-east-1', {   /* _SUPABASE_DIRECTO_V1 (14-nov-2026): antes la direccion de Azure, que reescribia rl-edge.js */ method: 'POST', signal: ctl0.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: 'verificar', pase: m2[1] }) });
      clearTimeout(t0); jv = await r0.json();
    } catch (e0) { console.warn('[SSO] el servidor no respondio; se muestra el login', e0 && e0.name); }
    if (!jv || !jv.success || !jv.user || !jv.user.usuario) return;          // pase invalido o vencido
    const d = { u: jv.user.usuario, n: jv.user.nombre || '' };
    const u = String(d.u).toLowerCase();
    let found = USUARIOS.find(x => x.usuario === u);
    if (!found) {
      // ¿Cuenta de supervisor registrada en la nube?
      /* _ETI_SIN_FIRESTORE_P1 (06-dic-2026): la cuenta se busca en Supabase con la sesion que acaba de dar el servidor (solo la
         propia, sin clave). Antes esta busqueda corria SIN sesion y por eso iba siempre a Firestore. Si Supabase no responde, se
         busca como antes (y queda anotado). Volver a lo anterior: localStorage.eti_cuenta_fuente = 'firestore' */
      let cuentas = null;
      try {
        if (jv.token && localStorage.getItem('eti_cuenta_fuente') !== 'firestore') {
          const ctlC = new AbortController(); const tC = setTimeout(() => ctlC.abort(), 8000);
          const rC = await fetch('https://exdjzbfinppzatjyimxn.supabase.co/functions/v1/api/eti/consultar?forceFunctionRegion=sa-east-1', { method: 'POST', signal: ctlC.signal,
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jv.token }, body: JSON.stringify({ col: COL_USERS, propio: true }) });
          clearTimeout(tC); const jC = await rC.json().catch(() => ({}));
          if (rC.ok && jC.success && Array.isArray(jC.docs)) cuentas = jC.docs.map(x => ({ id: x.id, ...(x.datos || {}) }));
        }
      } catch (eC) { console.warn('[SSO] cuenta en Supabase no respondio; se busca como antes', eC && eC.name); }
      try {
        if (!cuentas) { const snap = await getDocs(collection(db, COL_USERS)); cuentas = snap.docs.map(x => ({ id: x.id, ...x.data() })); }
        const c = cuentas
          .find(x => String(x.usuario || '').toLowerCase() === u && x.estado !== 'inactivo');
        if (c) found = { usuario: c.usuario, nombre: c.supervisorNombre, rol: 'supervisor' };
      } catch (e) {}
    }
    /* _SSO_ALTA_V1 (20-set-2026): pase firmado y vigente pero usuario sin ficha aqui.
       Antes se quedaba en el login (y su clave del RR.LL no sirve en este sistema).
       Ahora entra como supervisor con el nombre que trae el pase. */
    if (!found && d.n) found = { usuario: u, nombre: String(d.n), rol: 'supervisor', alta_sso: true };
    /* _ETI_PERMISO_V1 (14-oct-2026): si el administrador le dio "Capacitaciones ETI (programar)"
       en Acceso a Modulos del Sistema RR.LL, entra con el rol del EQUIPO ('usuario'): programar,
       reprogramar, registrar y ver estadisticas. Lo exclusivo del administrador (usuarios, borrar
       registros, eliminar supervisores) sigue solo para el admin. El permiso lo confirma el
       SERVIDOR (pase sso2 firmado en Azure); si no responde, entra como siempre. */
    if (found && found.rol === 'supervisor' && jv.user.etiProg === true) {   /* el permiso ya viene confirmado por el servidor */
      found = { usuario: u, nombre: found.nombre || String(d.n || u), rol: 'usuario', permisoRRLL: true };
      console.log('[_ETI_PERMISO_V1] ' + u + ' entra con permiso de programar (Acceso a Modulos)');
    }
    /* _ETI_ELIM_V1 (27-oct-2026): el administrador guarda una sesion de Azure (con el pase sso2 del RR.LL.)
       para poder consultar que usuarios fueron eliminados en Gestion de Usuarios. No bloquea el ingreso. */
    if (found && jv.token) { try { sessionStorage.setItem('eti_rl_token', jv.token); } catch (e) {} }   /* _ETI_SUPABASE_V3: el token se guarda para TODOS (antes solo admin): con el se leen/guardan los datos en Supabase */
    if (found) entrarConUsuario(found);
    else console.warn('[SSO] pase valido pero sin usuario registrado:', u);
  } catch (e) {}
}

// ─── LOGIN ────────────────────────────────────────────────────
function initLogin() {
  document.getElementById('btnLogin').addEventListener('click', intentarLogin);
  document.getElementById('loginPass').addEventListener('keypress', e => { if(e.key==='Enter') intentarLogin(); });
  document.getElementById('loginUser').addEventListener('keypress', e => { if(e.key==='Enter') document.getElementById('loginPass').focus(); });
}

async function intentarLogin() {
  const user = document.getElementById('loginUser').value.trim().toLowerCase();
  const pass = document.getElementById('loginPass').value;
  const errDiv = document.getElementById('loginError');
  /* _LOGIN_COMUN_V1 (18-oct): la contraseña es la MISMA del Sistema RR.LL. Se valida igual que allá
     (Azure y, si Azure no responde, Google). Ya no hay listas locales de respaldo
     (_SIN_HUELLAS_V1, 10-nov-2026). */
  const errTxt = (m) => { errDiv.innerHTML = '<svg class="ico sm"><use href="#i-alert"/></svg> ' + String(m).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); errDiv.style.display = 'flex'; };
  if (!user || !pass) { errTxt('Ingresa tu usuario y contraseña.'); return; }
  const btnL = document.getElementById('btnLogin'); const txtL = btnL ? btnL.innerHTML : '';
  let rc = null;
  if (window.rlLoginComun) {
    if (btnL) { btnL.disabled = true; btnL.textContent = 'Verificando…'; }
    try { rc = await window.rlLoginComun(user, pass); } catch (e) { rc = null; }
    if (btnL) { btnL.disabled = false; btnL.innerHTML = txtL; }
  }
  if (rc && rc.ok) {
    if (rc.token) { try { sessionStorage.setItem('eti_rl_token', rc.token); } catch (e) {} }   /* _ETI_SUPABASE_V3 */
    const su = rc.user || {}, uu = String(su.usuario || user).toLowerCase().trim();
    const loc = USUARIOS.find(x => x.usuario === uu);
    const fnd = { usuario: uu, nombre: (loc && loc.nombre) || su.nombre || uu, rol: (loc && loc.rol === 'admin') ? 'admin' : 'supervisor' };
    errDiv.style.display = 'none';
    if (fnd.rol !== 'admin') { mostrarAvisoIngresoRRLL(); return; }
    entrarConUsuario(fnd);
    return;
  }
  if (rc && !rc.sinServidor) {
    errTxt(rc.bloqueado ? (rc.error || 'Usuario bloqueado temporalmente. Comunícate con el administrador del sistema, Joel Timoteo.')
      : 'Usuario o contraseña incorrectos (es la misma del Sistema RR.LL.).' + (typeof rc.intentosRestantes === 'number' && rc.intentosRestantes > 0 ? ' Te quedan ' + rc.intentosRestantes + ' intento(s).' : ''));
    document.getElementById('loginPass').value = '';
    return;
  }
  /* _SIN_HUELLAS_V1 (10-nov-2026): se retiro la comparacion local de huellas (lista USUARIOS y cuentas de la nube).
     La clave SOLO la valida el servidor (misma del Sistema RR.LL.). Si ningun servidor responde no se entra por aqui:
     el ingreso es con el pase del Sistema RR.LL. */
  errTxt('No hay conexión con el servidor en este momento. Ingresa desde el Sistema RR.LL. o intenta de nuevo en unos segundos.');
  document.getElementById('loginPass').value = '';
}

function mostrarAvisoIngresoRRLL() {
  let ov = document.getElementById('avisoSSO');
  if (ov) { ov.style.display = 'flex'; return; }
  ov = document.createElement('div');
  ov.id = 'avisoSSO';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(10,20,40,.75);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  ov.innerHTML = '<div style="background:#fff;border-radius:16px;max-width:420px;text-align:center;padding:30px 26px;box-shadow:0 20px 60px rgba(0,0,0,.45)">' +
    '<div style="font-size:44px">🔐</div>' +
    '<div style="font-size:17px;font-weight:800;color:#0a2463;margin-top:8px">El ingreso ahora es desde el Sistema RR.LL</div>' +
    '<div style="font-size:13.5px;color:#475569;margin-top:10px;line-height:1.55">Por seguridad, entra al <b>Sistema de Relaciones Laborales</b> con tu usuario y contraseña de siempre, y haz clic en la tarjeta del <b>Sistema ETI</b>: entrarás directo, sin volver a escribir tu clave.</div>' +
    '<button onclick="window.location.href=\'' + (URL_SISTEMA_RRLL || 'https://sistemarrll.com/sistema-rl-verfrut/index.html') + '\'" style="margin-top:18px;background:#0a2463;color:#fff;border:none;border-radius:10px;padding:12px 24px;font-weight:800;font-size:14px;cursor:pointer">🏢 Ir al Sistema RR.LL</button>' +
    '<div style="margin-top:10px;font-size:12px;color:#94a3b8;cursor:pointer" onclick="document.getElementById(\'avisoSSO\').remove()">cerrar</div></div>';
  document.body.appendChild(ov);
}

// Arranque de sesión (lo usa el login normal y el ingreso directo SSO desde RR.LL)
function entrarConUsuario(found) {
  usuarioActual = found;
  resumenMostrado = false;
  avisoSupMostrado = false;
  dataRegsCargada = false;
  dataProgCargada = false;
  document.getElementById('loginPage').style.display='none';
  document.getElementById('appPage').style.display='block';
  pintarUsuarioUI(found);
  const btnClear=document.getElementById('btnClearAll');
  if(btnClear) btnClear.style.display=found.rol==='admin'?'inline-flex':'none';
  actualizarHeaderFecha();
  if(!uiInicializada) {
    initTabs();
    initForm();
    initFiltros();
    initBotones();
    initProgramacion();
    initNotificaciones();
    initPanelSupervisor();
    initUsuariosAdmin();
    uiInicializada = true;
  }
  aplicarRol();
  escucharFirebase();
  escucharSupervisores();
  escucharProgramaciones();
  escucharUsuarios();
  rlPresenciaIniciar();   // presencia + chat (canal compartido con Sistema RR.LL)
  if(found.rol==='admin') migrarCuentasAHuella();
}

// ── MIGRACIÓN DE SEGURIDAD (una sola vez, silenciosa) ──
// Cuando entra el administrador, toda cuenta antigua con contraseña en texto
// plano se convierte a huella cifrada y el texto plano se elimina de la nube.
let _migracionHecha = false;
async function migrarCuentasAHuella() {
  if(_migracionHecha) return;
  _migracionHecha = true;
  try {
    const snap = await getDocs(collection(db, COL_USERS));
    let n = 0;
    for(const d of snap.docs) {
      const c = d.data();
      /* _SIN_CLAVES_ETI_V1 (11-nov-2026): antes aquí se convertía la clave a huella. Ahora los ETI no guardan claves
         (el ingreso se valida en el Sistema RR.LL.): se RETIRAN de la nube la huella y cualquier clave antigua. */
      if(c.password !== undefined || c.password_hash !== undefined) {
        try {
          await _fsUpdateDoc(doc(db, COL_USERS, d.id), {password_hash: deleteField(), password: deleteField()});
          n++;
        } catch(e) { console.warn('limpieza de claves', c.usuario, e); }
      }
    }
    if(n) showToast(`🔐 Seguridad: se retiraron las claves guardadas de ${n} cuenta(s). El ingreso se valida en el Sistema RR.LL.`);
  } catch(e) { console.warn('migración de cuentas:', e); }
}

function iniciales(nombre) {
  return (nombre||'').trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase() || '–';
}

const ROL_LABEL = { admin:'Administrador', usuario:'Equipo RRLL', supervisor:'Supervisor' };

function pintarUsuarioUI(u) {
  const ini = iniciales(u.nombre);
  setText('sfAvatar', ini);
  setText('chipAvatar', ini);
  setText('sfNombre', u.nombre);
  setText('sfRol', ROL_LABEL[u.rol]||u.rol);
  setText('userBadge', u.nombre.split(' ').slice(0,2).join(' '));
  aplicarLinkRRLL();
}

// Muestra los botones "Sistema RR.LL" solo si hay URL configurada
function aplicarLinkRRLL() {
  ['linkRRLL','linkRRLLLogin','linkRRLLTop'].forEach(id => {
    const el = document.getElementById(id);
    if(!el) return;
    if(URL_SISTEMA_RRLL) {
      el.href = URL_SISTEMA_RRLL;
      el.target = '_self';   // volver al Sistema RR.LL en la MISMA pestaña (sin abrir otra página)
      el.style.display = 'inline-flex';
    }
    else el.style.display = 'none';
  });
}

// Muestra u oculta la navegación según el rol del usuario
function aplicarRol() {
  const rol = usuarioActual?.rol || 'usuario';
  document.querySelectorAll('#sideNav [data-role]').forEach(el => {
    const r = el.dataset.role;
    const visible = rol==='supervisor' ? r==='supervisor'
      : (r==='staff' || (r==='admin' && rol==='admin'));
    el.style.display = visible ? '' : 'none';
  });
  const inicial = rol==='supervisor' ? 'mipanel' : 'dashboard';
  const btn = document.querySelector(`.tab-btn[data-tab="${inicial}"]`);
  if(btn) btn.click();
  if(rol==='supervisor') setText('supHeroNombre', 'Hola, '+usuarioActual.nombre.split(' ').slice(0,2).join(' '));
}

function cerrarSesion() {
  rlPresenciaDetener();   // marcar fuera de línea y apagar chat
  if(unsubscribe) { unsubscribe(); unsubscribe=null; }
  if(unsubSups) { unsubSups(); unsubSups=null; }
  if(unsubProg) { unsubProg(); unsubProg=null; }
  if(unsubUsers) { unsubUsers(); unsubUsers=null; }
  usuarioActual=null;
  document.getElementById('appPage').style.display='none';
  document.getElementById('loginPage').style.display='flex';
  document.getElementById('loginUser').value='';
  document.getElementById('loginPass').value='';
}
