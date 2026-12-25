/**
 * YAPIKA FM 107.8 — Google Apps Script backend
 *
 * Deployment:
 * 1. Create/open a Google Spreadsheet.
 * 2. Extensions > Apps Script, paste this file.
 * 3. Project Settings > Script properties:
 *    SPREADSHEET_ID = spreadsheet ID
 *    ADMIN_PIN = strong operator PIN
 *    STATE_CACHE_SECONDS = 5 (optional)
 * 4. Deploy > New deployment > Web app > Execute as Me > Anyone.
 * 5. Copy /exec URL into config.js for all clients.
 */

var SHEETS = {
  Settings: ["key", "value", "updated_at", "updated_by"],
  Tracks: [
    "track_id",
    "title",
    "category",
    "source_type",
    "audio_url",
    "duration",
    "sort_order",
    "is_active",
    "created_at",
    "updated_at",
  ],
  Visitors: [
    "visit_id",
    "visitor_name",
    "session_id",
    "visited_at",
    "user_agent_ringkas",
  ],
  Presence: ["session_id", "visitor_name", "last_seen", "user_agent_ringkas"],
  Messages: [
    "message_id",
    "message_text",
    "created_at",
    "published_at",
    "status",
    "created_by",
  ],
  Playback: [
    "command_id",
    "action",
    "track_id",
    "volume",
    "created_at",
    "created_by",
    "status",
    "current_position",
    "started_at",
  ],
  AdminLog: ["timestamp", "admin_id", "action", "details"],
};

function doGet(e) {
  var p = e && e.parameter ? e.parameter : {};
  var result;
  try {
    if (p.action === "visit") {
      logVisit_(p.name, p.sessionId, p.ua);
      result = { ok: true };
    } else if (p.action === "heartbeat") {
      heartbeat_(p.name, p.sessionId, p.ua);
      result = { ok: true, activeListeners: activeListeners_() };
    } else {
      result = { ok: true, state: readState_() };
    }
  } catch (err) {
    result = {
      ok: false,
      error: String(err && err.message ? err.message : err),
    };
  }
  return jsonOutput_(result, p.callback);
}

function doPost(e) {
  var input = {};
  try {
    input = JSON.parse(
      e.postData && e.postData.contents ? e.postData.contents : "{}",
    );
  } catch (err) {
    return jsonOutput_({ ok: false, error: "Invalid JSON" });
  }
  try {
    if (input.action === "login") {
      var pin =
        PropertiesService.getScriptProperties().getProperty("ADMIN_PIN");
      if (!pin || String(input.pin || "") !== String(pin)) {
        return jsonOutput_({ ok: false, error: "PIN tidak sesuai" });
      }
      var token = Utilities.getUuid();
      PropertiesService.getScriptProperties().setProperty(
        "ADMIN_TOKEN_" + token,
        String(Date.now() + 24 * 60 * 60 * 1000),
      );
      return jsonOutput_({ ok: true, token: token });
    }
    requireAdmin_(input.token);
    if (input.action === "resetMessages") {
      resetMessages_();
      ensureSheet_("AdminLog").appendRow([
        new Date(),
        "admin",
        "resetMessages",
        "Published message history cleared",
      ]);
      return jsonOutput_({ ok: true });
    } else if (input.action === "saveState") {
      saveState_(input.state || {});
      return jsonOutput_({ ok: true });
    }
    return jsonOutput_({ ok: false, error: "Unknown action" });
  } catch (err) {
    return jsonOutput_({
      ok: false,
      error: String(err && err.message ? err.message : err),
    });
  }
}

function requireAdmin_(token) {
  if (!token) throw new Error("Autentikasi diperlukan");
  var props = PropertiesService.getScriptProperties();
  var expiry = props.getProperty("ADMIN_TOKEN_" + token);
  if (!expiry || Number(expiry) < Date.now())
    throw new Error("Sesi admin kedaluwarsa");
}

function jsonOutput_(value, callback) {
  var json = JSON.stringify(value);
  if (callback) {
    return ContentService.createTextOutput(
      String(callback).replace(/[^a-zA-Z0-9_]/g, "") + "(" + json + ");",
    ).setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function getSpreadsheet_() {
  var id =
    PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (!id) throw new Error("SPREADSHEET_ID belum dikonfigurasi");
  return SpreadsheetApp.openById(id);
}

function ensureSheet_(name) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  var headers = SHEETS[name];
  if (!sh.getLastRow()) sh.appendRow(headers);
  // Sheet lama: lengkapi judul kolom baru tanpa mengubah data.
  else if (sh.getLastColumn() < headers.length)
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sh;
}

function objectRows_(sh) {
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var obj = {};
    for (var c = 0; c < headers.length; c++)
      obj[String(headers[c])] = values[i][c];
    if (
      !values[i].every(function (v) {
        return v === "";
      })
    )
      rows.push(obj);
  }
  return rows;
}

