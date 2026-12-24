(function () {
  "use strict";

  /* ===================== Constantes ===================== */

  var STORAGE_KEY = "carnet-entretien-maison-v2";
  var LEGACY_KEY = "carnet-entretien-maison-v1";
  var SYNC_BASE = "https://textdb.online/";
  var MS_DAY = 86400000;
  var MAX_PHOTOS = 5;
  var MONTHS_FR = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre"
  ];
  var KNOWN_FREQS = [1, 3, 6, 12, 24, 36];
  var DEFAULT_HOME_NAME = "Maison de Julu";

  var DEFAULT_TASKS = [
    { nom: "Ramonage de la cheminée", freqMonths: 12, note: "Demander le certificat de ramonage." },
    { nom: "Entretien de la chaudière", freqMonths: 12, note: "Nom de l'entreprise et numéro de contrat." },
    { nom: "Nettoyage des gouttières", freqMonths: 6, note: "" },
    { nom: "Remplacement du filtre à eau", freqMonths: 6, note: "" },
    { nom: "Changement des piles des détecteurs de fumée", freqMonths: 12, note: "Tester aussi les détecteurs." },
    { nom: "Vérification du disjoncteur", freqMonths: 6, note: "Appuyer sur le bouton test." },
    { nom: "Entretien de la tondeuse", freqMonths: 12, note: "" },
    { nom: "Traitement du bois de la terrasse", freqMonths: 24, note: "" },
    { nom: "Vidange de la fosse septique", freqMonths: 24, note: "" },
    { nom: "Nettoyage des bouches de VMC", freqMonths: 6, note: "" },
    { nom: "Détartrage du ballon d'eau chaude", freqMonths: 12, note: "" }
  ];

  var SEASON_ORDER = ["printemps", "ete", "automne", "hiver"];
  var SEASON_LABELS = { printemps: "Printemps", ete: "Été", automne: "Automne", hiver: "Hiver" };
  var SEASON_TEMPLATES = {
    printemps: [
      { nom: "Nettoyer la terrasse et les extérieurs", freqMonths: 12, note: "Retirer les feuilles et la mousse." },
      { nom: "Réviser la tondeuse avant la saison", freqMonths: 12, note: "" },
      { nom: "Nettoyer les vitres et les volets", freqMonths: 12, note: "" },
      { nom: "Vérifier les joints des fenêtres et des portes", freqMonths: 24, note: "" }
    ],
    ete: [
      { nom: "Nettoyer les moustiquaires et les ouvertures", freqMonths: 12, note: "" },
      { nom: "Détartrer le ballon d'eau chaude", freqMonths: 12, note: "" },
      { nom: "Nettoyer le barbecue et le mobilier de jardin", freqMonths: 12, note: "" },
      { nom: "Vérifier l'arrosage et les robinets extérieurs", freqMonths: 12, note: "" }
    ],
    automne: [
      { nom: "Nettoyer les gouttières et les descentes", freqMonths: 6, note: "Avant les pluies d'automne." },
      { nom: "Ramoner la cheminée avant l'hiver", freqMonths: 12, note: "" },
      { nom: "Fermer l'arrivée d'eau extérieure", freqMonths: 12, note: "Avant les premiers gels." },
      { nom: "Ranger le mobilier de jardin", freqMonths: 12, note: "" },
      { nom: "Nettoyer les bouches de VMC", freqMonths: 6, note: "" }
    ],
    hiver: [
      { nom: "Tester les détecteurs de fumée", freqMonths: 12, note: "" },
      { nom: "Purger les radiateurs", freqMonths: 12, note: "" },
      { nom: "Vérifier le disjoncteur", freqMonths: 6, note: "Appuyer sur le bouton test." },
      { nom: "Changer les piles des détecteurs de fumée", freqMonths: 12, note: "" },
      { nom: "Vérifier l'isolation et les courants d'air", freqMonths: 24, note: "" }
    ]
  };

  /* ===================== État ===================== */

  var state = null;
  var currentFilter = "all";
  var editingId = null;
  var historyTarget = null; /* { taskId, entryId|null } */
  var donePending = null; /* message à afficher à la fermeture après « Fait aujourd'hui » */
  var photoTargetId = null;
  var currentPhoto = null;
  var photoCache = {}; /* taskId -> [record] */
  var openDetails = {}; /* taskId -> bool */
  var toastTimer = null;
  var syncTimer = null;
  var deferredPrompt = null;
  var dom = {};

  /* ===================== Outils date (sans décalage de fuseau) ===================== */

  function pad(n) { return String(n).padStart(2, "0"); }

  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function parseISO(value) {
    if (typeof value !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
    return { y: y, mo: mo, d: d };
  }

  function toUTC(iso) {
    var p = parseISO(iso);
    return Date.UTC(p.y, p.mo - 1, p.d);
  }

  function addMonths(iso, months) {
    var p = parseISO(iso);
    var total = p.y * 12 + (p.mo - 1) + months;
    var y = Math.floor(total / 12);
    var mo = ((total % 12) + 12) % 12 + 1;
    var d = Math.min(p.d, daysInMonth(y, mo));
    return y + "-" + pad(mo) + "-" + pad(d);
  }

  function todayISO() {
    var n = new Date();
    return n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-" + pad(n.getDate());
  }

  function formatDate(iso) {
    var p = parseISO(iso);
    if (!p) return "—";
    return p.d + " " + MONTHS_FR[p.mo - 1] + " " + p.y;
  }

  function formatDateShort(iso) {
    var p = parseISO(iso);
    if (!p) return "";
    return pad(p.d) + "/" + pad(p.mo) + "/" + p.y;
  }

  function formatDateTime(ts) {
    if (!ts) return "jamais";
    var d = new Date(ts);
    return d.getDate() + " " + MONTHS_FR[d.getMonth()] + " " + d.getFullYear() + " à " + pad(d.getHours()) + "h" + pad(d.getMinutes());
  }

  function formatCost(value) {
    if (value === null || value === undefined) return "";
    return Number(value).toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " €";
  }

  /* ===================== Calculs ===================== */

  function computeStatus(task, today) {
    if (!task.lastDate) {
      return { key: "none", next: null, days: null, badge: "Jamais fait · à planifier", label: "À planifier" };
    }
    var next = addMonths(task.lastDate, task.freqMonths);
    var days = Math.round((toUTC(next) - toUTC(today)) / MS_DAY);
    if (days < 0) {
      var late = -days;
      return { key: "late", next: next, days: days, badge: "En retard de " + late + (late > 1 ? " jours" : " jour"), label: "En retard" };
    }
    if (days === 0) {
      return { key: "soon", next: next, days: 0, badge: "À faire aujourd'hui", label: "À faire dans le mois" };
    }
    if (days <= 30) {
      return { key: "soon", next: next, days: days, badge: "Dans " + days + (days > 1 ? " jours" : " jour"), label: "À faire dans le mois" };
    }
    return { key: "later", next: next, days: days, badge: "Dans " + days + " jours", label: "Plus tard" };
  }

  function frequencyLabel(months) {
    var base = months === 1 ? "Tous les mois" : "Tous les " + months + " mois";
    if (months % 12 === 0) {
      var years = months / 12;
      base += " (" + years + (years > 1 ? " ans" : " an") + ")";
    }
    return base;
  }

  function compareRows(a, b) {
    var na = a.status.next, nb = b.status.next;
    if (na && nb) {
      if (na !== nb) return na < nb ? -1 : 1;
      return a.task.nom.localeCompare(b.task.nom, "fr");
    }
    if (na) return -1;
    if (nb) return 1;
    return a.task.nom.localeCompare(b.task.nom, "fr");
  }

  function sortedRows(tasks) {
    var today = todayISO();
    var rows = tasks.map(function (task) {
      return { task: task, status: computeStatus(task, today) };
    });
    rows.sort(compareRows);
    return rows;
  }

  /* ===================== Stockage et normalisation ===================== */

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function sanitizeHistoryEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    var date = typeof raw.date === "string" && parseISO(raw.date.trim()) ? raw.date.trim() : null;
    if (!date) return null;
    var cost = null;
    if (raw.cost !== null && raw.cost !== undefined && raw.cost !== "") {
      var c = Number(raw.cost);
      if (Number.isFinite(c) && c >= 0) cost = Math.round(c * 100) / 100;
    }
    var provider = typeof raw.provider === "string" ? raw.provider.trim().slice(0, 80) : "";
    var note = typeof raw.note === "string" ? raw.note.trim().slice(0, 300) : "";
    return { id: typeof raw.id === "string" && raw.id ? raw.id : uid(), date: date, cost: cost, provider: provider, note: note };
  }

  function sanitizeTask(raw) {
    if (!raw || typeof raw !== "object") return null;
    var nom = typeof raw.nom === "string" ? raw.nom.trim().slice(0, 80) : "";
    if (!nom) return null;
    var lastDate = null;
    if (typeof raw.lastDate === "string" && parseISO(raw.lastDate.trim())) {
      lastDate = raw.lastDate.trim();
    }
    var freq = Number(raw.freqMonths);
    if (!Number.isFinite(freq)) freq = 12;
    freq = Math.min(120, Math.max(1, Math.round(freq)));
    var note = typeof raw.note === "string" ? raw.note.trim().slice(0, 300) : "";
    var provider = typeof raw.provider === "string" ? raw.provider.trim().slice(0, 80) : "";
    var history = [];
    if (Array.isArray(raw.history)) {
      raw.history.forEach(function (h) {
        var e = sanitizeHistoryEntry(h);
        if (e) history.push(e);
      });
    }
    var id = typeof raw.id === "string" && raw.id ? raw.id : uid();
    return { id: id, nom: nom, lastDate: lastDate, freqMonths: freq, note: note, provider: provider, history: history };
  }

  function uniqueTasks(list) {
    var seen = {};
    var tasks = [];
    (list || []).forEach(function (item) {
      var t = sanitizeTask(item);
      if (!t) return;
      if (seen[t.id]) t.id = uid();
      seen[t.id] = true;
      tasks.push(t);
    });
    return tasks;
  }

  function sanitizeHome(raw) {
    if (!raw || typeof raw !== "object") return null;
    var nom = typeof raw.nom === "string" ? raw.nom.trim().slice(0, 60) : "";
    if (!nom) nom = "Logement";
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : uid(),
      nom: nom,
      tasks: uniqueTasks(Array.isArray(raw.tasks) ? raw.tasks : [])
    };
  }

  function sanitizeHomes(list) {
    var seen = {};
    var homes = [];
    (list || []).forEach(function (item) {
      var h = sanitizeHome(item);
      if (!h) return;
      if (seen[h.id]) h.id = uid();
      seen[h.id] = true;
      homes.push(h);
    });
    return homes;
  }

  function makeDefaultTasks() {
    return DEFAULT_TASKS.map(function (t) {
      return { id: uid(), nom: t.nom, lastDate: null, freqMonths: t.freqMonths, note: t.note, provider: "", history: [] };
    });
  }

  function defaultState() {
    var home = { id: uid(), nom: DEFAULT_HOME_NAME, tasks: makeDefaultTasks() };
    return {
      version: 2,
      activeHomeId: home.id,
      homes: [home],
      updatedAt: Date.now(),
      settings: { sync: { code: "", auto: false, lastPushAt: 0 }, remind: { notify: false, lastNotifyDate: "" } }
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== "object") return null;
    var homes = null;
    var activeId = null;
    var updatedAt = Number(raw.updatedAt) || Date.now();

    if (Array.isArray(raw.homes)) {
      homes = sanitizeHomes(raw.homes);
      activeId = raw.activeHomeId;
    } else if (Array.isArray(raw.tasks)) {
      homes = [{ id: uid(), nom: DEFAULT_HOME_NAME, tasks: uniqueTasks(raw.tasks) }];
    } else if (Array.isArray(raw)) {
      homes = [{ id: uid(), nom: DEFAULT_HOME_NAME, tasks: uniqueTasks(raw) }];
    }
    if (!homes || homes.length === 0) return null;

    var fallback = defaultState();
    var settings = fallback.settings;
    if (raw.settings && typeof raw.settings === "object") {
      if (raw.settings.sync && typeof raw.settings.sync === "object") {
        settings.sync.code = typeof raw.settings.sync.code === "string" ? raw.settings.sync.code.slice(0, 64) : "";
        settings.sync.auto = !!raw.settings.sync.auto;
        settings.sync.lastPushAt = Number(raw.settings.sync.lastPushAt) || 0;
      }
      if (raw.settings.remind && typeof raw.settings.remind === "object") {
        settings.remind.notify = !!raw.settings.remind.notify;
        settings.remind.lastNotifyDate = typeof raw.settings.remind.lastNotifyDate === "string" ? raw.settings.remind.lastNotifyDate : "";
      }
    }

    var validActive = homes.some(function (h) { return h.id === activeId; });
    return {
      version: 2,
      activeHomeId: validActive ? activeId : homes[0].id,
      homes: homes,
      updatedAt: updatedAt,
      settings: settings
    };
  }

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var s = normalizeState(JSON.parse(raw));
        if (s) return s;
      }
    } catch (err) { /* continue */ }
    try {
      var legacy = window.localStorage.getItem(LEGACY_KEY);
      if (legacy) {
        var s2 = normalizeState(JSON.parse(legacy));
        if (s2) return s2;
      }
    } catch (err) { /* continue */ }
    return defaultState();
  }

  function saveLocal() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      toast("Impossible d'enregistrer dans le navigateur.");
      return false;
    }
  }

  function persist(opts) {
    opts = opts || {};
    if (!opts.fromRemote) state.updatedAt = Date.now();
    saveLocal();
    updateRemindersSnapshot();
    if (!opts.fromRemote) scheduleAutoPush();
  }

  function activeHome() {
    return state.homes.find(function (h) { return h.id === state.activeHomeId; }) || state.homes[0];
  }

  /* ===================== Photos (IndexedDB) ===================== */

  var MEDIA_DB = "carnet-entretien-media";
  var mediaDbPromise = null;

  function openMediaDB() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("no-idb"));
    if (!mediaDbPromise) {
      mediaDbPromise = new Promise(function (resolve, reject) {
        var req = window.indexedDB.open(MEDIA_DB, 1);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("photos")) {
            var store = db.createObjectStore("photos", { keyPath: "id" });
            store.createIndex("taskId", "taskId", { unique: false });
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error("idb")); };
      });
    }
    return mediaDbPromise;
  }

  function mediaRequest(mode, fn) {
    return openMediaDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction("photos", mode);
        var store = tx.objectStore("photos");
        var req = fn(store);
        tx.oncomplete = function () { resolve(req ? req.result : undefined); };
        tx.onerror = function () { reject(tx.error || new Error("tx")); };
        tx.onabort = function () { reject(tx.error || new Error("abort")); };
      });
    });
  }

  function mediaGetAll() {
    return mediaRequest("readonly", function (store) { return store.getAll(); }).catch(function () { return []; });
  }

  function mediaPut(record) {
    return mediaRequest("readwrite", function (store) { return store.put(record); });
  }

  function mediaDelete(id) {
    return mediaRequest("readwrite", function (store) { return store.delete(id); });
  }

  function allTaskIds() {
    var ids = {};
    state.homes.forEach(function (h) {
      h.tasks.forEach(function (t) { ids[t.id] = true; });
    });
    return ids;
  }

  async function loadPhotoCache() {
    photoCache = {};
    var all = await mediaGetAll();
    if (!all.length) return;
    var ids = allTaskIds();
    var tiles = [];
    all.forEach(function (rec) {
      if (!rec || !rec.id) return;
      if (!ids[rec.taskId]) { tiles.push(rec.id); return; }
      if (!photoCache[rec.taskId]) photoCache[rec.taskId] = [];
      photoCache[rec.taskId].push(rec);
    });
    tiles.forEach(function (id) { mediaDelete(id).catch(function () {}); });
    Object.keys(photoCache).forEach(function (taskId) {
      photoCache[taskId].sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    });
  }

  function photosOf(taskId) {
    return photoCache[taskId] || [];
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 1280;
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { reject(new Error("image")); return; }
          var scale = Math.min(1, max / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          var canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", 0.72));
        };
        img.onerror = function () { reject(new Error("image")); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error("read")); };
      reader.readAsDataURL(file);
    });
  }

  async function addPhoto(taskId, file) {
    var task = findTask(taskId);
    if (!task) return;
    if (!file || !/^image\//.test(file.type || "")) {
      toast("Choisis une image.");
      return;
    }
    if (photosOf(taskId).length >= MAX_PHOTOS) {
      toast("Limite de " + MAX_PHOTOS + " photos par tâche.");
      return;
    }
    try {
      var dataUrl = await compressImage(file);
      var rec = {
        id: uid(),
        homeId: state.activeHomeId,
        taskId: taskId,
        name: (file.name || "photo").slice(0, 80),
        dataUrl: dataUrl,
        createdAt: Date.now()
      };
      await mediaPut(rec);
      if (!photoCache[taskId]) photoCache[taskId] = [];
      photoCache[taskId].push(rec);
      openDetails[taskId] = true;
      render();
      toast("Photo ajoutée.");
    } catch (err) {
      toast("Impossible d'enregistrer la photo.");
    }
  }

  function findPhoto(id) {
    var keys = Object.keys(photoCache);
    for (var i = 0; i < keys.length; i++) {
      var list = photoCache[keys[i]];
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === id) return list[j];
      }
    }
    return null;
  }

  async function deletePhoto(photo) {
    if (!photo) return;
    if (!window.confirm("Supprimer cette photo ?")) return;
    try { await mediaDelete(photo.id); } catch (err) { /* continue */ }
    var list = photoCache[photo.taskId] || [];
    photoCache[photo.taskId] = list.filter(function (p) { return p.id !== photo.id; });
    currentPhoto = null;
    dom.photoDialog.close();
    render();
    toast("Photo supprimée.");
  }

  async function deletePhotosOfTasks(taskIds) {
    for (var i = 0; i < taskIds.length; i++) {
      var taskId = taskIds[i];
      var list = photosOf(taskId);
      for (var j = 0; j < list.length; j++) {
        try { await mediaDelete(list[j].id); } catch (err) { /* continue */ }
      }
      delete photoCache[taskId];
      delete openDetails[taskId];
    }
  }

  /* ===================== Affichage ===================== */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function toast(message) {
    var box = dom.toast;
    box.textContent = message;
    box.classList.add("show");
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { box.classList.remove("show"); }, 3500);
  }

  function findTask(taskId) {
    var homes = state.homes;
    for (var i = 0; i < homes.length; i++) {
      var tasks = homes[i].tasks;
      for (var j = 0; j < tasks.length; j++) {
        if (tasks[j].id === taskId) return tasks[j];
      }
    }
    return null;
  }

  function render() {
    var home = activeHome();
    var rows = sortedRows(home.tasks);
    var counts = { late: 0, soon: 0, later: 0, none: 0 };
    rows.forEach(function (row) { counts[row.status.key] += 1; });

    document.getElementById("today-line").textContent = "Aujourd'hui : " + formatDate(todayISO());
    document.getElementById("home-title").textContent = home.nom;

    renderHomeSelect();

    var summary = document.getElementById("summary");
    summary.textContent = "";
    if (counts.late) summary.appendChild(el("li", "sum-late", counts.late + " en retard"));
    summary.appendChild(el("li", "sum-soon", counts.soon + " dans le mois"));
    summary.appendChild(el("li", "sum-later", counts.later + " plus tard"));
    if (counts.none) summary.appendChild(el("li", "sum-none", counts.none + " à planifier"));

    var visible = rows.filter(function (row) {
      if (currentFilter === "all") return true;
      if (row.status.key === "late") return true;
      return row.status.key === "soon" && row.status.days <= 7;
    });

    var weekCount = rows.filter(function (row) {
      return row.status.key === "late" || (row.status.key === "soon" && row.status.days <= 7);
    }).length;

    document.getElementById("count").textContent = "(" + visible.length + ")";
    document.getElementById("week-count").textContent = weekCount ? "(" + weekCount + ")" : "";

    var list = document.getElementById("task-list");
    list.textContent = "";
    visible.forEach(function (row) { list.appendChild(taskCard(row)); });

    var empty = document.getElementById("empty-message");
    if (visible.length > 0) {
      empty.hidden = true;
    } else {
      empty.hidden = false;
      empty.textContent = "";
      if (currentFilter === "week") {
        empty.appendChild(document.createTextNode("Rien à faire cette semaine."));
        empty.appendChild(document.createElement("br"));
        empty.appendChild(document.createTextNode("Les tâches en retard et celles à faire dans les 7 jours apparaissent ici."));
      } else {
        empty.appendChild(document.createTextNode("Aucune tâche pour le moment."));
        empty.appendChild(document.createElement("br"));
        empty.appendChild(document.createTextNode("Ajoute une tâche avec le bouton ci-dessous."));
      }
    }

    document.querySelectorAll(".filters .seg").forEach(function (b) {
      var on = b.dataset.filter === currentFilter;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });

    renderTemplates();
    renderHistoryPanel(home);
    updateSyncUI();
    updateNotifUI();
    updateRemindersSnapshot();
  }

  function renderHistoryPanel(home) {
    var box = dom.historyPanel;
    if (!box) return;
    box.textContent = "";

    var byYear = {};
    var groups = [];
    home.tasks.forEach(function (task) {
      var hist = (task.history || []).slice().sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return 0;
      });
      if (!hist.length) return;
      var total = 0;
      var hasCost = false;
      hist.forEach(function (e) {
        var year = e.date.slice(0, 4);
        if (!byYear[year]) byYear[year] = { count: 0, total: 0, hasCost: false };
        byYear[year].count += 1;
        if (e.cost !== null && e.cost !== undefined) {
          byYear[year].total += e.cost;
          byYear[year].hasCost = true;
          total += e.cost;
          hasCost = true;
        }
      });
      groups.push({ task: task, entries: hist, total: total, hasCost: hasCost });
    });

    box.appendChild(el("p", "more-title", "Total des coûts par an"));
    var years = Object.keys(byYear).sort(function (a, b) { return a < b ? 1 : -1; });
    if (!years.length) {
      box.appendChild(el("p", "hist-empty", "Aucun passage noté pour l'instant. Appuie sur « Fait aujourd'hui » ou sur « + Ajouter un passage » dans une tâche."));
      return;
    }

    var yearList = el("ul", "year-list");
    years.forEach(function (year) {
      var info = byYear[year];
      var li = el("li", "year-item");
      li.appendChild(el("span", "year-label", year));
      var figures = el("div", "year-figures");
      figures.appendChild(el("div", "year-total" + (info.hasCost ? "" : " muted"), info.hasCost ? formatCost(info.total) : "Aucun coût noté"));
      figures.appendChild(el("div", "year-count", info.count + (info.count > 1 ? " passages" : " passage")));
      li.appendChild(figures);
      yearList.appendChild(li);
    });
    box.appendChild(yearList);

    /* Coût moyen par an : seulement les années qui ont au moins un coût noté. */
    var paidYears = years.filter(function (year) { return byYear[year].hasCost; });
    var totalCosts = 0;
    paidYears.forEach(function (year) { totalCosts += byYear[year].total; });
    var average = paidYears.length ? totalCosts / paidYears.length : null;
    var averageBox = el("div", "year-average");
    averageBox.appendChild(el("span", "year-average__label", "Coût moyen par an"));
    averageBox.appendChild(el("span", "year-average__value", average === null ? "Aucun coût noté" : formatCost(Math.round(average * 100) / 100)));
    box.appendChild(averageBox);
    box.appendChild(el("p", "hint year-average__hint", average === null
      ? "Ajoute un coût à un passage pour calculer la moyenne."
      : "Calculé sur " + paidYears.length + (paidYears.length > 1 ? " années avec un coût noté." : " année avec un coût noté.")));

    groups.sort(function (a, b) {
      var da = a.entries[0].date, db = b.entries[0].date;
      if (da !== db) return da < db ? 1 : -1;
      return a.task.nom.localeCompare(b.task.nom, "fr");
    });

    box.appendChild(el("p", "more-title", "Historique tâche par tâche"));
    var wrap = el("div", "hs-list");
    groups.forEach(function (group) {
      var t = group.task;
      var block = el("div", "hs-task");
      var head = el("div", "hs-head");
      head.appendChild(el("span", "hs-name", t.nom));
      var sum = group.entries.length + (group.entries.length > 1 ? " passages" : " passage") + (group.hasCost ? " · " + formatCost(group.total) : "");
      head.appendChild(el("span", "hs-sum", sum));
      block.appendChild(head);
      var ul = el("ul", "hist-list");
      group.entries.forEach(function (entry) {
        var li = el("li", "hist-item");
        var line = formatDate(entry.date);
        if (entry.cost !== null && entry.cost !== undefined) line += " · " + formatCost(entry.cost);
        li.appendChild(el("div", "hist-line", line));
        if (entry.provider) li.appendChild(el("div", "hist-sub", entry.provider));
        if (entry.note) li.appendChild(el("div", "hist-sub", entry.note));
        ul.appendChild(li);
      });
      block.appendChild(ul);
      wrap.appendChild(block);
    });
    box.appendChild(wrap);
    box.appendChild(el("p", "hint", "Pour corriger un passage, ouvre la tâche puis « Photos · Historique · Agenda »."));
  }

  function renderHomeSelect() {
    var select = dom.homeSelect;
    select.textContent = "";
    state.homes.forEach(function (h) {
      var opt = document.createElement("option");
      opt.value = h.id;
      opt.textContent = h.nom;
      select.appendChild(opt);
    });
    select.value = state.activeHomeId;
  }

  function taskCard(row) {
    var task = row.task;
    var st = row.status;
    var card = el("article", "task status-" + st.key);
    card.dataset.id = task.id;

    var head = el("div", "task-head");
    head.appendChild(el("h3", "task-name", task.nom));
    head.appendChild(el("span", "badge", st.badge));
    card.appendChild(head);

    var dates = el("div", "dates");
    dates.appendChild(dateBox("Dernier passage", task.lastDate ? formatDate(task.lastDate) : "Jamais noté", false));
    dates.appendChild(dateBox("Prochaine date", st.next ? formatDate(st.next) : "À définir", true));
    card.appendChild(dates);

    var freq = el("p", "freq");
    freq.appendChild(document.createTextNode("Fréquence : "));
    freq.appendChild(el("span", "", frequencyLabel(task.freqMonths)));
    if (task.provider) {
      freq.appendChild(document.createTextNode(" · Prestataire : "));
      freq.appendChild(el("span", "", task.provider));
    }
    card.appendChild(freq);

    if (task.note) {
      card.appendChild(el("p", "task-note", task.note));
    }

    card.appendChild(taskMore(task, st));

    var actions = el("div", "task-actions");
    actions.appendChild(actionButton("done", "Fait aujourd'hui", "btn btn-done"));
    actions.appendChild(actionButton("edit", "Modifier", "btn btn-secondary"));
    actions.appendChild(actionButton("delete", "Supprimer", "btn btn-danger"));
    card.appendChild(actions);

    return card;
  }

  function taskMore(task, st) {
    var photos = photosOf(task.id);
    var history = task.history || [];

    var more = document.createElement("details");
    more.className = "more no-print";
    if (openDetails[task.id]) more.open = true;

    var summary = document.createElement("summary");
    summary.textContent = "Photos (" + photos.length + ") · Historique (" + history.length + ") · Agenda";
    more.appendChild(summary);

    var body = el("div", "more-body");

    /* Historique */
    body.appendChild(el("p", "more-title", "Historique des passages"));
    if (history.length) {
      var total = 0;
      var hasCost = false;
      history.forEach(function (e) {
        if (e.cost !== null && e.cost !== undefined) { total += e.cost; hasCost = true; }
      });
      body.appendChild(el("p", "hist-total", history.length + (history.length > 1 ? " passages" : " passage") + (hasCost ? " · Total : " + formatCost(total) : "")));
      var ul = el("ul", "hist-list");
      history.slice().sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return 0;
      }).forEach(function (entry) {
        var li = el("li", "hist-item");
        var line1 = formatDate(entry.date);
        if (entry.cost !== null && entry.cost !== undefined) line1 += " · " + formatCost(entry.cost);
        li.appendChild(el("div", "hist-line", line1));
        if (entry.provider) {
          li.appendChild(el("div", "hist-sub", entry.provider));
        }
        if (entry.note) {
          li.appendChild(el("div", "hist-sub", entry.note));
        }
        var buttons = el("div", "hist-buttons");
        var editBtn = el("button", "btn btn-secondary btn-mini", "Modifier");
        editBtn.type = "button";
        editBtn.dataset.action = "hist-edit";
        editBtn.dataset.entryId = entry.id;
        var delBtn = el("button", "btn btn-danger btn-mini", "Retirer");
        delBtn.type = "button";
        delBtn.dataset.action = "hist-del";
        delBtn.dataset.entryId = entry.id;
        buttons.appendChild(editBtn);
        buttons.appendChild(delBtn);
        li.appendChild(buttons);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    } else {
      body.appendChild(el("p", "hist-empty", "Aucun passage enregistré pour l'instant."));
    }
    var addHist = el("button", "btn btn-secondary btn-mini", "+ Ajouter un passage");
    addHist.type = "button";
    addHist.dataset.action = "hist-add";
    body.appendChild(addHist);

    /* Photos */
    body.appendChild(el("p", "more-title", "Photos (factures, matériel…)"));
    var photosWrap = el("div", "photos");
    photos.forEach(function (photo) {
      var thumb = el("button", "photo-thumb");
      thumb.type = "button";
      thumb.dataset.action = "photo-view";
      thumb.dataset.photoId = photo.id;
      thumb.setAttribute("aria-label", "Voir la photo " + photo.name);
      var img = document.createElement("img");
      img.src = photo.dataUrl;
      img.alt = photo.name;
      img.loading = "lazy";
      thumb.appendChild(img);
      photosWrap.appendChild(thumb);
    });
    var addPhotoBtn = el("button", "btn btn-secondary btn-mini", "+ Photo");
    addPhotoBtn.type = "button";
    addPhotoBtn.dataset.action = "photo-add";
    photosWrap.appendChild(addPhotoBtn);
    body.appendChild(photosWrap);

    /* Agenda */
    body.appendChild(el("p", "more-title", "Rappel dans l'agenda"));
    var icsBtn = el("button", "btn btn-secondary btn-mini", "Ajouter le prochain rappel à l'agenda (.ics)");
    icsBtn.type = "button";
    icsBtn.dataset.action = "ics";
    if (!st.next) icsBtn.disabled = true;
    body.appendChild(icsBtn);
    if (!st.next) {
      body.appendChild(el("p", "hint", "Note un dernier passage pour calculer la date du rappel."));
    }

    more.appendChild(body);
    more.addEventListener("toggle", function () {
      openDetails[task.id] = more.open;
    });

    return more;
  }

  function dateBox(label, value, isNext) {
    var box = el("div", "date-box" + (isNext ? " next" : ""));
    box.appendChild(el("span", "date-label", label));
    box.appendChild(el("span", "date-value", value));
    return box;
  }

  function actionButton(action, text, className) {
    var b = el("button", className, text);
    b.type = "button";
    b.dataset.action = action;
    return b;
  }

  /* ===================== Actions sur les tâches ===================== */

  function recomputeLastDate(task) {
    if (!task.history || task.history.length === 0) {
      task.lastDate = null;
      return;
    }
    var max = task.history[0].date;
    task.history.forEach(function (e) {
      if (e.date > max) max = e.date;
    });
    task.lastDate = max;
  }

  function markDoneToday(task) {
    var today = todayISO();
    if (!task.history) task.history = [];
    var entry = { id: uid(), date: today, cost: null, provider: task.provider || "", note: "" };
    task.history.push(entry);
    task.lastDate = today;
    persist();
    render();
    donePending = "« " + task.nom + " » : faite aujourd'hui. Prochaine date : " + formatDate(addMonths(task.lastDate, task.freqMonths)) + ".";
    openHistory(task, entry, { afterDone: true });
  }

  function deleteTask(task) {
    if (!window.confirm("Supprimer la tâche « " + task.nom + " » ?")) return;
    var ids = [task.id];
    deletePhotosOfTasks(ids);
    state.homes.forEach(function (home) {
      home.tasks = home.tasks.filter(function (t) { return t.id !== task.id; });
    });
    persist();
    render();
    toast("Tâche supprimée.");
  }

  /* ===================== Fenêtre tâche ===================== */

  function updateCustomVisibility() {
    dom.fCustomWrap.hidden = dom.fFreq.value !== "custom";
  }

  function showFormError(message) {
    dom.formError.textContent = message;
    dom.formError.hidden = false;
  }

  function openDialog(task) {
    editingId = task ? task.id : null;
    dom.dialogTitle.textContent = task ? "Modifier la tâche" : "Ajouter une tâche";
    dom.fName.value = task ? task.nom : "";
    dom.fDate.value = task && task.lastDate ? task.lastDate : "";
    dom.fProvider.value = task ? (task.provider || "") : "";
    dom.fNote.value = task ? task.note : "";
    dom.formError.hidden = true;
    dom.formError.textContent = "";

    if (task && KNOWN_FREQS.indexOf(task.freqMonths) === -1) {
      dom.fFreq.value = "custom";
      dom.fCustom.value = String(task.freqMonths);
    } else {
      dom.fFreq.value = String(task ? task.freqMonths : 12);
      dom.fCustom.value = "";
    }
    updateCustomVisibility();

    dom.dialog.showModal();
    if (!task) dom.fName.focus();
  }

  function submitForm() {
    var nom = dom.fName.value.trim();
    if (!nom) {
      showFormError("Donne un nom à la tâche.");
      dom.fName.focus();
      return;
    }
    var lastRaw = dom.fDate.value.trim();
    if (lastRaw && !parseISO(lastRaw)) {
      showFormError("La date du dernier passage n'est pas valide.");
      dom.fDate.focus();
      return;
    }
    var freq;
    if (dom.fFreq.value === "custom") {
      var rawFreq = dom.fCustom.value.trim();
      freq = rawFreq === "" ? NaN : Number(rawFreq);
    } else {
      freq = Number(dom.fFreq.value);
    }
    if (!Number.isInteger(freq) || freq < 1 || freq > 120) {
      showFormError("Indique une fréquence entre 1 et 120 mois.");
      if (dom.fFreq.value === "custom") dom.fCustom.focus();
      return;
    }
    var note = dom.fNote.value.trim();
    var provider = dom.fProvider.value.trim().slice(0, 80);
    var wasEditing = editingId !== null;

    if (wasEditing) {
      var t = findTask(editingId);
      if (t) {
        t.nom = nom;
        t.lastDate = lastRaw || null;
        t.freqMonths = freq;
        t.note = note;
        t.provider = provider;
      }
    } else {
      activeHome().tasks.push({ id: uid(), nom: nom, lastDate: lastRaw || null, freqMonths: freq, note: note, provider: provider, history: [] });
    }

    persist();
    render();
    dom.dialog.close();
    toast(wasEditing ? "Tâche modifiée." : "Tâche ajoutée.");
  }

  /* ===================== Fenêtre historique ===================== */

  function openHistory(task, entry, opts) {
    opts = opts || {};
    historyTarget = { taskId: task.id, entryId: entry ? entry.id : null };
    dom.historyTitle.textContent = (opts.afterDone ? "Passage du " + formatDate(entry.date) : (entry ? "Modifier un passage" : "Ajouter un passage")) + " — " + task.nom;
    dom.hDate.value = entry ? entry.date : todayISO();
    dom.hCost.value = entry && entry.cost !== null && entry.cost !== undefined ? String(entry.cost) : "";
    dom.hProvider.value = entry ? entry.provider : (task.provider || "");
    dom.hNote.value = entry ? entry.note : "";
    dom.historyHint.hidden = !opts.afterDone;
    dom.historyError.hidden = true;
    dom.historyError.textContent = "";
    dom.historyDialog.showModal();
    if (opts.afterDone) dom.hCost.focus();
    else if (!entry) dom.hDate.focus();
  }

  function submitHistory() {
    var date = dom.hDate.value.trim();
    if (!date || !parseISO(date)) {
      dom.historyError.textContent = "Indique une date valide.";
      dom.historyError.hidden = false;
      dom.hDate.focus();
      return;
    }
    var costRaw = dom.hCost.value.trim();
    var cost = null;
    if (costRaw !== "") {
      var c = Number(costRaw.replace(",", "."));
      if (!Number.isFinite(c) || c < 0) {
        dom.historyError.textContent = "Indique un coût valide (0 ou plus).";
        dom.historyError.hidden = false;
        dom.hCost.focus();
        return;
      }
      cost = Math.round(c * 100) / 100;
    }
    var provider = dom.hProvider.value.trim().slice(0, 80);
    var note = dom.hNote.value.trim().slice(0, 300);

    var task = findTask(historyTarget.taskId);
    if (!task) { dom.historyDialog.close(); return; }
    if (!task.history) task.history = [];

    if (historyTarget.entryId) {
      var entry = task.history.find(function (e) { return e.id === historyTarget.entryId; });
      if (entry) {
        entry.date = date;
        entry.cost = cost;
        entry.provider = provider;
        entry.note = note;
      }
    } else {
      task.history.push({ id: uid(), date: date, cost: cost, provider: provider, note: note });
    }
    recomputeLastDate(task);
    openDetails[task.id] = true;
    persist();
    render();
    dom.historyDialog.close();
    if (donePending) {
      toast(donePending);
      donePending = null;
    } else {
      toast(historyTarget.entryId ? "Passage modifié." : "Passage ajouté.");
    }
    historyTarget = null;
  }

  function deleteHistoryEntry(task, entryId) {
    if (!window.confirm("Retirer ce passage de l'historique ?")) return;
    task.history = (task.history || []).filter(function (e) { return e.id !== entryId; });
    recomputeLastDate(task);
    openDetails[task.id] = true;
    persist();
    render();
    toast("Passage retiré.");
  }

  /* ===================== Fenêtre photo ===================== */

  function openPhoto(photo) {
    if (!photo) return;
    currentPhoto = photo;
    dom.photoImg.src = photo.dataUrl;
    dom.photoImg.alt = "Photo : " + photo.name;
    dom.photoCaption.textContent = photo.name + " · ajoutée le " + formatDateTime(photo.createdAt);
    dom.photoDialog.showModal();
  }

  /* ===================== Logements ===================== */

  function renderHomeList() {
    dom.homeList.textContent = "";
    state.homes.forEach(function (h) {
      var li = el("li", "home-item");
      li.appendChild(el("span", "home-item-name", h.nom));
      var buttons = el("div", "home-buttons");
      var rename = el("button", "btn btn-secondary btn-mini", "Renommer");
      rename.type = "button";
      rename.dataset.homeAction = "rename";
      rename.dataset.homeId = h.id;
      buttons.appendChild(rename);
      if (state.homes.length > 1) {
        var del = el("button", "btn btn-danger btn-mini", "Supprimer");
        del.type = "button";
        del.dataset.homeAction = "delete";
        del.dataset.homeId = h.id;
        buttons.appendChild(del);
      }
      li.appendChild(buttons);
      dom.homeList.appendChild(li);
    });
  }

  function openHomeDialog() {
    dom.homeError.hidden = true;
    dom.homeNew.value = "";
    renderHomeList();
    dom.homeDialog.showModal();
  }

  function addHome() {
    var nom = dom.homeNew.value.trim().slice(0, 60);
    if (!nom) {
      dom.homeError.textContent = "Donne un nom au logement.";
      dom.homeError.hidden = false;
      dom.homeNew.focus();
      return;
    }
    var home = { id: uid(), nom: nom, tasks: [] };
    state.homes.push(home);
    state.activeHomeId = home.id;
    persist();
    render();
    dom.homeDialog.close();
    toast("Logement « " + nom + " » ajouté.");
  }

  function renameHome(homeId) {
    var home = state.homes.find(function (h) { return h.id === homeId; });
    if (!home) return;
    var nom = window.prompt("Nouveau nom du logement :", home.nom);
    if (nom === null) return;
    nom = nom.trim().slice(0, 60);
    if (!nom) { toast("Le nom ne peut pas être vide."); return; }
    home.nom = nom;
    persist();
    render();
    renderHomeList();
    toast("Logement renommé.");
  }

  function deleteHome(homeId) {
    if (state.homes.length <= 1) {
      toast("Il faut garder au moins un logement.");
      return;
    }
    var home = state.homes.find(function (h) { return h.id === homeId; });
    if (!home) return;
    if (!window.confirm("Supprimer le logement « " + home.nom + " » et toutes ses tâches ?")) return;
    var taskIds = home.tasks.map(function (t) { return t.id; });
    deletePhotosOfTasks(taskIds);
    state.homes = state.homes.filter(function (h) { return h.id !== home.id; });
    if (state.activeHomeId === home.id) state.activeHomeId = state.homes[0].id;
    persist();
    render();
    renderHomeList();
    toast("Logement supprimé.");
  }

  /* ===================== Export CSV, sauvegarde et restauration JSON ===================== */

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function csvField(value) {
    return '"' + String(value === null || value === undefined ? "" : value).replace(/"/g, '""') + '"';
  }

  function lastCostOf(task) {
    var sorted = (task.history || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return 0;
    });
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].cost !== null && sorted[i].cost !== undefined) return sorted[i].cost;
    }
    return null;
  }

  function lastProviderOf(task) {
    var sorted = (task.history || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return 0;
    });
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].provider) return sorted[i].provider;
    }
    return task.provider || "";
  }

  function exportCSV() {
    var lines = [];
    lines.push(["Logement", "Nom", "Dernier passage", "Fréquence (mois)", "Prochaine date", "Statut", "Jours restants (négatif = retard)", "Prestataire", "Dernier coût (€)", "Note"].map(csvField).join(";"));
    state.homes.forEach(function (home) {
      sortedRows(home.tasks).forEach(function (row) {
        var t = row.task, st = row.status;
        var cost = lastCostOf(t);
        lines.push([
          home.nom,
          t.nom,
          t.lastDate ? formatDateShort(t.lastDate) : "",
          t.freqMonths,
          st.next ? formatDateShort(st.next) : "",
          st.label,
          st.days === null ? "" : st.days,
          lastProviderOf(t),
          cost === null ? "" : String(cost).replace(".", ","),
          t.note
        ].map(csvField).join(";"));
      });
    });
    var csv = "\uFEFF" + lines.join("\r\n") + "\r\n";
    downloadFile("carnet-entretien-" + todayISO() + ".csv", csv, "text/csv;charset=utf-8");
    toast("Fichier CSV exporté.");
  }

  function backupJSON() {
    var data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      activeHomeId: state.activeHomeId,
      homes: state.homes
    };
    downloadFile("carnet-entretien-sauvegarde-" + todayISO() + ".json", JSON.stringify(data, null, 2), "application/json");
    toast("Sauvegarde JSON exportée.");
  }

  function restoreJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      var homes = null;
      try {
        parsed = JSON.parse(String(reader.result));
        var normalized = normalizeState(parsed);
        if (!normalized) throw new Error("format");
        homes = normalized.homes;
      } catch (err) {
        toast("Fichier JSON illisible. Aucun changement.");
        return;
      }
      var currentHomes = state.homes.length;
      var currentTasks = state.homes.reduce(function (n, h) { return n + h.tasks.length; }, 0);
      var newTasks = homes.reduce(function (n, h) { return n + h.tasks.length; }, 0);
      var message = "Remplacer les " + currentHomes + " logement(s) et " + currentTasks + " tâche(s) actuels par " + homes.length + " logement(s) et " + newTasks + " tâche(s) du fichier ?";
      if (!window.confirm(message)) return;
      state.homes = homes;
      state.activeHomeId = homes[0].id;
      persist();
      render();
      toast("Sauvegarde restaurée : " + homes.length + " logement(s), " + newTasks + " tâche(s).");
    };
    reader.onerror = function () {
      toast("Impossible de lire le fichier.");
    };
    reader.readAsText(file);
  }

  /* ===================== Agenda (.ics) ===================== */

  function icsEscape(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function icsStampUTC() {
    var d = new Date();
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "T" +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + "Z";
  }

  function icsDateAtNine(iso) {
    var p = parseISO(iso);
    return p.y + pad(p.mo) + pad(p.d) + "T090000";
  }

  function buildICS(entries) {
    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Carnet d'entretien de la maison//FR",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH"
    ];
    var stamp = icsStampUTC();
    entries.forEach(function (item) {
      var t = item.task;
      var st = item.status;
      if (!st.next) return;
      var titre = "Entretien : " + t.nom;
      var descParts = ["Logement : " + item.home, "Fréquence : " + frequencyLabel(t.freqMonths)];
      if (t.provider) descParts.push("Prestataire : " + t.provider);
      if (t.note) descParts.push("Note : " + t.note);
      lines.push("BEGIN:VEVENT");
      lines.push("UID:" + icsEscape(t.id + "-" + st.next.replace(/-/g, "") + "@carnet-entretien-maison"));
      lines.push("DTSTAMP:" + stamp);
      lines.push("DTSTART:" + icsDateAtNine(st.next));
      lines.push("SUMMARY:" + icsEscape(titre));
      lines.push("DESCRIPTION:" + icsEscape(descParts.join("\n")));
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push("DESCRIPTION:" + icsEscape(titre));
      lines.push("TRIGGER:-PT0M");
      lines.push("END:VALARM");
      lines.push("END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n") + "\r\n";
  }

  function exportICSForTask(task) {
    var st = computeStatus(task, todayISO());
    if (!st.next) {
      toast("Note un dernier passage pour calculer la date du rappel.");
      return;
    }
    var ics = buildICS([{ task: task, status: st, home: activeHome().nom }]);
    downloadFile("rappel-entretien-" + st.next + ".ics", ics, "text/calendar;charset=utf-8");
    toast("Rappel agenda téléchargé. Ouvre le fichier pour l'ajouter à ton agenda.");
  }

  function exportICSAll() {
    var entries = [];
    state.homes.forEach(function (home) {
      sortedRows(home.tasks).forEach(function (row) {
        if (row.status.next) entries.push({ task: row.task, status: row.status, home: home.nom });
      });
    });
    if (!entries.length) {
      toast("Aucune date prévue. Note un dernier passage d'abord.");
      return;
    }
    var ics = buildICS(entries);
    downloadFile("carnet-entretien-rappels-" + todayISO() + ".ics", ics, "text/calendar;charset=utf-8");
    toast(entries.length + " rappel(s) téléchargé(s). Ouvre le fichier pour les ajouter à ton agenda.");
  }

  /* ===================== Notifications et rappels ===================== */

  function dueSummary() {
    var today = todayISO();
    var res = { late: 0, today: 0, week: 0 };
    state.homes.forEach(function (h) {
      h.tasks.forEach(function (t) {
        var st = computeStatus(t, today);
        if (st.key === "late") res.late += 1;
        else if (st.key === "soon") {
          if (st.days === 0) res.today += 1;
          if (st.days <= 7) res.week += 1;
        }
      });
    });
    return res;
  }

  function describeDue() {
    var d = dueSummary();
    var parts = [];
    if (d.late) parts.push(d.late + " en retard");
    if (d.today) parts.push(d.today + " à faire aujourd'hui");
    if (d.week) parts.push(d.week + " dans les 7 jours");
    return parts.join(", ");
  }

  function updateNotifUI() {
    if (!dom.notifStatus) return;
    var btn = dom.btnNotify;
    if (!("Notification" in window)) {
      dom.notifStatus.textContent = "Ce navigateur ne gère pas les notifications. Utilise l'agenda (.ics) ou l'installation de l'app.";
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    if (Notification.permission === "denied") {
      dom.notifStatus.textContent = "Notifications refusées. Autorise-les dans les réglages du site du navigateur.";
      btn.hidden = true;
      return;
    }
    if (state.settings.remind.notify && Notification.permission === "granted") {
      dom.notifStatus.textContent = "Notifications activées : tu es prévenu à l'ouverture de l'app quand une tâche est en retard ou à faire cette semaine.";
      btn.hidden = true;
      return;
    }
    dom.notifStatus.textContent = "Notifications désactivées.";
    btn.hidden = false;
  }

  async function enableNotifications() {
    if (!("Notification" in window)) {
      toast("Ce navigateur ne gère pas les notifications.");
      return;
    }
    try {
      var permission = await Notification.requestPermission();
      if (permission === "granted") {
        state.settings.remind.notify = true;
        saveLocal();
        updateNotifUI();
        toast("Notifications activées.");
        notifyIfNeeded(true);
      } else {
        state.settings.remind.notify = false;
        saveLocal();
        updateNotifUI();
        toast("Le navigateur n'a pas autorisé les notifications.");
      }
    } catch (err) {
      toast("Impossible d'activer les notifications.");
    }
  }

  async function notifyIfNeeded(force) {
    if (!("Notification" in window) || !state.settings.remind.notify) return;
    if (Notification.permission !== "granted") return;
    var today = todayISO();
    if (!force && state.settings.remind.lastNotifyDate === today) return;
    var d = dueSummary();
    if (!d.late && !d.week) return;
    var title = "Carnet d'entretien de la maison";
    var body = describeDue() + ". Ouvre le carnet pour voir les tâches.";
    var iconUrl = new URL("../icons/icon-192.png", window.location.href).href;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        var reg = await navigator.serviceWorker.ready;
        if (reg && reg.showNotification) {
          await reg.showNotification(title, { body: body, icon: iconUrl, badge: iconUrl, tag: "carnet-rappel" });
        } else {
          new Notification(title, { body: body, icon: iconUrl });
        }
      } else {
        new Notification(title, { body: body, icon: iconUrl });
      }
    } catch (err) { /* notification non affichée : on réessaiera */ }
    state.settings.remind.lastNotifyDate = today;
    saveLocal();
  }

  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    /* Le service worker commun est à la racine : il garde hors ligne les deux applications. */
    navigator.serviceWorker.register("../sw.js").then(function (reg) {
      if ("periodicSync" in reg) {
        if (navigator.permissions && navigator.permissions.query) {
          navigator.permissions.query({ name: "periodic-background-sync" }).then(function (status) {
            if (status.state === "granted") {
              reg.periodicSync.register("carnet-rappels", { minInterval: 6 * 3600 * 1000 }).catch(function () {});
            }
          }).catch(function () {});
        }
      }
    }).catch(function () {});
  }

  async function updateRemindersSnapshot() {
    if (typeof caches === "undefined") return;
    try {
      var today = todayISO();
      var items = [];
      state.homes.forEach(function (home) {
        home.tasks.forEach(function (t) {
          var st = computeStatus(t, today);
          if (st.next && (st.key === "late" || (st.key === "soon" && st.days <= 7))) {
            items.push({ home: home.nom, nom: t.nom, days: st.days });
          }
        });
      });
      var cache = await caches.open("carnet-reminders");
      await cache.put("/reminders.json", new Response(JSON.stringify({ date: today, items: items }), { headers: { "Content-Type": "application/json" } }));
    } catch (err) { /* pas grave */ }
  }

  /* ===================== Synchronisation (sauvegarde cloud par code) ===================== */

  function syncCode() {
    return (state.settings.sync.code || "").trim();
  }

  function scheduleAutoPush() {
    if (!state.settings.sync.auto || !syncCode()) return;
    if (syncTimer) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(function () {
      syncTimer = null;
      pushSync(true);
    }, 2500);
  }

  function validCode(code) {
    return /^[A-Za-z0-9_-]{8,64}$/.test(code);
  }

  function randomCode() {
    var chars = "abcdefghijkmnpqrstuvwxyz23456789";
    var bytes = new Uint8Array(20);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    var out = "cm";
    for (var j = 0; j < bytes.length; j++) out += chars[bytes[j] % chars.length];
    return out;
  }

  function applyRemote(remote) {
    var homes = sanitizeHomes(remote.homes);
    if (!homes.length) return false;
    state.homes = homes;
    var validActive = homes.some(function (h) { return h.id === remote.activeHomeId; });
    state.activeHomeId = validActive ? remote.activeHomeId : homes[0].id;
    state.updatedAt = Number(remote.updatedAt) || Date.now();
    saveLocal();
    render();
    loadPhotoCache().then(function () { render(); });
    return true;
  }

  async function pushSync(silent) {
    var code = syncCode();
    if (!code) {
      if (!silent) toast("Crée d'abord un code de sauvegarde.");
      return false;
    }
    var payload = {
      app: "carnet-entretien-maison",
      version: 2,
      updatedAt: state.updatedAt,
      activeHomeId: state.activeHomeId,
      homes: state.homes
    };
    try {
      var body = new URLSearchParams();
      body.set("key", code);
      body.set("value", JSON.stringify(payload));
      var res = await fetch(SYNC_BASE + "update", { method: "POST", body: body });
      if (!res.ok) throw new Error("HTTP " + res.status);
      var reply = null;
      try { reply = await res.json(); } catch (err) { reply = null; }
      if (!reply || reply.status !== 1) throw new Error("refus");
      state.settings.sync.lastPushAt = Date.now();
      saveLocal();
      updateSyncUI();
      if (!silent) toast("Sauvegarde envoyée.");
      return true;
    } catch (err) {
      if (!silent) toast("Envoi impossible. Vérifie la connexion et réessaie.");
      return false;
    }
  }

  async function fetchSync(code) {
    var res = await fetch(SYNC_BASE + encodeURIComponent(code) + "?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    var text = (await res.text()).trim();
    if (!text) return null;
    var data;
    try { data = JSON.parse(text); } catch (err) { return null; }
    if (!data || data.app !== "carnet-entretien-maison" || !Array.isArray(data.homes)) return null;
    return data;
  }

  async function pullSync() {
    var code = syncCode();
    if (!code) {
      toast("Entre ou crée d'abord un code de sauvegarde.");
      return;
    }
    var remote;
    try {
      remote = await fetchSync(code);
    } catch (err) {
      toast("Récupération impossible. Vérifie la connexion et réessaie.");
      return;
    }
    if (!remote) {
      toast("Aucune sauvegarde trouvée pour ce code.");
      return;
    }
    var remoteAt = Number(remote.updatedAt) || 0;
    if (remoteAt > state.updatedAt) {
      if (!window.confirm("Remplacer le carnet de ce téléphone par la sauvegarde du code ?")) return;
      applyRemote(remote);
      toast("Carnet mis à jour depuis la sauvegarde.");
    } else {
      if (window.confirm("La sauvegarde du code est plus ancienne ou identique à ce téléphone. Envoyer les données de ce téléphone vers la sauvegarde ?")) {
        await pushSync(false);
      }
    }
  }

  async function autoSyncOnStart() {
    var s = state.settings.sync;
    if (!s.auto || !s.code) return;
    try {
      var remote = await fetchSync(s.code);
      if (!remote) {
        pushSync(true);
        return;
      }
      var remoteAt = Number(remote.updatedAt) || 0;
      if (remoteAt > state.updatedAt) {
        if (applyRemote(remote)) toast("Carnet mis à jour depuis la sauvegarde.");
      } else if (state.updatedAt > remoteAt) {
        pushSync(true);
      }
    } catch (err) { /* hors ligne : on réessaiera plus tard */ }
  }

  function updateSyncUI() {
    if (!dom.syncCode) return;
    var s = state.settings.sync;
    if (document.activeElement !== dom.syncCode) dom.syncCode.value = s.code || "";
    dom.syncAuto.checked = !!s.auto;
    if (!s.code) {
      dom.syncStatus.textContent = "Aucun code. Crée un code sur ce téléphone, puis utilise le même code sur l'autre téléphone.";
      return;
    }
    var status = "Code actif. Dernier envoi : " + formatDateTime(s.lastPushAt) + ".";
    if (s.auto) status += " Envoi automatique activé.";
    dom.syncStatus.textContent = status;
  }

  function saveSyncCodeFromInput(autoPull) {
    var code = dom.syncCode.value.trim();
    if (!validCode(code)) {
      toast("Le code doit faire au moins 8 caractères (lettres, chiffres, - ou _).");
      dom.syncCode.focus();
      return;
    }
    state.settings.sync.code = code;
    state.settings.sync.auto = true;
    saveLocal();
    updateSyncUI();
    toast("Code enregistré.");
    if (autoPull) autoSyncOnStart().then(function () { updateSyncUI(); });
  }

  async function createCode() {
    var code = randomCode();
    state.settings.sync.code = code;
    state.settings.sync.auto = true;
    saveLocal();
    updateSyncUI();
    var ok = await pushSync(true);
    toast(ok ? "Code créé et sauvegarde envoyée. Note le code pour l'autre téléphone." : "Code créé. L'envoi a échoué : vérifie la connexion puis appuie sur Envoyer.");
  }

  /* ===================== Modèles par saison ===================== */

  function currentSeason() {
    var m = new Date().getMonth();
    if (m >= 2 && m <= 4) return "printemps";
    if (m >= 5 && m <= 7) return "ete";
    if (m >= 8 && m <= 10) return "automne";
    return "hiver";
  }

  function renderTemplates() {
    var wrap = document.getElementById("templates");
    if (!wrap) return;
    wrap.textContent = "";
    var cur = currentSeason();
    var order = SEASON_ORDER.slice(SEASON_ORDER.indexOf(cur)).concat(SEASON_ORDER.slice(0, SEASON_ORDER.indexOf(cur)));
    var existing = {};
    activeHome().tasks.forEach(function (t) { existing[t.nom.toLowerCase()] = true; });

    order.forEach(function (season) {
      var block = el("div", "tpl-season");
      var title = el("h3", "tpl-title");
      title.appendChild(document.createTextNode(SEASON_LABELS[season]));
      if (season === cur) {
        title.appendChild(document.createTextNode(" "));
        title.appendChild(el("span", "muted", "(en cours)"));
      }
      block.appendChild(title);

      var ul = el("ul", "tpl-list");
      SEASON_TEMPLATES[season].forEach(function (item, index) {
        var li = el("li", "tpl-item");
        var info = el("div", "tpl-info");
        info.appendChild(el("div", "tpl-name", item.nom));
        info.appendChild(el("div", "tpl-freq", frequencyLabel(item.freqMonths)));
        li.appendChild(info);
        var btn = el("button", "btn btn-secondary btn-mini", existing[item.nom.toLowerCase()] ? "Déjà présente" : "Ajouter");
        btn.type = "button";
        btn.dataset.tplSeason = season;
        btn.dataset.tplIndex = String(index);
        if (existing[item.nom.toLowerCase()]) btn.disabled = true;
        li.appendChild(btn);
        ul.appendChild(li);
      });
      block.appendChild(ul);
      wrap.appendChild(block);
    });
  }

  function addTemplate(season, index) {
    var item = SEASON_TEMPLATES[season] && SEASON_TEMPLATES[season][Number(index)];
    if (!item) return;
    var home = activeHome();
    var exists = home.tasks.some(function (t) { return t.nom.toLowerCase() === item.nom.toLowerCase(); });
    if (exists) { toast("Cette tâche est déjà dans la liste."); return; }
    home.tasks.push({ id: uid(), nom: item.nom, lastDate: null, freqMonths: item.freqMonths, note: item.note, provider: "", history: [] });
    persist();
    render();
    toast("Tâche « " + item.nom + " » ajoutée.");
  }

  /* ===================== Initialisation ===================== */

  function cacheDom() {
    dom.toast = document.getElementById("toast");
    dom.dialog = document.getElementById("task-dialog");
    dom.form = document.getElementById("task-form");
    dom.dialogTitle = document.getElementById("dialog-title");
    dom.fName = document.getElementById("f-name");
    dom.fDate = document.getElementById("f-date");
    dom.fFreq = document.getElementById("f-freq");
    dom.fCustom = document.getElementById("f-custom");
    dom.fCustomWrap = document.getElementById("f-custom-wrap");
    dom.fProvider = document.getElementById("f-provider");
    dom.fNote = document.getElementById("f-note");
    dom.formError = document.getElementById("form-error");

    dom.historyDialog = document.getElementById("history-dialog");
    dom.historyForm = document.getElementById("history-form");
    dom.historyTitle = document.getElementById("history-title");
    dom.hDate = document.getElementById("h-date");
    dom.hCost = document.getElementById("h-cost");
    dom.hProvider = document.getElementById("h-provider");
    dom.hNote = document.getElementById("h-note");
    dom.historyError = document.getElementById("history-error");
    dom.historyHint = document.getElementById("history-hint");
    dom.historyPanel = document.getElementById("history-panel");

    dom.photoDialog = document.getElementById("photo-dialog");
    dom.photoImg = document.getElementById("photo-img");
    dom.photoCaption = document.getElementById("photo-caption");

    dom.homeDialog = document.getElementById("home-dialog");
    dom.homeSelect = document.getElementById("home-select");
    dom.homeList = document.getElementById("home-list");
    dom.homeNew = document.getElementById("home-new");
    dom.homeError = document.getElementById("home-error");

    dom.filePhoto = document.getElementById("file-photo");
    dom.fileRestore = document.getElementById("file-restore");

    dom.syncCode = document.getElementById("sync-code");
    dom.syncAuto = document.getElementById("sync-auto");
    dom.syncStatus = document.getElementById("sync-status");

    dom.notifStatus = document.getElementById("notif-status");
    dom.btnNotify = document.getElementById("btn-notify");
  }

  function bindEvents() {
    document.getElementById("btn-add").addEventListener("click", function () { openDialog(null); });
    document.getElementById("btn-cancel").addEventListener("click", function () { dom.dialog.close(); });
    document.getElementById("btn-csv").addEventListener("click", exportCSV);
    document.getElementById("btn-backup").addEventListener("click", backupJSON);
    document.getElementById("btn-print").addEventListener("click", function () { window.print(); });
    document.getElementById("btn-ics-all").addEventListener("click", exportICSAll);
    document.getElementById("btn-notify").addEventListener("click", enableNotifications);

    document.getElementById("btn-restore").addEventListener("click", function () {
      dom.fileRestore.value = "";
      dom.fileRestore.click();
    });
    dom.fileRestore.addEventListener("change", function () {
      if (dom.fileRestore.files && dom.fileRestore.files[0]) restoreJSON(dom.fileRestore.files[0]);
    });

    dom.fFreq.addEventListener("change", updateCustomVisibility);
    dom.form.addEventListener("submit", function (e) {
      e.preventDefault();
      submitForm();
    });
    dom.dialog.addEventListener("click", function (e) {
      if (e.target === dom.dialog) dom.dialog.close();
    });

    /* Historique */
    dom.historyForm.addEventListener("submit", function (e) {
      e.preventDefault();
      submitHistory();
    });
    document.getElementById("h-cancel").addEventListener("click", function () {
      dom.historyDialog.close();
      historyTarget = null;
    });
    dom.historyDialog.addEventListener("click", function (e) {
      if (e.target === dom.historyDialog) {
        dom.historyDialog.close();
        historyTarget = null;
      }
    });
    dom.historyDialog.addEventListener("close", function () {
      if (donePending) {
        toast(donePending);
        donePending = null;
      }
    });

    /* Photo */
    document.getElementById("photo-close").addEventListener("click", function () {
      currentPhoto = null;
      dom.photoDialog.close();
    });
    document.getElementById("photo-delete").addEventListener("click", function () { deletePhoto(currentPhoto); });
    dom.photoDialog.addEventListener("click", function (e) {
      if (e.target === dom.photoDialog) {
        currentPhoto = null;
        dom.photoDialog.close();
      }
    });
    dom.filePhoto.addEventListener("change", function () {
      var file = dom.filePhoto.files && dom.filePhoto.files[0];
      var target = photoTargetId;
      dom.filePhoto.value = "";
      photoTargetId = null;
      if (file && target) addPhoto(target, file);
    });

    /* Logements */
    document.getElementById("btn-home-manage").addEventListener("click", openHomeDialog);
    dom.homeSelect.addEventListener("change", function () {
      state.activeHomeId = dom.homeSelect.value;
      saveLocal();
      render();
    });
    document.getElementById("home-close").addEventListener("click", function () { dom.homeDialog.close(); });
    document.getElementById("home-add").addEventListener("click", addHome);
    dom.homeNew.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        addHome();
      }
    });
    dom.homeDialog.addEventListener("click", function (e) {
      if (e.target === dom.homeDialog) dom.homeDialog.close();
    });
    dom.homeList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-home-action]");
      if (!btn) return;
      if (btn.dataset.homeAction === "rename") renameHome(btn.dataset.homeId);
      else if (btn.dataset.homeAction === "delete") deleteHome(btn.dataset.homeId);
    });

    /* Filtre */
    document.querySelectorAll(".filters .seg").forEach(function (btn) {
      btn.addEventListener("click", function () {
        currentFilter = btn.dataset.filter;
        render();
      });
    });

    /* Liste des tâches */
    document.getElementById("task-list").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-action]");
      if (!btn) return;
      var card = btn.closest(".task");
      if (!card) return;
      var task = findTask(card.dataset.id);
      if (!task) return;
      var action = btn.dataset.action;
      if (action === "done") markDoneToday(task);
      else if (action === "edit") openDialog(task);
      else if (action === "delete") deleteTask(task);
      else if (action === "hist-add") openHistory(task, null);
      else if (action === "hist-edit") {
        var entry = (task.history || []).find(function (x) { return x.id === btn.dataset.entryId; });
        if (entry) openHistory(task, entry);
      }
      else if (action === "hist-del") deleteHistoryEntry(task, btn.dataset.entryId);
      else if (action === "photo-add") {
        photoTargetId = task.id;
        dom.filePhoto.click();
      }
      else if (action === "photo-view") openPhoto(findPhoto(btn.dataset.photoId));
      else if (action === "ics") exportICSForTask(task);
    });

    /* Modèles */
    document.getElementById("templates").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-tpl-season]");
      if (!btn) return;
      addTemplate(btn.dataset.tplSeason, btn.dataset.tplIndex);
    });

    /* Synchro */
    document.getElementById("btn-sync-save").addEventListener("click", function () { saveSyncCodeFromInput(true); });
    document.getElementById("btn-sync-create").addEventListener("click", createCode);
    document.getElementById("btn-sync-push").addEventListener("click", function () { pushSync(false); });
    document.getElementById("btn-sync-pull").addEventListener("click", pullSync);
    dom.syncAuto.addEventListener("change", function () {
      state.settings.sync.auto = dom.syncAuto.checked;
      saveLocal();
      updateSyncUI();
      if (state.settings.sync.auto && syncCode()) scheduleAutoPush();
    });
    dom.syncCode.addEventListener("change", function () {
      var code = dom.syncCode.value.trim();
      if (/^[A-Za-z0-9_-]{8,64}$/.test(code)) {
        state.settings.sync.code = code;
        saveLocal();
        updateSyncUI();
      }
    });

    /* Installation PWA */
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      var btn = document.getElementById("btn-install");
      if (btn) btn.hidden = false;
    });
    window.addEventListener("appinstalled", function () {
      deferredPrompt = null;
      var btn = document.getElementById("btn-install");
      if (btn) btn.hidden = true;
      toast("Application installée.");
    });
    document.getElementById("btn-install").addEventListener("click", function () {
      var btn = document.getElementById("btn-install");
      if (!deferredPrompt) { btn.hidden = true; return; }
      deferredPrompt.prompt();
      deferredPrompt = null;
      btn.hidden = true;
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) notifyIfNeeded(false);
    });
  }

  async function init() {
    cacheDom();
    state = loadState();
    await loadPhotoCache();
    bindEvents();
    render();
    registerSW();
    autoSyncOnStart();
    notifyIfNeeded(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
