
      const KEY = "yapika_fm_state_v3",
        API = "yapika_fm_api_url",
        TOKEN = "yapika_fm_admin_token";
      let s = load(),
        authToken = sessionStorage.getItem(TOKEN) || "",
        syncTimer = null,
        saveQueue = Promise.resolve(),
        pendingSaves = 0,
        saveRevision = 0,
        validatedAudio = null,
        audioTestRevision = 0,
        draggedTrackId = "";
      function load() {
        try {
          const saved = JSON.parse(localStorage.getItem(KEY));
          if (!saved) return defaultState();
          saved.tracks = (Array.isArray(saved.tracks) ? saved.tracks : [])
            .filter(
              (track) =>
                track.source_type !== "file" &&
                /^https:\/\//i.test(track.audio_url || track.url || ""),
            )
            .map((track) => ({
              ...track,
              track_id: track.track_id || track.id || uid("trk"),
              audio_url: track.audio_url || track.url || "",
              source_type: "url",
            }));
          return saved;
        } catch {
          return defaultState();
        }
      }
      function defaultState() {
        return {
          tracks: [],
          settings: {
            volume: 85,
            autoNext: true,
            loopPlaylist: true,
            insertJingle: true,
            jingleInterval: 1,
            stationName: "YAPIKA FM",
            tagline: "Biasa Tapi Banyak Guna",
            pollInterval: 5,
            whatsappNumber: "",
            senderName: "YAPIKA FM",
          },
          command: { action: "stop", trackId: null, version: 0 },
          message: { text: "", version: 0 },
          messages: [],
          visitors: 0,
          uniqueVisitors: 0,
          activeListeners: 0,
        };
      }
      const $ = (id) => document.getElementById(id);
      let clockOffset = 0, timeline = null;
      const serverNow = () => Date.now() + clockOffset;
      const remember = () => (timeline = JSON.parse(JSON.stringify(s)));
      const orderKey = (x) => JSON.stringify([(x.tracks || []).map((t) => [YapikaRadio.id(t), t.duration, t.category]), x.settings?.loopPlaylist, x.settings?.autoNext, x.settings?.insertJingle, x.settings?.jingleInterval]);
      // Saat playlist/pengaturan berubah ketika mengudara, pertahankan lagu dan posisinya.
      function reanchor() {
        if (!timeline || s.command?.action !== "play" || s.command.version !== timeline.command?.version || orderKey(s) === orderKey(timeline)) return;
        const r = YapikaRadio.now(timeline, serverNow());
        if (!r) return;
        const same = s.tracks.find((t) => YapikaRadio.id(t) === YapikaRadio.id(r.track));
        const old = timeline.tracks.findIndex((t) => YapikaRadio.id(t) === YapikaRadio.id(r.track));
        const track = same || s.tracks[old % s.tracks.length];
        if (!track) return;
        s.command = { ...s.command, trackId: YapikaRadio.id(track), current_position: same ? r.position : 0, started_at: new Date(serverNow()).toISOString(), version: Date.now() };
      }
      function save() {
        localStorage.setItem(KEY, JSON.stringify(s));
        render();
      }
      function toast(msg) {
        $("toast").textContent = msg;
        $("toast").classList.add("show");
        clearTimeout(toast.timer);
        toast.timer = setTimeout(
          () => $("toast").classList.remove("show"),
          3000,
        );
      }
      function uid(prefix) {
        return (
          prefix +
          "_" +
          Date.now().toString(36) +
          "_" +
          Math.random().toString(36).slice(2, 8)
        );
      }
      function endpoint() {
        return localStorage.getItem(API) || window.YAPIKA_CONFIG?.apiUrl || "";
      }
      function jsonp(url) {
        return new Promise((resolve, reject) => {
          const cb = "yadm_" + Math.random().toString(36).slice(2),
            sc = document.createElement("script");
          const tm = setTimeout(() => {
            delete window[cb];
            sc.remove();
            reject(Error("Timeout backend"));
          }, 10000);
          window[cb] = (d) => {
            clearTimeout(tm);
            delete window[cb];
            sc.remove();
            resolve(d);
          };
          sc.onerror = () => {
            clearTimeout(tm);
            delete window[cb];
            sc.remove();
            reject(Error("Backend tidak dapat dijangkau"));
          };
          sc.src = url + (url.includes("?") ? "&" : "?") + "callback=" + cb;
          document.body.append(sc);
        });
      }
      async function post(payload) {
        const u = endpoint();
        if (!u) throw Error("Endpoint belum dikonfigurasi");
        payload.token = authToken;
        const r = await fetch(u, {
          method: "POST",
          mode: "cors",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload),
        });
        if (!r.ok) throw Error("HTTP " + r.status);
        const d = await r.json();
        if (!d.ok) throw Error(d.error || "Permintaan ditolak");
        return d;
      }
      async function login() {
        if (!endpoint()) {
          $("loginStatus").textContent =
            "Endpoint backend belum dikonfigurasi. Login admin mode lokal dinonaktifkan demi keamanan.";
          return;
        }
        const pin = $("pin").value.trim();
        if (!pin) {
          $("loginStatus").textContent = "PIN wajib diisi.";
          return;
        }
        $("loginBtn").disabled = true;
        try {
          const d = await post({ action: "login", pin });
          authToken = d.token;
          sessionStorage.setItem(TOKEN, authToken);
          $("loginStatus").textContent = "Autentikasi server berhasil.";
          await openApp();
        } catch (e) {
          $("loginStatus").textContent = e.message;
        } finally {
          $("loginBtn").disabled = false;
        }
      }
      async function openApp() {
        $("connection").textContent = endpoint()
          ? "Memeriksa koneksi backend..."
          : "Belum ada backend. Mode lokal hanya menyimpan data di browser ini.";
        await refreshBackend();
        $("login").classList.add("hidden");
        $("app").classList.remove("hidden");
        render();
        setupPolling();
      }
      $("loginBtn").onclick = login;
      $("pin").addEventListener("keydown", (e) => {
        if (e.key === "Enter") login();
      });
      $("logout").onclick = () => {
        authToken = "";
        sessionStorage.removeItem(TOKEN);
        location.reload();
      };
      function render() {
        $("visits").textContent = s.visitors || 0;
        $("uniqueVisitors").textContent = s.uniqueVisitors || 0;
        $("activeListeners").textContent = s.activeListeners || 0;
        $("totalTracks").textContent = (s.tracks || []).length;
        $("studioStatus").textContent =
          s.command?.action === "play"
            ? "ON AIR"
            : s.command?.action === "pause"
              ? "PAUSED"
              : "STANDBY";
        $("volume").value = s.settings?.volume ?? 85;
        $("volLabel").textContent = $("volume").value + "%";
        $("loopPlaylist").checked = s.settings?.loopPlaylist !== false;
        $("autoNext").checked = s.settings?.autoNext !== false;
        $("insertJingle").checked = s.settings?.insertJingle !== false;
        if (document.activeElement !== $("jingleInterval"))
          $("jingleInterval").value = Math.max(
            1,
            Number(s.settings?.jingleInterval) || 1,
          );
        if (document.activeElement !== $("waNumber"))
          $("waNumber").value = s.settings?.whatsappNumber || "";
        if (document.activeElement !== $("senderName"))
          $("senderName").value = s.settings?.senderName || "YAPIKA FM";
        const sel = $("playSelect"),
          old = sel.value;
        sel.innerHTML = "";
        (s.tracks || []).forEach((t) => {
          const o = document.createElement("option");
          o.value = t.track_id || t.id;
          o.textContent =
            t.title + (t.category === "jingle" ? " · Jingle" : "");
          sel.append(o);
        });
        const activeTrackId = s.command?.trackId;
        if ([...sel.options].some((o) => o.value === old)) sel.value = old;
        else if (
          [...sel.options].some((o) => o.value === String(activeTrackId || ""))
        )
          sel.value = activeTrackId;
        refreshPlaybackCard();
        const q = ($("trackSearch").value || "").toLowerCase(),
          filter = $("trackFilter").value,
          list = $("playlist");
        list.innerHTML = "";
        (s.tracks || [])
          .filter(
            (t) =>
              (!q || (t.title || "").toLowerCase().includes(q)) &&
              (!filter || t.category === filter),
          )
          .forEach((t) => {
            const i = s.tracks.indexOf(t),
              id = String(t.track_id || t.id || ""),
              onAir =
                s.command?.action === "play" &&
                YapikaRadio.id(activeTrack()) === id,
              el = document.createElement("div");
            el.className = "item" + (onAir ? " on-air" : "");
            el.draggable = true;
            el.innerHTML =
              '<div class="meta"><b></b><small></small></div><span class="pill"></span><button class="btn copy">Salin</button><button class="btn edit">Edit</button><button class="btn up">↑</button><button class="btn down">↓</button><button class="btn red del">Hapus</button>';
            el.querySelector("b").textContent = t.title;
            el.querySelector("small").textContent =
              (t.category === "jingle" ? "JINGLE" : "PROGRAM") +
              " · " +
              (Number(t.duration) > 0 ? formatTime(t.duration) + " · " : "") +
              (t.audio_url ? "URL HTTPS" : "SUMBER BELUM VALID");
            el.querySelector(".pill").textContent =
              onAir
                ? "ON AIR"
                : t.category === "jingle"
                  ? "JINGLE"
                  : "PROGRAM";
            if (onAir) el.querySelector(".pill").classList.add("on-air-label");
            el.querySelector(".edit").onclick = () => editTrack(i);
            el.querySelector(".copy").onclick = () => duplicateTrack(i);
            el.querySelector(".up").onclick = () => move(i, -1);
            el.querySelector(".down").onclick = () => move(i, 1);
            el.querySelector(".del").onclick = () => removeTrack(i);
            el.ondragstart = (event) => {
              draggedTrackId = id;
              el.classList.add("dragging");
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", id);
            };
            el.ondragend = () => {
              draggedTrackId = "";
              el.classList.remove("dragging");
              list
                .querySelectorAll(".drop-target")
                .forEach((row) => row.classList.remove("drop-target"));
            };
            el.ondragover = (event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              el.classList.add("drop-target");
            };
            el.ondragleave = (event) => {
              if (!el.contains(event.relatedTarget))
                el.classList.remove("drop-target");
            };
            el.ondrop = (event) => {
              event.preventDefault();
              el.classList.remove("drop-target");
              reorderTrack(draggedTrackId, id);
            };
            list.append(el);
          });
        if (!list.children.length)
          list.innerHTML = '<p class="muted">Tidak ada track yang cocok.</p>';
        const messages = Array.isArray(s.messages) ? s.messages : [];
        const adminMessages = $("adminMessages");
        adminMessages.replaceChildren();
        if (!messages.length) {
          const empty = document.createElement("p");
          empty.className = "muted";
          empty.textContent = "Belum ada riwayat salam.";
          adminMessages.append(empty);
        } else {
          messages
            .slice()
            .reverse()
            .slice(0, 5)
            .forEach((message) => {
              const row = document.createElement("div");
              row.className = "item";
              const content = document.createElement("div");
              content.className = "meta";
              const name = document.createElement("b");
              name.textContent = message.senderName || "YAPIKA FM";
              const text = document.createElement("small");
              text.textContent = message.text || "";
              content.append(name, text);
              row.append(content);
              adminMessages.append(row);
            });
        }
        $("apiUrl").value = endpoint();
      }
      const onAirNow = () => YapikaRadio.now(s, serverNow());
      function currentPosition() {
        return onAirNow()?.position || 0;
      }
      function activeTrack() {
        return onAirNow()?.track;
      }
      function refreshPlaybackCard() {
        const track = activeTrack(),
          duration = Number(track?.duration) || 0,
          command = s.command || {},
          isPlaying = command.action === "play",
          position = Math.min(
            duration > 0 ? duration : Number.MAX_SAFE_INTEGER,
            currentPosition(command),
          );
        $("activeTrackTitle").textContent =
          track?.title || "Belum ada track aktif";
        $("activeTrackCategory").textContent = track
          ? (track.category === "jingle" ? "JINGLE / STATION ID" : "PROGRAM") +
            (isPlaying
              ? " · ON AIR"
              : command.action === "pause"
                ? " · JEDA"
                : " · STANDBY")
          : "STANDBY";
        const progress = $("playbackProgress");
        progress.max = duration > 0 ? String(duration) : "0";
        progress.disabled = duration <= 0 || !track;
        if (document.activeElement !== progress)
          progress.value = String(duration > 0 ? position : 0);
        $("playbackTime").textContent =
          duration > 0
            ? formatTime(position) + " / " + formatTime(duration)
            : "--:-- / --:--";
      }
      function formatTime(seconds) {
        const total = Math.max(0, Math.floor(Number(seconds) || 0));
        return (
          String(Math.floor(total / 60)).padStart(2, "0") +
          ":" +
          String(total % 60).padStart(2, "0")
        );
      }
      setInterval(refreshPlaybackCard, 1000);
      async function syncSave() {
        reanchor();
        remember();
        localStorage.setItem(KEY, JSON.stringify(s));
        render();
        if (!endpoint()) {
          $("broadcastStatus").textContent =
            "Tersimpan di browser ini saja. Konfigurasikan backend untuk menyimpan playlist bersama.";
          $("broadcastStatus").className = "status";
          return false;
        }
        const snapshot = JSON.parse(JSON.stringify(s));
        pendingSaves++;
        saveRevision++;
        const request = saveQueue
          .catch(() => {})
          .then(() => post({ action: "saveState", state: snapshot }));
        saveQueue = request;
        try {
          await request;
          $("broadcastStatus").textContent = "Sinkronisasi backend berhasil.";
          $("broadcastStatus").className = "status success";
          return true;
        } catch (e) {
          $("broadcastStatus").textContent = "Sinkronisasi gagal: " + e.message;
          $("broadcastStatus").className = "status";
          return false;
        } finally {
          pendingSaves--;
        }
      }
      function move(i, d) {
        const n = i + d;
        if (n < 0 || n >= s.tracks.length) return;
        s.tracks[i].sort_order = n;
        s.tracks[n].sort_order = i;
        [s.tracks[i], s.tracks[n]] = [s.tracks[n], s.tracks[i]];
        save();
        syncSave();
      }
      function reorderTrack(fromId, toId) {
        const from = s.tracks.findIndex(
            (track) => String(track.track_id || track.id) === String(fromId),
          ),
          to = s.tracks.findIndex(
            (track) => String(track.track_id || track.id) === String(toId),
          );
        if (from < 0 || to < 0 || from === to) return;
        const [track] = s.tracks.splice(from, 1);
        s.tracks.splice(to, 0, track);
        s.tracks.forEach((item, index) => {
          item.sort_order = index;
        });
        save();
        syncSave();
      }
      function duplicateTrack(i) {
        const original = s.tracks[i];
        const copy = {
          ...original,
          track_id: uid("trk"),
          title: (original.title || "Track") + " (salinan)",
          sort_order: i + 1,
        };
        s.tracks.splice(i + 1, 0, copy);
        s.tracks.forEach((track, index) => {
          track.sort_order = index;
        });
        save();
        syncSave();
        toast("Salinan track ditambahkan. Atur posisinya dengan tombol ↑/↓.");
      }
      function removeTrack(i) {
        if (
          !confirm('Hapus track "' + (s.tracks[i].title || "tanpa nama") + '"?')
        )
          return;
        s.tracks.splice(i, 1);
        save();
        syncSave();
      }
      function editTrack(i) {
        const t = s.tracks[i];
        $("editId").value = t.track_id || t.id;
        $("trackFormTitle").textContent = "Edit track";
        $("title").value = t.title;
        $("category").value = t.category === "jingle" ? "jingle" : "program";
        $("url").value = t.audio_url || "";
        validatedAudio =
          Number(t.duration) > 0
            ? { url: t.audio_url || "", duration: Number(t.duration) }
            : null;
        $("trackStatus").textContent = validatedAudio
          ? "URL dan durasi track tersimpan. Tes ulang jika URL diubah."
          : "";
        $("urlPreview").classList.add("hidden");
        $("urlPreview").pause();
        $("urlPreview").removeAttribute("src");
        $("urlPreview").load();
        $("addTrack").textContent = "Simpan perubahan";
        $("cancelEdit").classList.remove("hidden");
      }
      $("cancelEdit").onclick = resetTrackForm;
      function resetTrackForm() {
        audioTestRevision++;
        validatedAudio = null;
        $("urlPreview").pause();
        $("urlPreview").removeAttribute("src");
        $("urlPreview").load();
        $("urlPreview").classList.add("hidden");
        $("testAudio").disabled = false;
        $("trackStatus").textContent = "";
        $("trackStatus").className = "status";
        $("editId").value = "";
        $("trackFormTitle").textContent = "Tambah audio ke playlist";
        $("title").value = "";
        $("category").value = "program";
        $("url").value = "";
        $("addTrack").textContent = "＋ Tambahkan track";
        $("cancelEdit").classList.add("hidden");
      }
      const simpanDurasi = (d) => (Number.isFinite(d) ? Math.round(d) : "live");
      function titleFromUrl(value) {
        try {
          const parsed = new URL(value);
          let name = parsed.pathname.split("/").filter(Boolean).pop() || "";
          try {
            name = decodeURIComponent(name);
          } catch {}
          name = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
          return name.trim() || parsed.hostname.replace(/^www\./i, "");
        } catch {
          return "";
        }
      }
      function readAudioDuration(audio, url) {
        audio.removeAttribute("crossorigin"); // banyak CDN tanpa header CORS; pemutaran tidak membutuhkannya
        audio.preload = "metadata";
        return new Promise((resolve, reject) => {
          let timeout;
          const cleanup = () => {
            clearTimeout(timeout);
            audio.removeEventListener("loadedmetadata", onMetadata);
            audio.removeEventListener("error", onError);
          };
          const onMetadata = () => {
            cleanup();
            if (!(audio.duration > 0))
              reject(Error("Durasi tidak tersedia."));
            else resolve(audio.duration);
          };
          const onError = () => {
            cleanup();
            reject(Error("Sumber gagal dibaca oleh browser."));
          };
          audio.addEventListener("loadedmetadata", onMetadata, { once: true });
          audio.addEventListener("error", onError, { once: true });
          timeout = setTimeout(() => {
            cleanup();
            reject(Error("Waktu pemeriksaan audio habis."));
          }, 15000);
          audio.src = url;
          audio.load();
        });
      }
      function audioUrlProblem(url, error) {
        const isDrive = /(^|\.)drive\.google\.com$/i.test(
          new URL(url).hostname,
        );
        return (
          (isDrive
            ? "Tautan Google Drive bukan direct stream. Gunakan URL unduhan/stream audio publik langsung. "
            : "URL tidak dapat dibaca sebagai audio langsung (kemungkinan 404, CORS, atau halaman HTML). ") +
          error.message
        );
      }
      $("url").addEventListener("input", () => {
        audioTestRevision++;
        validatedAudio = null;
        $("testAudio").disabled = false;
        $("title").value = titleFromUrl($("url").value.trim());
        $("trackStatus").textContent = "";
        $("trackStatus").className = "status";
        $("urlPreview").pause();
        $("urlPreview").removeAttribute("src");
        $("urlPreview").load();
        $("urlPreview").classList.add("hidden");
      });
      $("testAudio").onclick = async () => {
        const url = $("url").value.trim(),
          revision = ++audioTestRevision,
          button = $("testAudio");
        validatedAudio = null;
        $("trackStatus").className = "status";
        $("urlPreview").pause();
        $("urlPreview").removeAttribute("src");
        $("urlPreview").load();
        $("urlPreview").classList.add("hidden");
        if (!/^https:\/\//i.test(url)) {
          $("trackStatus").textContent = "Gunakan URL audio publik HTTPS.";
          return;
        }
        try {
          new URL(url);
        } catch {
          $("trackStatus").textContent = "Format URL audio tidak valid.";
          return;
        }
        $("title").value = titleFromUrl(url);
        if (!$("title").value) {
          $("trackStatus").textContent =
            "Nama track tidak dapat diambil dari URL tersebut.";
          return;
        }
        button.disabled = true;
        $("trackStatus").textContent = "Memeriksa akses dan metadata audio...";
        const audio = $("urlPreview");
        try {
          const duration = await readAudioDuration(audio, url);
          if (revision !== audioTestRevision) return;
          validatedAudio = { url, duration };
          audio.controls = true;
          audio.classList.remove("hidden");
          $("trackStatus").textContent =
            "URL valid · " + (Number.isFinite(duration) ? "Durasi " + formatTime(duration) : "Siaran langsung") + " · pratinjau siap.";
          $("trackStatus").className = "status success";
        } catch (error) {
          if (revision !== audioTestRevision) return;
          $("trackStatus").textContent = audioUrlProblem(url, error);
          $("trackStatus").className = "status";
        } finally {
          if (revision === audioTestRevision) button.disabled = false;
        }
      };
      $("downloadUrlTemplate").onclick = () => {
        const blob = new Blob(["url\r\n"], { type: "text/csv;charset=utf-8" }),
          url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "template-playlist-url.csv";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      function urlRowsFromFile(content) {
        const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
        const firstValue = (lines[0] || "")
          .trim()
          .replace(/^"|"$/g, "")
          .toLowerCase();
        if (firstValue === "url") lines.shift();
        return lines
          .map((line, index) => ({
            line: index + (firstValue === "url" ? 2 : 1),
            url: line.trim().replace(/^"(.*)"$/, "$1").replace(/""/g, '"'),
          }))
          .filter((row) => row.url);
      }
      $("playlistUrlFile").onchange = async (event) => {
        const file = event.target.files[0];
        if (!file) return;
        const picker = $("playlistUrlFile"),
          templateButton = $("downloadUrlTemplate"),
          addButton = $("addTrack"),
          testButton = $("testAudio"),
          importCategory = $("category").value,
          errors = [],
          added = [],
          knownUrls = new Set(
            (s.tracks || []).map((track) => {
              try {
                return new URL(track.audio_url || "").href;
              } catch {
                return track.audio_url || "";
              }
            }),
          );
        picker.disabled = true;
        templateButton.disabled = true;
        addButton.disabled = true;
        testButton.disabled = true;
        try {
          const rows = urlRowsFromFile(await file.text());
          if (!rows.length) throw Error("File tidak berisi URL untuk diimpor.");
          let duplicates = 0;
          for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            $("urlImportStatus").textContent =
              "Memeriksa URL " + (index + 1) + " dari " + rows.length + "...";
            let parsed;
            try {
              parsed = new URL(row.url);
              if (parsed.protocol !== "https:")
                throw Error("URL harus menggunakan HTTPS.");
            } catch (error) {
              errors.push("Baris " + row.line + ": " + error.message);
              continue;
            }
            if (knownUrls.has(parsed.href)) {
              duplicates++;
              continue;
            }
            const title = titleFromUrl(parsed.href);
            if (!title) {
              errors.push(
                "Baris " + row.line + ": nama track tidak dapat diambil dari URL.",
              );
              continue;
            }
            const probe = new Audio();
            try {
              const duration = await readAudioDuration(probe, parsed.href);
              added.push({
                track_id: uid("trk"),
                title,
                category: importCategory,
                source_type: "url",
                audio_url: parsed.href,
                duration: simpanDurasi(duration),
                sort_order: (s.tracks || []).length + added.length,
                is_active: true,
              });
              knownUrls.add(parsed.href);
            } catch (error) {
              errors.push(
                "Baris " +
                  row.line +
                  ": " +
                  audioUrlProblem(parsed.href, error),
              );
            } finally {
              probe.pause();
              probe.removeAttribute("src");
              probe.load();
            }
          }
          let synced = true;
          if (added.length) {
            s.tracks.push(...added);
            s.tracks.forEach((track, index) => {
              track.sort_order = index;
            });
            save();
            synced = await syncSave();
          }
          const summary = [
            added.length + " track berhasil ditambahkan.",
            duplicates + " URL duplikat dilewati.",
          ];
          if (endpoint() && added.length && !synced)
            summary.push("Sinkronisasi backend gagal; data lokal tetap tersimpan.");
          if (errors.length)
            summary.push(
              errors.length +
                " baris gagal:\n" +
                errors.slice(0, 5).join("\n"),
            );
          $("urlImportStatus").textContent = summary.join(" ");
          $("urlImportStatus").className =
            errors.length || (endpoint() && added.length && !synced)
              ? "status"
              : "status success";
        } catch (error) {
          $("urlImportStatus").textContent = error.message;
          $("urlImportStatus").className = "status";
        } finally {
          picker.disabled = false;
          templateButton.disabled = false;
          addButton.disabled = false;
          testButton.disabled = false;
          picker.value = "";
        }
      };
      $("addTrack").onclick = async () => {
        const url = $("url").value.trim();
        if (!/^https:\/\/[^ ]+\.[^ ]+/i.test(url)) {
          $("trackStatus").textContent = "Gunakan URL HTTPS publik yang valid.";
          return;
        }
        if (!validatedAudio || validatedAudio.url !== url) {
          $("trackStatus").textContent =
            "Klik “Tes & Cek URL” dan pastikan audio valid sebelum menambahkan track.";
          return;
        }
        const title = titleFromUrl(url);
        const id = $("editId").value,
          existingTrack = s.tracks.find(
            (item) => String(item.track_id || item.id) === String(id),
          ),
          track = {
            ...existingTrack,
            track_id: id || uid("trk"),
            title,
            category: $("category").value,
            source_type: "url",
            audio_url: url,
            duration: simpanDurasi(validatedAudio.duration),
            sort_order: existingTrack?.sort_order ?? s.tracks.length,
            is_active: true,
          };
        if (id) {
          const i = s.tracks.findIndex((t) => (t.track_id || t.id) == id);
          if (i >= 0) s.tracks[i] = track;
        } else s.tracks.push(track);
        save();
        const synced = await syncSave();
        resetTrackForm();
        toast(
          synced
            ? "Track tersimpan di backend."
            : endpoint()
              ? "Gagal menyimpan ke backend. Periksa status sinkronisasi."
              : "Track hanya tersimpan di browser ini.",
        );
      };
      $("trackSearch").oninput = render;
      $("trackFilter").onchange = render;
      function startPlayback(track, position = 0) {
        if (!track || !/^https:\/\//i.test(track.audio_url || "")) {
          $("broadcastStatus").textContent =
            "Track harus memakai URL HTTPS publik.";
          return;
        }
        s.command = {
          action: "play",
          trackId: track.track_id || track.id,
          volume: +$("volume").value,
          current_position: Math.max(0, Number(position) || 0),
          started_at: new Date(serverNow()).toISOString(),
          version: Date.now(),
        };
        syncSave();
      }
      $("play").onclick = () => {
        if (!s.tracks.length) return toast("Playlist kosong");
        const trackId =
          $("playSelect").value || s.tracks[0].track_id || s.tracks[0].id;
        const selected = s.tracks.find(
          (track) => String(track.track_id || track.id) === String(trackId),
        );
        const resumePosition =
          s.command?.action === "pause" &&
          String(s.command?.trackId) === String(trackId)
            ? Number(s.command.current_position) || 0
            : 0;
        startPlayback(selected, resumePosition);
      };
      $("skip").onclick = () => {
        if (!s.tracks.length) return toast("Playlist kosong");
        const next = onAirNow()?.next || s.tracks[0];
        $("playSelect").value = YapikaRadio.id(next);
        startPlayback(next);
      };
      $("pause").onclick = () => {
        const position = currentPosition();
        const trackId = YapikaRadio.id(activeTrack()) || null;
        s.command = {
          action: "pause",
          trackId,
          volume: +$("volume").value,
          current_position: position,
          started_at: null,
          version: Date.now(),
        };
        syncSave();
      };
      $("stop").onclick = () => {
        s.command = {
          action: "stop",
          trackId: null,
          volume: +$("volume").value,
          current_position: 0,
          started_at: null,
          version: Date.now(),
        };
        syncSave();
      };
      $("playbackProgress").oninput = () => {
        const track = activeTrack(),
          duration = Number(track?.duration) || 0,
          position = Number($("playbackProgress").value);
        $("playbackTime").textContent =
          formatTime(position) + " / " + formatTime(duration);
      };
      $("playbackProgress").onchange = () => {
        if (!activeTrack()) return;
        s.command.trackId = YapikaRadio.id(activeTrack());
        s.command.current_position = Number($("playbackProgress").value);
        s.command.started_at =
          s.command.action === "play" ? new Date(serverNow()).toISOString() : null;
        s.command.version = Date.now();
        syncSave();
      };
      $("volume").oninput = () => {
        $("volLabel").textContent = $("volume").value + "%";
        s.settings.volume = +$("volume").value;
        syncSave();
      };
      $("loopPlaylist").onchange = () => {
        s.settings.loopPlaylist = $("loopPlaylist").checked;
        syncSave();
      };
      $("autoNext").onchange = () => {
        s.settings.autoNext = $("autoNext").checked;
        syncSave();
      };
      $("insertJingle").onchange = () => {
        s.settings.insertJingle = $("insertJingle").checked;
        syncSave();
      };
      $("jingleInterval").onchange = () => {
        const interval = Math.min(
          100,
          Math.max(1, Math.floor(Number($("jingleInterval").value) || 1)),
        );
        $("jingleInterval").value = interval;
        s.settings.jingleInterval = interval;
        syncSave();
      };
      $("waPreview").onclick = () => {
        const n = $("waNumber").value.replace(/\D/g, ""),
          msg = $("message").value.trim();
        if (!n || n.length < 8 || !msg)
          return toast("Isi nomor WhatsApp dan pesan.");
        window.open(
          "https://wa.me/" + n + "?text=" + encodeURIComponent(msg),
          "_blank",
          "noopener",
        );
      };
      $("waNumber").onchange = () => {
        s.settings.whatsappNumber = $("waNumber")
          .value.replace(/\D/g, "")
          .slice(0, 20);
        syncSave();
      };
      $("senderName").onchange = () => {
        s.settings.senderName =
          $("senderName").value.trim().slice(0, 80) || "YAPIKA FM";
        syncSave();
      };
      $("publishMessage").onclick = async () => {
        const msg = $("message").value.trim();
        if (!msg) return toast("Isi pesan terlebih dahulu.");
        const senderName =
          $("senderName").value.trim().slice(0, 80) || "YAPIKA FM";
        const messageId = uid("msg");
        const publishedAt = new Date().toISOString();
        s.settings.whatsappNumber = $("waNumber")
          .value.replace(/\D/g, "")
          .slice(0, 20);
        s.settings.senderName = senderName;
        s.message = {
          message_id: messageId,
          id: messageId,
          text: msg,
          version: Date.now(),
          senderName,
          createdBy: senderName,
          publishedAt,
        };
        s.messages = Array.isArray(s.messages) ? s.messages : [];
        s.messages.push({ id: messageId, text: msg, senderName, publishedAt });
        s.messages = s.messages.slice(-300);
        const synced = await syncSave();
        $("messageStatus").textContent = endpoint()
          ? synced
            ? "Salam-salam berhasil dipublikasikan."
            : "Salam belum berhasil dipublikasikan ke backend."
          : "Salam disimpan di browser ini saja; sambungkan backend untuk perangkat lain.";
      };
      $("resetMessages").onclick = async () => {
        if (
          !confirm(
            "Hapus seluruh riwayat salam-salam yang sudah dipublikasikan?",
          )
        )
          return;
        try {
          if (endpoint()) await post({ action: "resetMessages" });
          s.messages = [];
          s.message = { text: "", version: Date.now() };
          save();
          $("messageStatus").textContent = "Riwayat salam berhasil direset.";
        } catch (error) {
          $("messageStatus").textContent =
            "Gagal mereset riwayat: " + error.message;
        }
      };
      $("saveApi").onclick = () => {
        const u = $("apiUrl").value.trim();
        if (
          u &&
          !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(u)
        )
          return ($("apiStatus").textContent =
            "URL Google Apps Script tidak valid.");
        if (u) localStorage.setItem(API, u);
        else localStorage.removeItem(API);
        const activeEndpoint = endpoint();
        $("apiStatus").textContent = u
          ? "Endpoint disimpan. Gunakan Uji koneksi untuk memverifikasi backend."
          : activeEndpoint
            ? "Override lokal dihapus; menggunakan endpoint dari config.js."
            : "Endpoint dihapus. Data berikutnya hanya tersimpan di browser ini.";
        $("connection").textContent = activeEndpoint
          ? "Endpoint berubah. Uji koneksi untuk memastikan playlist tersimpan bersama."
          : "Belum ada backend. Mode lokal hanya menyimpan data di browser ini.";
        $("apiUrl").value = activeEndpoint;
      };
      $("testApi").onclick = async () => {
        if (!endpoint())
          return ($("apiStatus").textContent = "Endpoint belum diisi.");
        try {
          const revision = saveRevision;
          const d = await jsonp(endpoint() + "?action=state");
          $("apiStatus").textContent = d?.ok
            ? "Koneksi berhasil: backend menjawab."
            : "Backend menjawab tetapi state tidak valid.";
          if (d?.ok && !pendingSaves && revision === saveRevision) {
            $("connection").textContent = applyBackend(d.state)
              ? "Terhubung · Sinkronisasi backend aktif"
              : "Peringatan · Backend mengirim playlist kosong. Daftar di browser ini dipertahankan.";
          } else if (d?.ok) {
            $("apiStatus").textContent =
              "Koneksi berhasil; perubahan lokal sedang disimpan.";
          }
        } catch (e) {
          $("apiStatus").textContent = e.message;
        }
      };
      // Mengembalikan false jika playlist lokal dipertahankan karena
      // backend mengirim daftar kosong / tidak ada.
      function applyBackend(remote) {
        if (!remote) return true;
        const localTracks = Array.isArray(s.tracks) ? s.tracks : [];
        const remoteTracks = Array.isArray(remote.tracks) ? remote.tracks : [];
        const keepLocal = localTracks.length > 0 && remoteTracks.length === 0;
        if (remote.serverTime) clockOffset = remote.serverTime - Date.now();
        s = { ...s, ...remote };
        s.tracks = keepLocal ? localTracks : remoteTracks;
        remember();
        save();
        return !keepLocal;
      }
      async function refreshBackend() {
        if (!endpoint()) {
          $("connection").textContent =
            "Belum ada backend. Mode lokal hanya menyimpan data di browser ini.";
          return;
        }
        try {
          const revision = saveRevision;
          const d = await jsonp(endpoint() + "?action=state");
          if (!d?.ok) throw Error(d?.error || "Respons backend tidak valid");
          // Abaikan respons yang sudah usang (ada penyimpanan sejak diminta).
          if (pendingSaves || revision !== saveRevision) return;
          $("connection").textContent = applyBackend(d.state)
            ? "Terhubung · Sinkronisasi backend aktif"
            : "Peringatan · Backend mengirim playlist kosong. Daftar di browser ini dipertahankan.";
        } catch (e) {
          $("connection").textContent =
            "Tidak terhubung · " +
            e.message +
            ". Data belum dipastikan tersimpan bersama.";
        }
      }
      async function setupPolling() {
        clearInterval(syncTimer);
        const secs = Math.max(3, +($("pollInterval").value || 5));
        syncTimer = setInterval(async () => {
          await refreshBackend();
        }, secs * 1000);
      }
      $("pollInterval").onchange = () => {
        s.settings.pollInterval = +$("pollInterval").value;
        save();
        syncSave();
        setupPolling();
      };
      $("stationName").onchange = () => {
        s.settings.stationName = $("stationName").value.trim() || "YAPIKA FM";
        syncSave();
      };
      $("tagline").onchange = () => {
        s.settings.tagline =
          $("tagline").value.trim() || "Biasa Tapi Banyak Guna";
        syncSave();
      };
      $("export").onclick = () => {
        const blob = new Blob([JSON.stringify(s, null, 2)], {
            type: "application/json",
          }),
          a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "yapika-fm-backup.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
      $("importFile").onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const d = JSON.parse(await f.text());
          if (!Array.isArray(d.tracks)) throw Error();
          d.tracks = d.tracks
            .filter((track) =>
              /^https:\/\//i.test(track.audio_url || track.url || ""),
            )
            .map((track) => ({
              ...track,
              track_id: track.track_id || track.id || uid("trk"),
              audio_url: track.audio_url || track.url,
              source_type: "url",
            }));
          if (!confirm("Timpa konfigurasi saat ini dengan backup ini?")) return;
          s = d;
          save();
          await syncSave();
          toast(
            endpoint()
              ? "Backup berhasil dipulihkan dan dikirim ke backend."
              : "Backup dipulihkan di browser ini saja; backend belum dikonfigurasi.",
          );
        } catch {
          toast("File backup tidak valid");
        }
        e.target.value = "";
      };
    