function readState_() {
  var trackSh = ensureSheet_("Tracks");
  var tracks = objectRows_(trackSh)
    .filter(function (t) {
      return (
        String(t.is_active) !== "false" &&
        t.source_type !== "file" &&
        /^https:\/\/[^ ]+\.[^ ]+/i.test(String(t.audio_url || ""))
      );
    })
    .map(function (t) {
      return {
        track_id: String(t.track_id || ""),
        title: String(t.title || "").slice(0, 120),
        category: t.category === "jingle" ? "jingle" : "program",
        source_type: t.source_type === "file" ? "file" : "url",
        audio_url: String(t.audio_url || "").slice(0, 2000),
        duration: String(t.duration || ""),
        sort_order: Number(t.sort_order || 0),
        is_active: true,
      };
    })
    .sort(function (a, b) {
      return Number(a.sort_order) - Number(b.sort_order);
    });

  var settings = {
    volume: 85,
    autoNext: true,
    loopPlaylist: true,
    jingleInterval: 1,
    insertJingle: true,
    stationName: "YAPIKA FM",
    tagline: "Biasa Tapi Banyak Guna",
    pollInterval: 5,
    senderName: "YAPIKA FM",
  };
  var settingRows = objectRows_(ensureSheet_("Settings"));
  settingRows.forEach(function (r) {
    if (r.value !== "") settings[r.key] = parseSetting_(r.value);
  });
  if (settings.whatsappNumber) {
    settings.whatsappNumber = String(settings.whatsappNumber).replace(
      /[^0-9]/g,
      "",
    );
  }

  var playback = objectRows_(ensureSheet_("Playback"));
  var command = {
    action: "stop",
    trackId: null,
    volume: Number(settings.volume || 85),
    version: 0,
  };
  if (playback.length) {
    var last = playback[playback.length - 1];
    command = {
      action: String(last.action || "stop"),
      trackId: String(last.track_id || ""),
      volume: Number(last.volume || settings.volume || 85),
      version: Number(new Date(last.created_at).getTime()) || playback.length,
      current_position: Number(last.current_position) || 0,
      started_at: toIso_(last.started_at),
    };
  }
  var messageRows = objectRows_(ensureSheet_("Messages")).filter(function (m) {
    return m.status === "published";
  });
  var messages = messageRows.slice(-300).map(function (m, i) {
    var publishedAt = m.published_at || m.created_at;
    return {
      id: String(m.message_id || "legacy-" + i),
      text: String(m.message_text || "").slice(0, 500),
      senderName: safeSenderName_(m.created_by),
      publishedAt: publishedAt instanceof Date
        ? publishedAt.toISOString()
        : String(publishedAt || ""),
    };
  });
  var message = messages.length
    ? {
        text: messages[messages.length - 1].text,
        version: new Date(messages[messages.length - 1].publishedAt).getTime() || messageRows.length,
        createdBy: messages[messages.length - 1].senderName,
        message_id: messages[messages.length - 1].id,
        id: messages[messages.length - 1].id,
      }
    : { text: "", version: 0, createdBy: "" };
  var visitors = objectRows_(ensureSheet_("Visitors"));
  var unique = {};
  visitors.forEach(function (v) {
    if (v.session_id) unique[String(v.session_id)] = true;
  });
  return {
    serverTime: Date.now(),
    tracks: tracks,
    settings: settings,
    command: command,
    message: message,
    messages: messages,
    activeListeners: activeListeners_(),
    visitors: visitors.length,
    uniqueVisitors: Object.keys(unique).length,
  };
}

// Google Sheets bisa mengubah teks tanggal menjadi objek Date.
function toIso_(value) {
  return value instanceof Date ? value.toISOString() : String(value || "");
}

function parseSetting_(value) {
  var text = String(value);
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return text;
}

function saveState_(state) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    saveStateLocked_(state);
  } finally {
    lock.releaseLock();
  }
}

