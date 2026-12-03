/* לוח חופשי (רפרנסים, הגשות וסקיצות): תמונות ותיבות טקסט על משטח עם הזזה וזום.
   שמירה: תמיד בדפדפן (IndexedDB), וכשמחוברים (SYNC) גם משותף ב-Firebase תחת boards/<id>:
     items/<id>   כל השדות של הפריט בלי התמונה (קטן, כך שהזזה שולחת מעט)
     images/<id>  {img, orig}: התמונה עצמה, נטענת פעם אחת ונשמרת בדפדפן
     view         הזזה וזום משותפים (אלא אם בחרו "תצוגה משלי")
     meta/submissions/<id>  {name, date}: רשימת ההגשות (רק בלוח ההגשות)
   שימוש: IVBoard.mount(element, {id, idb, exportKind, title, submissions}) */
(function () {
  'use strict';
  var GRID = 24, MIN_W = 100, MAX_W = 2400, IMG_MAX = 1400;
  var TEXT_BG = ['', '#f1e4a6', '#cfe0c6', '#c9d9e6', '#efd0cb', '#d6d8d1'];
  var TEXT_INK = ['', '#c5432c', '#3f6b45', '#2f5d8a', '#a86a05', '#666b63'];
  var TEXT_SIZES = [12, 14, 17, 20, 24, 30, 36, 48, 64, 80], DEF_SIZE = 2;
  /* שדות שלא עולים לרשומה המשותפת: התמונה (נשמרת בנפרד) והסימון המקומי "כבר משותף" */
  var LOCAL_ONLY = { img: 1, orig: 1, _sy: 1 };

  function esc(s) { return window.SITE ? SITE.esc(s) : String(s); }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  function today() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ---------- שמירה בדפדפן (IndexedDB) ---------- */
  function makeStore(name) {
    var dbp = null;
    function db() {
      if (!dbp) dbp = new Promise(function (res, rej) {
        var r = indexedDB.open(name, 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('items', { keyPath: 'id' }); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { rej(r.error); };
      });
      return dbp;
    }
    function tx(mode, fn) {
      return db().then(function (d) {
        return new Promise(function (res, rej) {
          var t = d.transaction('items', mode), st = t.objectStore('items'), out = fn(st);
          t.oncomplete = function () { res(out && out.result); };
          t.onerror = function () { rej(t.error); };
        });
      });
    }
    return {
      all: function () { return tx('readonly', function (st) { return st.getAll(); }); },
      put: function (it) { return tx('readwrite', function (st) { st.put(it); }); },
      del: function (id) { return tx('readwrite', function (st) { st.delete(id); }); }
    };
  }

  function markup(o) {
    return '' +
      '<div class="toolbar board-tools">' +
        '<button class="btn dark" data-r="add" type="button">+ תמונה</button>' +
        '<button class="btn" data-r="text" type="button">T תיבת טקסט</button>' +
        '<input data-r="file" type="file" accept="image/*" multiple hidden>' +
        '<span class="seg">' +
          '<button type="button" data-r="zoomOut" title="הקטנה">−</button>' +
          '<button type="button" data-r="zoomReset" title="100%"><span data-r="zoomVal">100%</span></button>' +
          '<button type="button" data-r="zoomIn" title="הגדלה">+</button>' +
        '</span>' +
        '<button class="btn" data-r="fit" type="button">הצגת הכול</button>' +
        '<button class="btn" data-r="own" type="button" aria-pressed="false" hidden title="כשזה דלוק, הזזה וזום כאן לא זזים אצל האחרות, ולהפך">תצוגה משלי</button>' +
        '<span class="count" data-r="count"></span>' +
        '<span class="board-local" data-r="where">נשמר רק בדפדפן הזה</span>' +
        '<button class="btn" data-r="export" type="button">שמירה כקובץ</button>' +
        '<button class="btn" data-r="import" type="button">העלאת קובץ</button>' +
        '<button class="btn" data-r="safety" type="button" title="עותק של מה שהיה בדפדפן הזה לפני השיתוף ושל כל כרטיס שנמחק, לשחזור">עותק ביטחון</button>' +
        '<input data-r="importFile" type="file" accept="image/*,.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg,.avif,.ico,application/json,.json" multiple hidden>' +
      '</div>' +
      (o.submissions ? '<div class="sub-filter" data-r="filter"></div><datalist id="subs-' + o.id + '" data-r="subList"></datalist>' : '') +
      '<div class="board-wrap" data-r="wrap" dir="ltr">' +
        '<div class="board-world" data-r="world"></div>' +
        '<div class="board-who" data-r="who" dir="rtl" hidden></div>' +
        '<div class="board-hint" dir="rtl">גרירה ברקע: הזזת הלוח · גלגלת: זום · לחיצה כפולה: טקסט</div>' +
      '</div>' +
      '<div class="crop-modal" data-r="crop" hidden>' +
        '<div class="crop-box">' +
          '<div class="crop-stage" data-r="cropStage" dir="ltr">' +
            '<div class="crop-clip"><img data-r="cropImg" alt="" draggable="false"><div class="crop-shade" data-r="cropShade"></div></div>' +
            '<div class="crop-rect" data-r="cropRect">' +
              '<div class="crop-h" data-c="nw"></div><div class="crop-h" data-c="ne"></div>' +
              '<div class="crop-h" data-c="sw"></div><div class="crop-h" data-c="se"></div>' +
            '</div>' +
          '</div>' +
          '<div class="crop-bar">' +
            '<span class="crop-tip">גוררים את המסגרת או את הפינות שלה</span>' +
            '<button class="btn" data-r="cropReset" type="button">בלי חיתוך</button>' +
            '<button class="btn" data-r="cropCancel" type="button">ביטול</button>' +
            '<button class="btn dark" data-r="cropApply" type="button">חיתוך</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function mount(host, o) {
    host.innerHTML = markup(o);
    function $(r) { return host.querySelector('[data-r="' + r + '"]'); }
    var wrap = $('wrap'), world = $('world'), SUBS = !!o.submissions;
    var Store = makeStore(o.idb), VIEW_KEY = o.idb + '-view', OWN_KEY = 'iv-board-own-' + o.id, FILTER_KEY = 'iv-board-filter-' + o.id, SUBS_KEY = 'iv-board-subs-' + o.id;
    var items = [], view = { x: 60, y: 60, s: 1 };
    var subs = {};               // id -> {name, date}
    var filter = SUBS ? (ss(FILTER_KEY) || '') : '';
    var R = null;                // Firebase refs when live
    var dragging = null;         // id of the item this tab is moving or resizing
    var viewOwn = ss(OWN_KEY) === '1', viewRemote = null, viewApplying = false, viewLocalAt = 0, viewTimer = null, viewSendT = null;

    /* ---------- שמירה: בדפדפן תמיד, ובשיתוף כשמחוברים ---------- */
    function shared(it) { var m = {}; Object.keys(it).forEach(function (k) { if (!LOCAL_ONLY[k] && k.charAt(0) !== '_' && it[k] !== undefined) m[k] = it[k]; }); return m; }
    function synced(it) { if (!it._sy) { it._sy = true; Store.put(it); } }
    var saveTimers = {};
    /* שינוי בשדות (טקסט, צבע, גודל, הגשה, סדר): נשמר אחרי 300 מ"ש */
    function saveSoon(it) {
      clearTimeout(saveTimers[it.id]);
      saveTimers[it.id] = setTimeout(function () {
        Store.put(it);
        if (R && items.indexOf(it) >= 0 && (it.type !== 'text' || (it.text && it.text.trim())))
          R.items.child(it.id).update(shared(it)).then(function () { synced(it); }, fail);
      }, 300);
    }
    /* הזזה ושינוי גודל: רק x, y, w, z, עד עשר פעמים בשנייה */
    var posT = {};
    function sendPos(it) {
      if (!R || posT[it.id] || !it._sy) return;
      posT[it.id] = setTimeout(function () { delete posT[it.id]; if (R) R.items.child(it.id).update({ x: it.x, y: it.y, w: it.w, z: it.z || 1 }).catch(fail); }, 100);
    }
    /* פריט חדש או תמונה חדשה: קודם התמונה, אחר כך הרשומה, כך שמי שרואה את הרשומה מוצא גם את התמונה */
    function upload(it) {
      if (!R) return Promise.resolve();
      if (it.type !== 'img') return R.items.child(it.id).set(shared(it)).then(function () { synced(it); }, fail);
      /* an image the database refuses (too big) stays in this browser only and is tried again next time; it does not turn sharing off */
      return sendImage(it).then(function () {
        return R.items.child(it.id).set(shared(it)).then(function () { synced(it); }, fail);
      }, function (e) { if (window.console) console.warn('Board: image ' + it.id + ' not shared', e); });
    }
    /* the database rules accept image strings under 1.5 MB: the shared copy of a bigger image is scaled down (the copy here stays as it is) */
    var IMG_LIMIT = 1400000;
    function fitImg(url) {
      if (!url || url.length < IMG_LIMIT) return Promise.resolve(url);
      return new Promise(function (res) {
        var im = new Image();
        im.onload = function () {
          var k = Math.sqrt(IMG_LIMIT / url.length) * 0.85, c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          var out = c.toDataURL('image/webp', 0.8);
          res(out.length < url.length ? out : url);
        };
        im.onerror = function () { res(url); };
        im.src = url;
      }).then(function (out) { return out === url || out.length < IMG_LIMIT ? out : fitImg(out); });
    }
    function sendImage(it) {
      return Promise.all([fitImg(it.img), fitImg(it.orig)]).then(function (f) {
        if (!R) return;
        return R.images.child(it.id).set(f[1] ? { img: f[0], orig: f[1] } : { img: f[0] });
      });
    }

    /* ---------- עותקי ביטחון: נשמרים רק בדפדפן הזה, והשיתוף אף פעם לא נוגע בהם ----------
       before: כל מה שהיה בדפדפן לפני הפעם הראשונה שהלוח הזה התחבר לשיתוף.  del: כל כרטיס שנמחק, כאן או אצל מישהי אחרת. */
    var Keep = makeStore(o.idb + '-keep'), KEEP_DEL = 300, BEFORE_KEY = 'iv-board-before-' + o.id;
    function plain(it) { var c = Object.assign({}, it); delete c._sy; return c; }
    function keepCopy(kind, it) {
      if (it.type === 'text' ? !(it.text && it.text.trim()) : !it.img) return Promise.resolve();
      return Keep.put({ id: kind + ':' + it.id + (kind === 'del' ? ':' + Date.now() : ''), at: Date.now(), item: plain(it) }).then(function () {
        if (kind !== 'del') return;
        return Keep.all().then(function (all) {
          all.filter(function (r) { return r.id.indexOf('del:') === 0; }).sort(function (a, b) { return b.at - a.at; })
            .slice(KEEP_DEL).forEach(function (r) { Keep.del(r.id); });
        });
      }).catch(function () {});
    }
    function keepBefore() {
      var done = null; try { done = localStorage.getItem(BEFORE_KEY); } catch (e) {}
      if (done || !items.length) return Promise.resolve();
      return Promise.all(items.map(function (it) { return keepCopy('before', it); }))
        .then(function () { try { localStorage.setItem(BEFORE_KEY, String(Date.now())); } catch (e) {} });
    }
    function fail(e) { if (e && /permission/i.test(String(e.code || e.message))) { R = null; SYNC.denied(); where(); } }

    /* ---------- תצוגה: הזזה וזום ---------- */
    try { var v0 = JSON.parse(localStorage.getItem(VIEW_KEY)); if (v0 && v0.s) view = v0; } catch (e) {}
    function applyView() {
      world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.s + ')';
      var g = GRID * view.s;
      wrap.style.backgroundSize = g + 'px ' + g + 'px';
      wrap.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
      $('zoomVal').textContent = Math.round(view.s * 100) + '%';
      try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (e) {}
      if (!viewApplying) { viewLocalAt = Date.now(); sendView(); }
    }
    function sendView() {
      if (!R || viewOwn || viewSendT) return;
      viewSendT = setTimeout(function () {
        viewSendT = null; if (!R || viewOwn) return;
        var m = SYNC.me();
        R.view.set({ x: Math.round(view.x), y: Math.round(view.y), s: Math.round(view.s * 1000) / 1000, by: SYNC.tabId, name: m.name || '', t: Date.now() }).catch(fail);
      }, 100);
    }
    /* מגיע עדכון תצוגה ממישהי אחרת: מחכים שתעצרי להזיז כאן (1.5 שניות) לפני שמחילים */
    function takeView() {
      clearTimeout(viewTimer);
      var v = viewRemote; if (!v || viewOwn || v.by === SYNC.tabId) return;
      var wait = 1500 - (Date.now() - viewLocalAt);
      if (wait > 0) { viewTimer = setTimeout(takeView, wait); return; }
      viewApplying = true; view = { x: v.x, y: v.y, s: v.s }; applyView(); viewApplying = false;
    }
    var whoT = null;
    function showWho(v) {
      var w = $('who');
      if (!v || v.by === SYNC.tabId || viewOwn) { w.hidden = true; return; }
      w.textContent = (v.name || 'מישהי') + ' מזיזה את התצוגה'; w.hidden = false;
      clearTimeout(whoT); whoT = setTimeout(function () { w.hidden = true; }, 2000);
    }
    function setOwn(on) {
      viewOwn = on; ss(OWN_KEY, on ? '1' : null);
      $('own').setAttribute('aria-pressed', String(on));
      if (!on) { viewLocalAt = 0; if (viewRemote) takeView(); else sendView(); }
    }
    $('own').onclick = function () { setOwn(!viewOwn); };

    function zoomAt(s, cx, cy) {
      s = Math.max(0.2, Math.min(3, s));
      view.x = cx - (cx - view.x) * (s / view.s);
      view.y = cy - (cy - view.y) * (s / view.s);
      view.s = s; applyView();
    }
    function center() { return { x: wrap.clientWidth / 2, y: wrap.clientHeight / 2 }; }
    function toWorld(px, py) { return { x: (px - view.x) / view.s, y: (py - view.y) / view.s }; }

    wrap.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = wrap.getBoundingClientRect();
      zoomAt(view.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    $('zoomIn').onclick = function () { var c = center(); zoomAt(view.s * 1.2, c.x, c.y); };
    $('zoomOut').onclick = function () { var c = center(); zoomAt(view.s / 1.2, c.x, c.y); };
    $('zoomReset').onclick = function () { var c = center(); zoomAt(1, c.x, c.y); };
    $('fit').onclick = fitAll;

    function fitAll() {
      var vis = items.filter(shown);
      if (!vis.length) { view = { x: 60, y: 60, s: 1 }; applyView(); return; }
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      vis.forEach(function (it) {
        var el = card(it);
        var h = el ? el.offsetHeight : it.w;
        x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y);
        x1 = Math.max(x1, it.x + it.w); y1 = Math.max(y1, it.y + h);
      });
      var pad = 50, W = wrap.clientWidth, H = wrap.clientHeight;
      var s = Math.max(0.2, Math.min(1.5, Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (y1 - y0))));
      view = { s: s, x: (W - (x1 - x0) * s) / 2 - x0 * s, y: (H - (y1 - y0) * s) / 2 - y0 * s };
      applyView();
    }

    /* הזזת הלוח בגרירה על הרקע */
    wrap.addEventListener('pointerdown', function (e) {
      if (e.target !== wrap && e.target !== world) return;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      var sx = e.clientX, sy = e.clientY, vx = view.x, vy = view.y;
      wrap.setPointerCapture(e.pointerId); wrap.classList.add('panning');
      function mv(ev) { view.x = vx + ev.clientX - sx; view.y = vy + ev.clientY - sy; applyView(); }
      function up() { wrap.removeEventListener('pointermove', mv); wrap.removeEventListener('pointerup', up); wrap.classList.remove('panning'); }
      wrap.addEventListener('pointermove', mv); wrap.addEventListener('pointerup', up);
    });

    /* ---------- כרטיס ---------- */
    function card(it) { return world.querySelector('[data-id="' + it.id + '"]'); }
    function maxZ() { return items.reduce(function (m, it) { return Math.max(m, it.z || 0); }, 0); }
    function swatches(kind, list) {
      return list.map(function (c) {
        return '<button type="button" class="rt-sw' + (c ? '' : ' none') + '" data-kind="' + kind + '" data-c="' + c + '"' +
          ' style="' + (kind === 'bg' ? (c ? 'background:' + c : '') : 'color:' + (c || 'var(--ink)')) + '"' +
          ' title="' + (c ? c : 'ברירת מחדל') + '">' + (kind === 'ink' ? 'א' : '') + '</button>';
      }).join('');
    }
    function applyColors(el, it) {
      el.style.background = it.bg || '';
      el.classList.toggle('has-bg', !!it.bg);
      el.querySelector('.rt-field').style.color = it.color || '';
      el.querySelectorAll('.rt-sw').forEach(function (b) {
        var cur = b.dataset.kind === 'bg' ? (it.bg || '') : (it.color || '');
        b.classList.toggle('on', b.dataset.c === cur);
      });
    }
    function applySize(el, it) {
      var fs = it.fs || TEXT_SIZES[DEF_SIZE];
      el.querySelector('.rt-field').style.fontSize = fs + 'px';
      el.querySelector('.rt-fs').textContent = fs;
    }

    /* ---------- הגשות: שדות על הכרטיס, רשימה ומסנן ---------- */
    function subName(id) { return id && subs[id] ? subs[id].name : ''; }
    function subByName(n) { n = String(n || '').trim().toLowerCase(); return Object.keys(subs).filter(function (k) { return subs[k].name.toLowerCase() === n; })[0]; }
    function addSub(name, date) {
      var id = 's' + newId(); subs[id] = { name: String(name).trim().slice(0, 60), date: date || today() };
      saveSubs(); if (R) R.subs.child(id).set(subs[id]).catch(fail);
      return id;
    }
    function saveSubs() { try { localStorage.setItem(SUBS_KEY, JSON.stringify(subs)); } catch (e) {} renderSubs(); }
    function subOrder() { return Object.keys(subs).sort(function (a, b) { return (subs[a].date || '').localeCompare(subs[b].date || '') || subs[a].name.localeCompare(subs[b].name); }); }
    function renderSubs() {
      if (!SUBS) return;
      $('subList').innerHTML = subOrder().map(function (k) { return '<option value="' + esc(subs[k].name) + '"></option>'; }).join('');
      if (filter && !subs[filter]) { filter = ''; ss(FILTER_KEY, null); }
      var count = {}; items.forEach(function (it) { if (it.submission) count[it.submission] = (count[it.submission] || 0) + 1; });
      var f = $('filter');
      f.innerHTML = '<span class="lab">הגשה</span>' +
        '<button type="button" class="chip' + (filter ? '' : ' on') + '" data-f="">הכול <small>' + items.length + '</small></button>' +
        subOrder().map(function (k) {
          var n = count[k] || 0;
          return '<span class="chip' + (filter === k ? ' on' : '') + '"><button type="button" data-f="' + k + '">' + esc(subs[k].name) +
            ' <small>' + n + '</small></button>' + (n ? '' : '<button type="button" class="x" data-del="' + k + '" title="מחיקת ההגשה (אין בה כרטיסים)">×</button>') + '</span>';
        }).join('') +
        (Object.keys(subs).length ? '' : '<span class="hint">בוחרים או כותבים שם הגשה מתחת לתמונה, והיא מופיעה כאן כמסנן.</span>');
      f.querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { setFilter(b.dataset.f); }; });
      f.querySelectorAll('[data-del]').forEach(function (b) {
        b.onclick = function () {
          var k = b.dataset.del; delete subs[k]; saveSubs();
          if (R) R.subs.child(k).remove().catch(fail);
          items.forEach(function (it) { var el = card(it); if (el) fillCaption(el, it); });
        };
      });
      items.forEach(function (it) { var el = card(it); if (el) fillCaption(el, it); });
    }
    function setFilter(k) { filter = k; ss(FILTER_KEY, k || null); renderSubs(); applyFilter(); }
    function shown(it) { return !filter || it.submission === filter; }
    function applyFilter() { items.forEach(function (it) { var el = card(it); if (el) el.hidden = !shown(it); }); refresh(); }

    function captionHtml(isText) {
      if (!SUBS) return '';
      if (isText) return '<div class="rt-tag" dir="rtl"></div>';
      return '<div class="rc-cap" dir="rtl">' +
        '<input class="rc-sub" list="subs-' + o.id + '" placeholder="הגשה" aria-label="הגשה">' +
        '<input class="rc-date" type="date" aria-label="תאריך">' +
        '<input class="rc-note" placeholder="הערה (לא חובה)" aria-label="הערה" maxlength="200">' +
      '</div>';
    }
    function fillCaption(el, it) {
      if (!SUBS) return;
      if (it.type === 'text') {
        var t = el.querySelector('.rt-tag'); t.textContent = subName(it.submission); t.hidden = !it.submission;
        var sel = el.querySelector('.rt-subsel');
        if (sel) {
          sel.innerHTML = '<option value="">בלי</option>' + subOrder().map(function (k) { return '<option value="' + k + '">' + esc(subs[k].name) + '</option>'; }).join('');
          sel.value = it.submission && subs[it.submission] ? it.submission : '';
        }
        return;
      }
      var a = document.activeElement, s = el.querySelector('.rc-sub'), d = el.querySelector('.rc-date'), n = el.querySelector('.rc-note');
      if (a !== s) s.value = subName(it.submission);
      if (a !== d) d.value = it.date || '';
      if (a !== n) n.value = it.note || '';
    }
    function bindCaption(el, it) {
      if (!SUBS) return;
      var cap = el.querySelector(it.type === 'text' ? '.rt-pal' : '.rc-cap');
      if (it.type !== 'text') {
        cap.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        cap.addEventListener('dblclick', function (e) { e.stopPropagation(); });
        el.querySelector('.rc-sub').addEventListener('change', function () {
          var v = this.value.trim(), k = v ? (subByName(v) || addSub(v, it.date)) : '';
          it.submission = k; saveSoon(it); renderSubs(); applyFilter();
        });
        el.querySelector('.rc-date').addEventListener('change', function () { it.date = this.value; saveSoon(it); });
        el.querySelector('.rc-note').addEventListener('input', function () { it.note = this.value; saveSoon(it); });
        return;
      }
      var sel = el.querySelector('.rt-subsel');
      sel.addEventListener('change', function () { it.submission = sel.value; fillCaption(el, it); saveSoon(it); renderSubs(); applyFilter(); });
    }

    /* שני סוגי אלמנטים: תמונה (img) ותיבת טקסט חופשית (text) */
    function render(it) {
      var isText = it.type === 'text';
      var el = document.createElement('div');
      el.className = isText ? 'rcard rtext' : 'rcard'; el.dataset.id = it.id;
      el.innerHTML =
        '<button class="rc-del" type="button" title="מחיקה">×</button>' +
        (isText
          ? '<div class="rt-field" dir="rtl" data-ph="כתבי כאן"></div>' +
            '<div class="rt-pal" dir="rtl"><span class="rt-lab">רקע</span>' + swatches('bg', TEXT_BG) +
            '<span class="rt-lab">טקסט</span>' + swatches('ink', TEXT_INK) +
            '<span class="rt-lab">גודל</span><button type="button" class="rt-fsb" data-d="-1" title="הקטנת טקסט">−</button>' +
            '<span class="rt-fs"></span><button type="button" class="rt-fsb" data-d="1" title="הגדלת טקסט">+</button>' +
            (SUBS ? '<span class="rt-lab">הגשה</span><select class="rt-subsel" aria-label="הגשה"></select>' : '') + '</div>' + captionHtml(true)
          : '<button class="rc-crop" type="button" title="חיתוך">✂</button><div class="rc-img"><img alt="" draggable="false"></div>' + captionHtml(false)) +
        ['nw', 'ne', 'sw', 'se'].map(function (c) { return '<div class="rc-h rc-' + c + '" data-c="' + c + '" title="שינוי גודל"></div>'; }).join('');
      place(el, it);
      el.hidden = !shown(it);
      world.appendChild(el);

      el.addEventListener('pointerdown', function () {
        if ((it.z || 0) < maxZ()) { it.z = maxZ() + 1; el.style.zIndex = it.z; saveSoon(it); }
      });
      el.querySelector('.rc-del').onclick = function () {
        if (it.type !== 'text' && !confirm('למחוק את התמונה?')) return;
        remove(it, true);
      };
      /* שינוי גודל מכל אחת מ-4 הפינות. תמונה שומרת על הפרופורציות; בטקסט משתנה הרוחב */
      el.querySelectorAll('.rc-h').forEach(function (h) {
        var left = h.dataset.c[1] === 'w', top = h.dataset.c[0] === 'n', minW = isText ? 60 : MIN_W;
        drag(h, function (dx, dy, s0) {
          var w = Math.max(minW, Math.min(MAX_W, s0.w + (left ? -dx : dx)));
          it.w = w;
          if (left) it.x = s0.x + (s0.w - w);
          if (top && !isText) it.y = s0.y + (s0.w - w) * s0.r;
          place(el, it);
        }, function () { return { w: it.w, x: it.x, y: it.y, r: el.querySelector(isText ? '.rt-field' : '.rc-img').offsetHeight / it.w }; }, it);
      });
      var move = function (dx, dy, s0) { it.x = s0.x + dx; it.y = s0.y + dy; place(el, it); };
      var pos = function () { return { x: it.x, y: it.y }; };

      if (!isText) {
        if (it.img) el.querySelector('img').src = it.img;
        el.querySelector('.rc-crop').onclick = function () { if (it.img) openCrop(it, el); };
        drag(el.querySelector('.rc-img'), move, pos, it);
        fillCaption(el, it); bindCaption(el, it);
        return el;
      }

      /* תיבת טקסט: גרירה מזיזה, לחיצה כפולה עורכת (כמו ב-Miro) */
      var f = el.querySelector('.rt-field');
      f.textContent = it.text || '';
      applyColors(el, it);
      /* לחיצה על צבע לא מוציאה מעריכה (preventDefault שומר את הפוקוס בטקסט); בחירת הגשה כן */
      var pal = el.querySelector('.rt-pal');
      pal.addEventListener('pointerdown', function (e) { if (!e.target.closest('select')) e.preventDefault(); e.stopPropagation(); });
      pal.addEventListener('mousedown', function (e) { if (!e.target.closest('select')) e.preventDefault(); });
      pal.addEventListener('dblclick', function (e) { e.stopPropagation(); });
      el.querySelectorAll('.rt-sw').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.dataset.kind === 'bg') it.bg = b.dataset.c; else it.color = b.dataset.c;
          applyColors(el, it); saveSoon(it);
        });
      });
      applySize(el, it);
      el.querySelectorAll('.rt-fsb').forEach(function (b) {
        b.addEventListener('click', function () {
          var i = TEXT_SIZES.indexOf(it.fs || TEXT_SIZES[DEF_SIZE]);
          if (i < 0) i = DEF_SIZE;
          it.fs = TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, i + (+b.dataset.d)))];
          applySize(el, it); saveSoon(it);
        });
      });
      fillCaption(el, it); bindCaption(el, it);
      drag(el, move, pos, it, function () { return f.isContentEditable; });
      el.addEventListener('dblclick', function () { edit(el); });
      f.addEventListener('input', function () { it.text = f.innerText.replace(/\n$/, ''); saveSoon(it); });
      f.addEventListener('paste', function (e) {
        e.preventDefault(); e.stopPropagation();
        document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
      });
      /* יוצאים מעריכה כשהפוקוס עוזב את התיבה (המעבר לבחירת ההגשה באותה תיבה לא נחשב) */
      function endEdit() {
        setTimeout(function () {
          if (el.contains(document.activeElement) || !f.isContentEditable) return;
          f.contentEditable = 'false'; el.classList.remove('editing');
          if (!it.text || !it.text.trim()) remove(it, true);   /* תיבה ריקה נמחקת לבד */
        }, 0);
      }
      f.addEventListener('blur', endEdit);
      var subSel = el.querySelector('.rt-subsel');
      if (subSel) subSel.addEventListener('blur', endEdit);
      return el;
    }
    function edit(el) {
      var f = el.querySelector('.rt-field');
      f.contentEditable = 'true'; el.classList.add('editing'); f.focus();
      var r = document.createRange(); r.selectNodeContents(f); r.collapse(false);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    /* mine=true: נמחק כאן, אז נמחק גם אצל כולן. false: נמחק אצל מישהי אחרת */
    function remove(it, mine) {
      items = items.filter(function (x) { return x !== it; });
      var el = card(it);
      if (el) el.remove();
      clearTimeout(saveTimers[it.id]);
      keepCopy('del', it);
      Store.del(it.id); refresh(); renderSubs();
      if (mine && R) { R.items.child(it.id).remove().catch(fail); R.images.child(it.id).remove().catch(fail); }
    }
    function addText(px, py) {
      var c = center(), p = toWorld(px == null ? c.x : px, py == null ? c.y : py);
      var it = { id: newId(), type: 'text', x: Math.round(p.x - 20), y: Math.round(p.y - 14), w: 240, z: maxZ() + 1, text: '', created: new Date().toISOString() };
      if (SUBS && filter) it.submission = filter;
      items.push(it); edit(render(it)); refresh();
    }
    function place(el, it) {
      el.style.left = it.x + 'px'; el.style.top = it.y + 'px';
      el.style.width = it.w + 'px'; el.style.zIndex = it.z || 1;
    }
    function drag(handle, onMove, start, it, skip) {
      handle.addEventListener('pointerdown', function (e) {
        if (skip && skip()) return;
        if (e.target.closest('.rc-del') || e.target.closest('.rc-crop') || (e.target.closest('.rc-h') && !handle.classList.contains('rc-h'))) return;
        e.preventDefault(); e.stopPropagation();
        var ae = document.activeElement;
        if (ae && ae !== document.body && !handle.contains(ae)) ae.blur();
        var el = handle.closest('.rcard');
        if ((it.z || 0) < maxZ()) { it.z = maxZ() + 1; el.style.zIndex = it.z; }
        var sx = e.clientX, sy = e.clientY, s0 = start();
        handle.setPointerCapture(e.pointerId); el.classList.add('moving'); dragging = it.id;
        function mv(ev) { onMove((ev.clientX - sx) / view.s, (ev.clientY - sy) / view.s, s0); sendPos(it); }
        function up() {
          handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up);
          el.classList.remove('moving'); dragging = null; saveSoon(it);
        }
        handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
      });
    }

    function refresh() {
      var n = items.filter(shown).length;
      $('count').textContent = items.length ? (filter ? n + ' מתוך ' + items.length + ' פריטים' : items.length + ' פריטים') : '';
    }

    /* ---------- הוספת תמונות: מקטינים לפני שמירה כדי שהלוח יישאר קל ---------- */
    function readImage(file) {
      return new Promise(function (res, rej) {
        var fr = new FileReader();
        fr.onerror = rej;
        fr.onload = function () {
          var im = new Image();
          im.onerror = rej;
          im.onload = function () {
            var iw = im.width || 800, ih = im.height || 800;   /* SVG בלי מידות */
            var k = Math.min(1, IMG_MAX / Math.max(iw, ih));
            var c = document.createElement('canvas');
            c.width = Math.round(iw * k); c.height = Math.round(ih * k);
            c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            res(c.toDataURL('image/webp', 0.85));
          };
          im.src = fr.result;
        };
        fr.readAsDataURL(file);
      });
    }
    function addFiles(files, px, py) {
      var IMG_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif|ico|jfif)$/i, NO_SUPPORT = /\.(heic|heif|tiff?|psd|ai|raw|cr2|nef)$/i;
      var bad = Array.prototype.filter.call(files, function (f) { return NO_SUPPORT.test(f.name); });
      if (bad.length) alert('הדפדפן לא יודע להציג את הקבצים האלה:\n' + bad.map(function (f) { return f.name; }).join('\n') +
        '\n\nאפשר לשמור אותם קודם כ-PNG או JPG (למשל ב-Photoshop או ב-Canva).');
      files = Array.prototype.filter.call(files, function (f) { return !NO_SUPPORT.test(f.name) && (/^image\//.test(f.type) || IMG_EXT.test(f.name)); });
      if (!files.length) return;
      var c = center(), p = toWorld(px == null ? c.x : px, py == null ? c.y : py);
      files.forEach(function (f, i) {
        readImage(f).then(function (img) {
          var it = {
            id: newId(), type: 'img',
            x: Math.round(p.x - 130 + i * 30), y: Math.round(p.y - 100 + i * 30), w: 260, z: maxZ() + 1,
            img: img, iv: Date.now(), created: new Date().toISOString()
          };
          if (SUBS) { it.date = today(); if (filter) it.submission = filter; }
          items.push(it); render(it); Store.put(it); refresh(); renderSubs(); upload(it);
        }).catch(function () { alert('לא הצלחתי לקרוא את הקובץ ' + f.name); });
      });
    }

    $('add').onclick = function () { $('file').click(); };
    $('text').onclick = function () { addText(); };
    wrap.addEventListener('dblclick', function (e) {
      if (e.target !== wrap && e.target !== world) return;
      var r = wrap.getBoundingClientRect();
      addText(e.clientX - r.left, e.clientY - r.top);
    });
    $('file').onchange = function (e) { addFiles(e.target.files); e.target.value = ''; };
    wrap.addEventListener('dragover', function (e) { e.preventDefault(); wrap.classList.add('dropping'); });
    wrap.addEventListener('dragleave', function () { wrap.classList.remove('dropping'); });
    wrap.addEventListener('drop', function (e) {
      e.preventDefault(); wrap.classList.remove('dropping');
      var r = wrap.getBoundingClientRect();
      addFiles(e.dataTransfer.files, e.clientX - r.left, e.clientY - r.top);
    });
    document.addEventListener('paste', function (e) {
      var sec = wrap.closest('[data-section]');
      if (sec && sec.hidden) return;
      var a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
      var files = Array.prototype.map.call(e.clipboardData.items || [], function (x) { return x.kind === 'file' ? x.getAsFile() : null; }).filter(Boolean);
      if (files.length) { e.preventDefault(); addFiles(files); }
    });

    /* ---------- חיתוך תמונה: המקור נשמר (it.orig), כך שאפשר לחתוך שוב או לבטל ---------- */
    var crop = { it: null, el: null, dw: 0, dh: 0, r: null };
    var cModal = $('crop'), cStage = $('cropStage'), cImg = $('cropImg'), cRect = $('cropRect');
    function openCrop(it, el) {
      crop.it = it; crop.el = el;
      cImg.onload = function () {
        var nw = cImg.naturalWidth, nh = cImg.naturalHeight;
        var k = Math.min(window.innerWidth * 0.8 / nw, window.innerHeight * 0.68 / nh);
        crop.dw = Math.round(nw * k); crop.dh = Math.round(nh * k);
        cImg.style.width = crop.dw + 'px'; cImg.style.height = crop.dh + 'px';
        cStage.style.width = crop.dw + 'px'; cStage.style.height = crop.dh + 'px';
        var c = it.crop || { x: 0, y: 0, w: 1, h: 1 };
        crop.r = { x: c.x * crop.dw, y: c.y * crop.dh, w: c.w * crop.dw, h: c.h * crop.dh };
        drawRect();
      };
      cModal.hidden = false;
      cImg.src = it.orig || it.img;
    }
    function closeCrop() { cModal.hidden = true; crop.it = crop.el = null; }
    function drawRect() {
      var r = crop.r;
      cRect.style.left = r.x + 'px'; cRect.style.top = r.y + 'px';
      cRect.style.width = r.w + 'px'; cRect.style.height = r.h + 'px';
      var sh = $('cropShade');
      sh.style.left = r.x + 'px'; sh.style.top = r.y + 'px'; sh.style.width = r.w + 'px'; sh.style.height = r.h + 'px';
    }
    cStage.addEventListener('pointerdown', function (e) {
      if (!e.target.closest('.crop-rect')) return;
      e.preventDefault();
      var c = e.target.dataset.c || 'move', sx = e.clientX, sy = e.clientY, r0 = Object.assign({}, crop.r), MIN = 24;
      var W = crop.dw, H = crop.dh;
      cStage.setPointerCapture(e.pointerId);
      function mv(ev) {
        var dx = ev.clientX - sx, dy = ev.clientY - sy, r = Object.assign({}, r0);
        if (c === 'move') {
          r.x = Math.max(0, Math.min(W - r.w, r0.x + dx));
          r.y = Math.max(0, Math.min(H - r.h, r0.y + dy));
        } else {
          var x1 = r0.x + r0.w, y1 = r0.y + r0.h;
          if (c[1] === 'w') { r.x = Math.max(0, Math.min(x1 - MIN, r0.x + dx)); r.w = x1 - r.x; }
          else r.w = Math.max(MIN, Math.min(W - r0.x, r0.w + dx));
          if (c[0] === 'n') { r.y = Math.max(0, Math.min(y1 - MIN, r0.y + dy)); r.h = y1 - r.y; }
          else r.h = Math.max(MIN, Math.min(H - r0.y, r0.h + dy));
        }
        crop.r = r; drawRect();
      }
      function up() { cStage.removeEventListener('pointermove', mv); cStage.removeEventListener('pointerup', up); }
      cStage.addEventListener('pointermove', mv); cStage.addEventListener('pointerup', up);
    });
    function finishCrop(img) {
      var it = crop.it, el = crop.el;
      it.img = img; it.iv = Date.now();
      el.querySelector('.rc-img img').src = img;
      Store.put(it); closeCrop();
      if (R && it._sy) sendImage(it).then(function () { if (R) return R.items.child(it.id).set(shared(it)); })
        .catch(function (e) { if (window.console) console.warn('Board: cropped image not shared', e); });
    }
    $('cropApply').onclick = function () {
      var it = crop.it, r = crop.r, W = crop.dw, H = crop.dh;
      var f = { x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
      if (f.w > 0.995 && f.h > 0.995) { $('cropReset').onclick(); return; }
      var nw = cImg.naturalWidth, nh = cImg.naturalHeight;
      var sx = f.x * nw, sy = f.y * nh, sw = f.w * nw, sh = f.h * nh;
      var k = Math.min(1, IMG_MAX / Math.max(sw, sh));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
      cv.getContext('2d').drawImage(cImg, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      if (!it.orig) it.orig = it.img;
      it.crop = f;
      finishCrop(cv.toDataURL('image/webp', 0.85));
    };
    $('cropReset').onclick = function () {
      var it = crop.it, img = it.orig || it.img;
      delete it.orig; delete it.crop;
      finishCrop(img);
    };
    $('cropCancel').onclick = closeCrop;
    cModal.addEventListener('pointerdown', function (e) { if (e.target === cModal) closeCrop(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !cModal.hidden) closeCrop(); });

    /* ---------- גיבוי לקובץ ---------- */
    function download(list, label) {
      var blob = new Blob([JSON.stringify({ kind: o.exportKind, v: 1, items: list, subs: SUBS ? subs : undefined })], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = o.title + '-' + label + '-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click();
    }
    $('export').onclick = function () { download(items.map(plain), 'גיבוי'); };
    /* the newest kept copy of every card this browser had before sharing or saw deleted, as a normal backup file:
       "העלאת קובץ" with it puts back only the cards missing from the board */
    $('safety').onclick = function () {
      Keep.all().then(function (all) {
        var by = {};
        (all || []).sort(function (a, b) { return a.at - b.at; }).forEach(function (r) { by[r.item.id] = r.item; });
        var list = Object.keys(by).map(function (k) { return by[k]; });
        if (!list.length) { alert('אין עדיין עותקי ביטחון בדפדפן הזה.'); return; }
        download(list, 'עותק-ביטחון');
        alert('נשמר קובץ עם ' + list.length + ' כרטיסים: מה שהיה בדפדפן הזה לפני השיתוף, וכל כרטיס שנמחק מאז.\nכדי להחזיר כרטיסים חסרים: "העלאת קובץ" ולבחור את הקובץ. רק מה שחסר בלוח יתווסף.');
      }, function () { alert('לא הצלחתי לקרוא את עותקי הביטחון בדפדפן הזה.'); });
    };
    $('import').onclick = function () { $('importFile').click(); };
    /* "העלאת קובץ": תמונות (כל סוג שהדפדפן יודע להציג) נכנסות ללוח, קובץ לוח (.json) נטען כמו קודם */
    $('importFile').onchange = function (e) {
      var all = Array.prototype.slice.call(e.target.files); e.target.value = '';
      var boards = all.filter(function (f) { return /\.json$/i.test(f.name) || f.type === 'application/json'; });
      addFiles(all.filter(function (f) { return boards.indexOf(f) < 0; }));
      boards.forEach(loadBoard);
    };
    function loadBoard(f) {
      f.text().then(function (t) {
        var d = JSON.parse(t);
        if (!d || d.kind !== o.exportKind) throw new Error();
        if (SUBS && d.subs) Object.keys(d.subs).forEach(function (k) { if (!subs[k]) { subs[k] = d.subs[k]; if (R) R.subs.child(k).set(subs[k]).catch(fail); } });
        var have = {}; items.forEach(function (it) { have[it.id] = 1; });
        var added = d.items.filter(function (it) { return !have[it.id]; });
        added.forEach(function (it) { delete it._sy; items.push(it); render(it); Store.put(it); upload(it); });
        refresh(); saveSubs();
        alert('נוספו ' + added.length + ' פריטים מהגיבוי.');
      }).catch(function () { alert('הקובץ ' + f.name + ' הוא לא קובץ גיבוי של הלוח הזה.'); });
    }

    /* ---------- שיתוף חי ---------- */
    function where() {
      var w = $('where'), on = !!R;
      w.textContent = on ? 'משותף · מתעדכן אצל כולן' : (window.SYNC && SYNC.state === 'denied' ? 'אין גישה לשיתוף · נשמר רק בדפדפן הזה' : 'נשמר רק בדפדפן הזה');
      w.classList.toggle('on', on);
      $('own').hidden = !on;
    }
    /* פריט מהשיתוף: מעדכנים את מה שהשתנה, חוץ ממה שאת באמצע להזיז או לכתוב כאן */
    var fetching = {};
    function fetchImage(it) {
      if (!R || fetching[it.id]) return;
      var want = it.iv; fetching[it.id] = true;
      R.images.child(it.id).once('value').then(function (s) {
        var v = s.val(); delete fetching[it.id];
        if (!v || !v.img || items.indexOf(it) < 0) return;
        it.img = v.img; if (v.orig) it.orig = v.orig; else delete it.orig;
        var el = card(it); if (el) el.querySelector('.rc-img img').src = it.img;
        Store.put(it);
        if (it.iv !== want) fetchImage(it);
      }, function (e) { delete fetching[it.id]; fail(e); });
    }
    function upsert(id, m) {
      var it = items.filter(function (x) { return x.id === id; })[0];
      if (!it) {
        it = Object.assign({}, m, { id: id, _sy: true });
        items.push(it); render(it); refresh(); renderSubs();
        if (it.type === 'img') fetchImage(it); else Store.put(it);
        return;
      }
      if (crop.it === it) return;
      var el = card(it), editingText = el && el.querySelector('.rt-field') && el.querySelector('.rt-field').isContentEditable;
      var oldIv = it.iv, oldSub = it.submission;
      Object.keys(m).forEach(function (k) {
        if (dragging === id && (k === 'x' || k === 'y' || k === 'w')) return;
        if (editingText && k === 'text') return;
        it[k] = m[k];
      });
      Object.keys(it).forEach(function (k) { if (!LOCAL_ONLY[k] && k !== 'id' && k.charAt(0) !== '_' && !(k in m)) delete it[k]; });
      it._sy = true;
      if (el) {
        place(el, it);
        if (it.type === 'text') {
          if (!editingText) el.querySelector('.rt-field').textContent = it.text || '';
          applyColors(el, it); applySize(el, it);
        }
        fillCaption(el, it);
      }
      if (it.type === 'img' && (it.iv !== oldIv || !it.img)) fetchImage(it);
      if (it.submission !== oldSub) { renderSubs(); applyFilter(); }
      Store.put(it);
    }
    function connect(db) {
      var base = db.ref('boards/' + o.id);
      R = { items: base.child('items'), images: base.child('images'), view: base.child('view'), subs: base.child('meta/submissions') };
      where();
      /* first: anything only this browser has goes up (old local boards); anything already shared and since deleted goes away */
      R.items.once('value').then(function (s) {
        return keepBefore().then(function () { return s; });   // a copy of everything here, before the first merge touches anything
      }).then(function (s) {
        var remote = s.val() || {};
        items.slice().forEach(function (it) {
          if (remote[it.id]) return;
          if (it._sy) remove(it, false);
          else if (it.type !== 'text' || (it.text && it.text.trim())) upload(it);
        });
        R.items.on('child_added', function (c) { upsert(c.key, c.val()); }, fail);
        R.items.on('child_changed', function (c) { upsert(c.key, c.val()); }, fail);
        R.items.on('child_removed', function (c) { var it = items.filter(function (x) { return x.id === c.key; })[0]; if (it) remove(it, false); }, fail);
      }, fail);
      R.view.on('value', function (s) {
        var v = s.val();
        if (!v) { sendView(); return; }
        viewRemote = v;
        if (v.by !== SYNC.tabId) { showWho(v); takeView(); }
      }, fail);
      if (SUBS) {
        var first = true;
        R.subs.on('value', function (s) {
          var v = s.val() || {};
          if (first) {   // submissions made on this computer before sharing go up
            first = false;
            Object.keys(subs).forEach(function (k) { if (!v[k]) { v[k] = subs[k]; R.subs.child(k).set(subs[k]).catch(fail); } });
          }
          subs = v; saveSubs(); applyFilter();
        }, fail);
      }
    }

    /* ---------- התחלה ---------- */
    try { subs = SUBS ? (JSON.parse(localStorage.getItem(SUBS_KEY)) || {}) : {}; } catch (e) { subs = {}; }
    viewApplying = true; applyView(); viewApplying = false;
    $('own').setAttribute('aria-pressed', String(viewOwn));
    where();
    Store.all().then(function (list) {
      items = (list || []).sort(function (a, b) { return (a.z || 0) - (b.z || 0); });
      items.forEach(render); refresh(); renderSubs();
    }, function () {
      alert('הלוח לא נטען: הדפדפן חוסם שמירה מקומית. נסי לפתוח ב-Chrome או ב-Edge.');
    }).then(function () {
      if (!window.SYNC) return;
      SYNC.onState(where);
      return SYNC.ready.then(function (db) { if (db) connect(db); });
    });
  }

  window.IVBoard = { mount: mount };
})();
