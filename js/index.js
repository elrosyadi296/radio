
      const KEY = "yapika_fm_state_v3", API = "yapika_fm_api_url", SESSION = "yapika_fm_session", SEEN_MESSAGES = "yapika_fm_seen_messages";
      const $ = (id) => document.getElementById(id), audio = $("audio");
      const endpoint = () => window.YAPIKA_CONFIG?.apiUrl || localStorage.getItem(API) || "";
      let state = { tracks: [], settings: {}, command: { action: "stop" }, messages: [] };
      let clockOffset = 0, gotRemote = false, loadedUrl = "", failedUrl = "";
      const fmt = (s) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");
      function publishedMessages() {
        if (Array.isArray(state.messages)) return state.messages;
        if (state.message?.text) {
          return [
            {
              id: "legacy-" + (state.message.version || state.message.text),
              text: state.message.text,
              senderName: state.message.createdBy || "YAPIKA FM",
              publishedAt: "",
            },
          ];
        }
        return [];
      }
      function renderMessages() {
        const messages = publishedMessages();
        $("message-count").textContent = String(messages.length);
        const list = $("messageList");
        const scrollTop = list.scrollTop;
        list.replaceChildren();
        if (!messages.length) {
          const empty = document.createElement("div");
          empty.className = "message-empty";
          empty.textContent = "Belum ada salam yang dipublikasikan.";
          list.append(empty);
        } else {
          messages
            .slice()
            .reverse()
            .forEach((message) => {
              const card = document.createElement("article");
              card.className = "message-card";
              const sender = document.createElement("b");
              sender.textContent = message.senderName || "YAPIKA FM";
              const time = document.createElement("time");
              const date = new Date(message.publishedAt);
              time.textContent = Number.isNaN(date.getTime())
                ? ""
                : date.toLocaleString("id-ID", {
                    dateStyle: "short",
                    timeStyle: "short",
                  });
              const text = document.createElement("p");
              text.textContent = message.text || "";
              card.append(sender, time, text);
              list.append(card);
            });
        }
        list.scrollTop = scrollTop;
        const number = String(state.settings?.whatsappNumber || "").replace(
          /\D/g,
          "",
        );
        const contact = $("messageContact");
        if (number) {
          contact.href = "https://wa.me/" + number;
          contact.classList.remove("hidden");
          $("messageContactText").textContent =
            "Kirim salam atau pertanyaan ke " + number;
        } else {
          contact.removeAttribute("href");
          contact.classList.add("hidden");
          $("messageContactText").textContent =
            "Nomor WhatsApp belum diatur oleh admin.";
        }
      }
      function checkNewMessages() {
        if (!$("modal").classList.contains("hidden")) return;
        let seen = [];
        try {
          seen = JSON.parse(localStorage.getItem(SEEN_MESSAGES)) || [];
        } catch {
          seen = [];
        }
        const ids = publishedMessages().map((message, index) =>
          String(
            message.id || message.message_id || message.publishedAt || index,
          ),
        );
        const unseen = ids.filter((id) => !seen.includes(id));
        if (!unseen.length) return;
        localStorage.setItem(
          SEEN_MESSAGES,
          JSON.stringify([...new Set([...seen, ...ids])].slice(-500)),
        );
        $("messageModal").classList.remove("hidden");
      }
      function jsonp(url) {
        return new Promise((resolve, reject) => {
          const cb = "yfm_" + Math.random().toString(36).slice(2),
            sc = document.createElement("script");
          const timer = setTimeout(() => {
            delete window[cb];
            sc.remove();
            reject(Error("Timeout backend"));
          }, 9000);
          window[cb] = (d) => {
            clearTimeout(timer);
            delete window[cb];
            sc.remove();
            resolve(d);
          };
          sc.onerror = () => {
            clearTimeout(timer);
            delete window[cb];
            sc.remove();
            reject(Error("Backend tidak dapat dijangkau"));
          };
          sc.src = url + (url.includes("?") ? "&" : "?") + "callback=" + cb;
          document.body.append(sc);
        });
      }
      function show(status, label, title, cls = "") {
        $("status").textContent = status;
        $("status").className = "status " + cls;
        $("track-state").textContent = label;
        $("track-name").textContent = title;
        $("visual").classList.toggle("playing", cls === "live");
      }
      // Menyamakan pemutar dengan jadwal siaran. Dipanggil tiap detik.
      function tick() {
        const now = Date.now() + clockOffset;
        YapikaLive.listen(state.settings?.liveId);
        const r = YapikaJadwal.override(state, now) || YapikaRadio.now(state, now);
        const panel = YapikaJadwal.html(state);
        if ($("jadwal").dataset.html !== panel) $("jadwal").innerHTML = $("jadwal").dataset.html = panel;
        if (r?.silent) {
          audio.pause(); audio.removeAttribute("src"); loadedUrl = "";
          return show("Adzan", "Waktu sholat", r.track.title);
        }
        if (!r) {
          audio.pause(); audio.removeAttribute("src"); loadedUrl = "";
          $("tap").classList.add("hidden"); $("progress").value = 0; $("audio-timer").textContent = "--:-- / --:--";
          return show("Standby", "Menunggu siaran", "Studio sedang bersiap mengudara");
        }
        const url = r.track.audio_url, total = Number(r.track.duration) || 0;
        $("progress").value = total ? r.position / total : 0;
        $("audio-timer").textContent = r.track.duration === "live" ? "Siaran langsung" : fmt(r.position) + " / " + (total ? fmt(total) + " · selesai " + YapikaJadwal.clock(now + (total - r.position) * 1000) : "--:--");
        if (state.command.action === "pause" && !r.special) {
          audio.pause(); $("tap").classList.add("hidden");
          return show("Jeda", "Siaran dijeda", r.track.title);
        }
        if (url !== loadedUrl) { loadedUrl = url; failedUrl = ""; audio.src = url; }
        if (url === failedUrl) return show("Gangguan", "Audio gagal dimuat", r.track.title, "offline");
        audio.volume = Math.max(0, Math.min(1, (state.settings.volume ?? 85) / 100 * (YapikaLive.ducking ? 0.15 : 1)));
        audio.muted = YapikaLive.ducking && audio.volume > 0.5; // iOS mengabaikan volume
        if (audio.readyState < 1) return show("Memuat", "Menyambungkan siaran", r.track.title);
        if (r.position >= audio.duration) return;
        if (r.track.duration !== "live" && Math.abs(audio.currentTime - r.position) > 3) audio.currentTime = r.position;
        if (audio.paused) play();
        else { $("tap").classList.add("hidden"); show("On air", "Sedang mengudara", r.track.title, "live"); }
      }
      function play() {
        audio.play().then(() => $("tap").classList.add("hidden")).catch((e) => {
          if (e.name !== "NotAllowedError") return;
          $("tap").classList.remove("hidden");
          show("On air", "Siaran sedang berlangsung", $("track-name").textContent);
        });
      }
      audio.addEventListener("error", () => { failedUrl = loadedUrl; });
      audio.addEventListener("loadedmetadata", tick);
      async function sync() {
        const u = endpoint();
        let next;
        if (u) {
          try {
            const d = await jsonp(u + "?action=state");
            if (!d?.ok) throw Error();
            next = d.state; gotRemote = true;
            if (next.serverTime) clockOffset = next.serverTime - Date.now();
          } catch {
            $("status").textContent = "Offline";
            if (gotRemote) return;
          }
        }
        if (!next) try { next = JSON.parse(localStorage.getItem(KEY)); } catch {}
        if (next) state = next;
        $("active-listeners").textContent = (Number(state.activeListeners) || 0) + " pendengar aktif";
        renderMessages(); tick(); checkNewMessages();
      }
      function currentSessionId() {
        let sid = sessionStorage.getItem(SESSION);
        if (!sid) {
          sid =
            "s_" +
            Date.now().toString(36) +
            "_" +
            Math.random().toString(36).slice(2);
          sessionStorage.setItem(SESSION, sid);
        }
        return sid;
      }
      async function heartbeat() {
        const visitorName = sessionStorage.getItem("yfm_name");
        const u = endpoint();
        if (!visitorName || !u) return;
        const params = {
          action: "heartbeat",
          name: visitorName.slice(0, 60),
          sessionId: currentSessionId(),
          ua: navigator.userAgent.slice(0, 180),
        };
        try {
          const response = await jsonp(u + "?" + new URLSearchParams(params));
          if (response?.ok) {
            state.activeListeners = response.activeListeners || 0;
            $("active-listeners").textContent =
              state.activeListeners + " pendengar aktif";
          }
        } catch {
          $("active-listeners").textContent = "— pendengar aktif";
        }
      }
      async function logVisit(name) {
        const sid = currentSessionId();
        const u = endpoint(),
          params = {
            action: "visit",
            name: name.slice(0, 60),
            sessionId: sid,
            ua: navigator.userAgent.slice(0, 180),
          };
        if (u)
          await jsonp(u + "?" + new URLSearchParams(params)).catch(() => {});
        await heartbeat();
      }
      $("visitor-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const name = $("name").value.trim();
        if (!name) return;
        $("visitor-name").textContent = name;
        $("modal").classList.add("hidden");
        sessionStorage.setItem("yfm_name", name);
        tick(); // di dalam gestur pengguna agar audio diizinkan browser
        logVisit(name);
        checkNewMessages();
      });
      $("tap").onclick = () => { YapikaLive.resume(); tick(); play(); };
      $("change").onclick = () => { $("name").value = sessionStorage.getItem("yfm_name") || ""; $("modal").classList.remove("hidden"); $("name").focus(); };
      const closeMessages = () => $("messageModal").classList.add("hidden");
      $("openMessages").onclick = () => { renderMessages(); $("messageModal").classList.remove("hidden"); $("closeMessages").focus(); };
      $("closeMessages").onclick = closeMessages;
      $("messageModal").onclick = (e) => { if (e.target === $("messageModal")) closeMessages(); };
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMessages(); });
      const saved = sessionStorage.getItem("yfm_name");
      if (saved) { $("visitor-name").textContent = saved; $("modal").classList.add("hidden"); heartbeat(); }
      setInterval(heartbeat, 30000);
      setInterval(tick, 1000);
      setInterval(() => ($("clock").textContent = new Date().toLocaleTimeString("id-ID")), 1000);
      sync();
      setInterval(sync, 5000);
    