function saveStateLocked_(state) {
  if (!state || typeof state !== "object") throw new Error("State tidak valid");
  requireArray_(state.tracks, "tracks");
  var tracks = state.tracks.slice(0, 500);
  var now = new Date();
  // Semua baris disiapkan dan divalidasi dulu, baru ditulis sekaligus.
  var trackRows = tracks.map(function (t, i) {
    var id = String(t.track_id || t.id || Utilities.getUuid()).slice(0, 80);
    var title = String(t.title || "")
      .trim()
      .slice(0, 120);
    var category = t.category === "jingle" ? "jingle" : "program";
    var source = t.source_type === "file" ? "file" : "url";
    var url = String(t.audio_url || "").trim();
    if (source === "file")
      throw new Error(
        "File lokal tidak dapat disimpan sebagai track bersama. Gunakan URL HTTPS publik.",
      );
    if (!/^https:\/\/[^ ]+\.[^ ]+/i.test(url))
      throw new Error("URL track harus HTTPS");
    return [
      id,
      title,
      category,
      source,
      url,
      String(t.duration || "").slice(0, 20),
      i,
      1,
      now,
      now,
    ];
  });
  replaceRows_(ensureSheet_("Tracks"), [SHEETS.Tracks].concat(trackRows));

  var settings = state.settings || {};
  var settingRows = [["key", "value", "updated_at", "updated_by"]];
  settingRows.push([
    "volume",
    String(Math.max(0, Math.min(100, Number(settings.volume || 85)))),
    now,
    "admin",
  ]);
  settingRows.push([
    "autoNext",
    settings.autoNext === false ? "false" : "true",
    now,
    "admin",
  ]);
  settingRows.push([
    "loopPlaylist",
    settings.loopPlaylist === false ? "false" : "true",
    now,
    "admin",
  ]);
  settingRows.push([
    "jingleInterval",
    String(Math.max(1, Math.min(100, Math.floor(Number(settings.jingleInterval) || 1)))),
    now,
    "admin",
  ]);
  settingRows.push([
    "insertJingle",
    settings.insertJingle === false ? "false" : "true",
    now,
    "admin",
  ]);
  settingRows.push([
    "stationName",
    String(settings.stationName || "YAPIKA FM").slice(0, 80),
    now,
    "admin",
  ]);
  settingRows.push([
    "tagline",
    String(settings.tagline || "Biasa Tapi Banyak Guna").slice(0, 120),
    now,
    "admin",
  ]);
  settingRows.push([
    "pollInterval",
    String(Math.max(3, Math.min(60, Number(settings.pollInterval || 5)))),
    now,
    "admin",
  ]);
  settingRows.push([
    "whatsappNumber",
    String(settings.whatsappNumber || "").replace(/[^0-9]/g, "").slice(0, 20),
    now,
    "admin",
  ]);
  settingRows.push([
    "senderName",
    String(settings.senderName || "YAPIKA FM")
      .replace(/[<>&]/g, "")
      .trim()
      .slice(0, 80),
    now,
    "admin",
  ]);
  ["city", "programs", "adzanOn", "adzanUrl", "adzanSubuhUrl", "adzanDuration", "adzanSubuhDuration", "liveId"].forEach(function (key) {
    var value = settings[key] === undefined ? "" : String(settings[key]).slice(0, 40000);
    settingRows.push([key, value, now, "admin"]);
  });
  replaceRows_(ensureSheet_("Settings"), settingRows);

  var command = state.command || {};
  if (["play", "pause", "stop"].indexOf(command.action) >= 0) {
    var playbackSh = ensureSheet_("Playback");
    var playbackRows = objectRows_(playbackSh);
    var latestCommand = playbackRows.length
      ? playbackRows[playbackRows.length - 1]
      : null;
    var actionChanged =
      !latestCommand ||
      String(latestCommand.action) !== String(command.action) ||
      String(latestCommand.track_id) !== String(command.trackId || "") ||
      Number(latestCommand.volume) !==
        Number(command.volume || settings.volume || 85) ||
      Number(latestCommand.current_position || 0) !==
        Number(command.current_position || 0) ||
      toIso_(latestCommand.started_at) !== String(command.started_at || "");
    if (actionChanged) {
      playbackSh.appendRow([
        Utilities.getUuid(),
        command.action,
        String(command.trackId || "").slice(0, 80),
        Number(command.volume || settings.volume || 85),
        now,
        "admin",
        "executed",
        Number(command.current_position) || 0,
        String(command.started_at || ""),
      ]);
    }
  }
  var message = state.message || {};
  if (message.text) {
    var messageSh = ensureSheet_("Messages");
    var messageRows = objectRows_(messageSh).filter(function (m) {
      return m.status === "published";
    });
    var latestMessage = messageRows.length
      ? messageRows[messageRows.length - 1]
      : null;
    var messageId = String(
      message.message_id || message.id || message.version || "",
    ).slice(0, 80);
    if (!latestMessage || String(latestMessage.message_id) !== messageId) {
      messageSh.appendRow([
        messageId || Utilities.getUuid(),
        String(message.text).trim().slice(0, 500),
        now,
        message.publishedAt || now,
        "published",
        safeSenderName_(message.senderName || message.createdBy),
      ]);
    }
  }
  ensureSheet_("AdminLog").appendRow([
    now,
    "admin",
    "saveState",
    "tracks=" + tracks.length,
  ]);
}

