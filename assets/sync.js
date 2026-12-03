/* שיתוף חי לכל האתר: התחברות אחת (חשבון משותף, רק סיסמה), צ'יפ סטטוס בתפריט העליון, ושם לכל מחשב.
   העמודים מחכים ל-SYNC.ready: מקבלים את מסד הנתונים כשמחוברים, או null כשעובדים מקומית.
   בלי מפתח (window.IVPOLE_SYNC) הכול נשאר מקומי, כמו קודם. */
(function () {
  'use strict';
  var CFG = window.IVPOLE_SYNC || {};
  var FB = CFG.firebase || {};
  var HAS = !!(FB.apiKey && !/^__/.test(FB.apiKey) && FB.databaseURL);
  var AUTH_DAYS = 30, LS_NAME = 'iv-workspace-name', LS_COLOR = 'iv-workspace-color', SS_LOCAL = 'ivpole.web.local.v1', LS_TRY = 'ivpole.web.authtry.v1';
  var COLORS = ['#2f5fae', '#a3478f', '#2f8a7a', '#b8612a', '#6a55b5', '#3f7d2f'];
  var EMBED = window.self !== window.top;

  var S = {
    cfg: HAS, state: 'local', connected: false, db: null,
    ready: null, onState: onState, me: me, setName: setName, denied: denied,
    tabId: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  };
  var listeners = [], resolveReady;
  S.ready = new Promise(function (r) { resolveReady = r; });
  window.SYNC = S;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function me() {
    var c = ls(LS_COLOR);
    if (!c) { c = COLORS[Math.floor(Math.random() * COLORS.length)]; ls(LS_COLOR, c); }
    return { name: (ls(LS_NAME) || '').trim(), color: c };
  }
  function setName(n) { ls(LS_NAME, String(n || '').trim().slice(0, 30)); render(); emit(); }
  function onState(fn) { listeners.push(fn); fn(S.state); }
  function emit() { listeners.forEach(function (fn) { try { fn(S.state); } catch (e) {} }); }
  function setState(st) { if (S.state === st) return; S.state = st; render(); emit(); }
  function denied() { setState('denied'); }

  /* ---------- צ'יפ בתפריט העליון ---------- */
  var chip = null, pop = null;
  function label() {
    if (S.state === 'live') return S.connected ? 'משותף' + (me().name ? ' · ' + me().name : '') : 'לא מחובר · יסתנכרן אחר כך';
    if (S.state === 'connecting') return 'מתחבר…';
    if (S.state === 'denied') return 'אין גישה · מקומי';
    return 'מקומי · התחברות';
  }
  function render() {
    if (!chip) return;
    chip.hidden = !HAS;
    chip.className = 'sync-chip ' + (S.state === 'live' ? (S.connected ? 'on' : 'off') : S.state === 'denied' ? 'bad' : '');
    chip.lastChild.textContent = label();
    chip.title = S.state === 'live' ? 'השינויים משותפים בזמן אמת' : 'התחברות כדי לעבוד יחד בזמן אמת';
  }
  function mountChip() {
    var host = document.querySelector('.topbar-in');
    if (!host || chip) return;
    chip = document.createElement('button');
    chip.type = 'button'; chip.id = 'syncChip';
    chip.innerHTML = '<i></i><span></span>';
    host.appendChild(chip);
    chip.onclick = function (e) { e.stopPropagation(); if (S.state === 'live') togglePop(); else openAuth(); };
    render();
  }

  /* כשמחוברים: שם המחשב הזה (מופיע אצל האחרים) והתנתקות */
  function togglePop() {
    if (pop) { pop.remove(); pop = null; return; }
    pop = document.createElement('div');
    pop.className = 'sync-pop';
    pop.innerHTML = '<label>השם שלך<input type="text" id="syncName" maxlength="30" placeholder="למשל נועה"></label>' +
      '<p>מופיע אצל האחרים כשאת מזיזה משהו.</p><button type="button" class="btn" id="syncOut">התנתקות מהמחשב הזה</button>';
    document.body.appendChild(pop);
    var r = chip.getBoundingClientRect();
    pop.style.top = (r.bottom + 8) + 'px'; pop.style.left = Math.max(8, r.left) + 'px';
    var inp = pop.querySelector('#syncName');
    inp.value = me().name;
    inp.addEventListener('change', function () { setName(inp.value); });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    pop.querySelector('#syncOut').onclick = function () { window.firebase.auth().signOut(); };
  }
  document.addEventListener('click', function () { if (pop) { pop.remove(); pop = null; } });

  /* ---------- חלון התחברות ---------- */
  var modal = null;
  function openAuth() {
    if (!HAS || !window.firebase || !window.firebase.auth) return;
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'sync-modal';
      modal.innerHTML = '<form class="sync-box" id="syncForm">' +
        '<h3>עבודה משותפת</h3><p>מתחברים פעם אחת, וכל האתר (הסטודיו והלוחות) מתעדכן בזמן אמת אצל כולן. המחשב נשאר מחובר 30 יום.</p>' +
        '<label>השם שלך<input type="text" id="syncAuthName" maxlength="30" placeholder="למשל נועה"></label>' +
        '<label>סיסמה<input type="password" id="syncPw" autocomplete="current-password"></label>' +
        '<p class="sync-msg" id="syncMsg"></p>' +
        '<div class="sync-row"><button type="submit" class="btn dark" id="syncGo">התחברות</button>' +
        '<button type="button" class="btn" id="syncLocal">עבודה מקומית</button></div></form>';
      document.body.appendChild(modal);
      modal.querySelector('#syncLocal').onclick = function () { try { sessionStorage.setItem(SS_LOCAL, '1'); } catch (e) {} modal.hidden = true; };
      modal.querySelector('#syncForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var pw = modal.querySelector('#syncPw').value;
        setName(modal.querySelector('#syncAuthName').value);
        if (pw) signIn(pw);
      });
    }
    modal.querySelector('#syncAuthName').value = me().name;
    modal.querySelector('#syncMsg').textContent = '';
    modal.hidden = false;
    setTimeout(function () { modal.querySelector(me().name ? '#syncPw' : '#syncAuthName').focus(); }, 30);
  }
  function msg(t) { if (modal) modal.querySelector('#syncMsg').textContent = t; }
  function tries() { try { return JSON.parse(ls(LS_TRY) || '{}') || {}; } catch (e) { return {}; } }
  /* Firebase חוסם בעצמו ניחושים חוזרים בשרת; כאן רק המתנה הולכת וגדלה במחשב הזה */
  function signIn(pw) {
    var t = tries(), now = Date.now(), go = modal.querySelector('#syncGo');
    if (t.until > now) { msg('יותר מדי ניסיונות. לחכות ' + Math.ceil((t.until - now) / 1000) + ' שניות.'); return; }
    go.disabled = true; msg('מתחבר…');
    window.firebase.auth().signInWithEmailAndPassword(CFG.email, pw).then(function () {
      try { localStorage.removeItem(LS_TRY); sessionStorage.removeItem(SS_LOCAL); } catch (e) {}
      modal.hidden = true; modal.querySelector('#syncPw').value = '';
    }, function (e) {
      var code = String((e && e.code) || ''), wrong = /wrong-password|invalid-credential|invalid-login-credentials|invalid-password/.test(code);
      if (code === 'auth/too-many-requests') { msg('יותר מדי ניסיונות. ההתחברות מושהית לזמן מה, אפשר לנסות שוב אחר כך.'); return; }
      if (code === 'auth/network-request-failed') { msg('אין חיבור לאינטרנט. לבדוק ולנסות שוב.'); return; }
      /* the key is limited to certain websites (Google Cloud > Credentials), and this address is not one of them */
      if (/referer|blocked/i.test(code + ' ' + ((e && e.message) || ''))) { msg('המפתח של Firebase לא מאשר את הכתובת ' + location.origin + '. צריך להוסיף אותה להגבלות המפתח ב-Google Cloud, או להתחבר מהאתר המפורסם.'); return; }
      if (!wrong) { msg('ההתחברות נכשלה (' + (code || 'שגיאה לא ידועה') + ').'); return; }
      var n = (t.n || 0) + 1, wait = n >= 3 ? Math.min(300, 5 * Math.pow(2, n - 3)) : 0;
      ls(LS_TRY, JSON.stringify({ n: n, until: wait ? now + wait * 1000 : 0 }));
      msg('סיסמה שגויה.' + (wait ? ' לחכות ' + wait + ' שניות לפני הניסיון הבא.' : ''));
    }).then(function () { go.disabled = false; });
  }

  /* ---------- טעינת Firebase והתחברות ---------- */
  function loadScript(src) {
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function signedInAt(u) {
    return u.getIdTokenResult().then(function (r) { return Date.parse(r.authTime) || 0; }, function () { return Date.parse(u.metadata.lastSignInTime) || 0; });
  }
  var settled = false;
  function settle(db) { if (settled) return; settled = true; resolveReady(db); }

  function start() {
    if (!HAS) { settle(null); return; }
    setState('connecting');
    var base = CFG.sdk || 'https://www.gstatic.com/firebasejs/10.14.1/';
    loadScript(base + 'firebase-app-compat.js').then(function () {
      return Promise.all([loadScript(base + 'firebase-auth-compat.js'), loadScript(base + 'firebase-database-compat.js')]);
    }).then(function () {
      var fb = window.firebase;
      if (!fb.apps.length) fb.initializeApp(FB);
      fb.auth().onAuthStateChanged(function (u) {
        if (!u) {
          if (settled && S.db) { location.reload(); return; }   // signed out elsewhere: start over, local
          setState('local'); settle(null);
          var skip = false; try { skip = !!sessionStorage.getItem(SS_LOCAL); } catch (e) {}
          if (!skip && !EMBED) openAuth();
          return;
        }
        signedInAt(u).then(function (at) {
          if (Date.now() - at > AUTH_DAYS * 864e5) { fb.auth().signOut(); return; }
          if (settled && !S.db) { location.reload(); return; }   // signed in from another tab: reload to join
          if (S.db) return;
          S.db = fb.database();
          S.db.ref('.info/connected').on('value', function (s) { S.connected = !!s.val(); render(); emit(); });
          setState('live'); settle(S.db);
        });
      });
    }).catch(function () { setState('local'); settle(null); });
  }

  document.addEventListener('DOMContentLoaded', function () { mountChip(); start(); });
})();