// Menimpa isi sheet tanpa mengosongkannya lebih dulu, sehingga pembaca
// tidak mendapati playlist kosong saat penyimpanan sedang berjalan.
function replaceRows_(sh, rows) {
  var extra = rows.length - sh.getMaxRows();
  if (extra > 0) sh.insertRowsAfter(sh.getMaxRows(), extra);
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  var lastRow = sh.getLastRow();
  if (lastRow > rows.length) {
    sh
      .getRange(rows.length + 1, 1, lastRow - rows.length, sh.getLastColumn())
      .clearContent();
  }
  SpreadsheetApp.flush();
}

function requireArray_(value, name) {
  if (!Array.isArray(value)) throw new Error(name + " harus berupa array");
}

function logVisit_(name, sessionId, ua) {
  var cleanName = String(name || "Pengunjung")
    .replace(/[<>&]/g, "")
    .trim()
    .slice(0, 60);
  var sid = String(sessionId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 80);
  if (!sid) throw new Error("Session ID diperlukan");
  var sh = ensureSheet_("Visitors");
  var rows = sh.getDataRange().getValues();
  var now = Date.now();
  if (rows.length > 1) {
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][2]) === sid) {
        var previous =
          rows[i][3] instanceof Date
            ? rows[i][3].getTime()
            : new Date(rows[i][3]).getTime();
        if (!isNaN(previous) && now - previous < 10000) return;
      }
    }
  }
  sh.appendRow([
    Utilities.getUuid(),
    cleanName || "Pengunjung",
    sid,
    new Date(),
    String(ua || "").slice(0, 180),
  ]);
}

function heartbeat_(name, sessionId, ua) {
  var sid = String(sessionId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 80);
  if (!sid) throw new Error("Session ID diperlukan");
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var sh = ensureSheet_("Presence");
    var rows = sh.getDataRange().getValues();
    var cleanName = String(name || "Pengunjung")
      .replace(/[<>&]/g, "")
      .trim()
      .slice(0, 60);
    var now = new Date();
    var pruneBefore = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    for (var stale = rows.length - 1; stale >= 1; stale--) {
      var seenAt = rows[stale][2] instanceof Date
        ? rows[stale][2].getTime()
        : new Date(rows[stale][2]).getTime();
      if (isNaN(seenAt) || seenAt < pruneBefore) {
        sh.deleteRow(stale + 1);
        rows.splice(stale, 1);
      }
    }
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === sid) {
        sh.getRange(i + 1, 2, 1, 3).setValues([
          [cleanName || "Pengunjung", now, String(ua || "").slice(0, 180)],
        ]);
        return;
      }
    }
    sh.appendRow([
      sid,
      cleanName || "Pengunjung",
      now,
      String(ua || "").slice(0, 180),
    ]);
  } finally {
    lock.releaseLock();
  }
}

function activeListeners_() {
  var sh = ensureSheet_("Presence");
  var rows = sh.getDataRange().getValues();
  var cutoff = Date.now() - 90 * 1000;
  var count = 0;
  for (var i = 1; i < rows.length; i++) {
    var lastSeen =
      rows[i][2] instanceof Date
        ? rows[i][2].getTime()
        : new Date(rows[i][2]).getTime();
    if (!isNaN(lastSeen) && lastSeen >= cutoff) count++;
  }
  return count;
}

function resetMessages_() {
  var sh = ensureSheet_("Messages");
  if (sh.getLastRow() > 1) {
    sh
      .getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn())
      .clearContent();
  }
}

function safeSenderName_(value) {
  var name = String(value || "")
    .replace(/[<>&]/g, "")
    .trim()
    .slice(0, 80);
  if (!name || /^\+?[\d\s().-]{8,}$/.test(name)) return "YAPIKA FM";
  return name;
}
