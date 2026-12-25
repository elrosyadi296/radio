// Panel studio: perkiraan jam selesai, program, adzan, dan Live Mic.
(() => {
  const set = () => (s.settings ||= {});
  const dur = (t) => (t.duration === "live" ? 0 : Number(t.duration) || 180);
  const lama = (x) => `${Math.floor(x / 3600)} jam ${Math.floor(x / 60) % 60} mnt ${Math.floor(x % 60)} dtk`;
  const jam = (ms) => YapikaJadwal.clock(ms);
  function estimate() {
    const seq = YapikaRadio.sequence(s), r = YapikaRadio.now(s, serverNow());
    const total = seq.reduce((n, t) => n + dur(t), 0), loops = Math.max(1, +$("loops").value || 1);
    const i = r ? Math.max(0, seq.findIndex((t) => YapikaRadio.id(t) === YapikaRadio.id(r.track))) : 0;
    let at = serverNow() - (r ? r.position * 1000 : 0);
    $("estSummary").textContent = seq.length
      ? `1 putaran: ${lama(total)}. ${loops} putaran dari awal mulai sekarang selesai pukul ${jam(serverNow() + total * loops * 1000)} (${lama(total * loops)}).`
      : "Playlist masih kosong.";
    $("estList").replaceChildren(...seq.slice(i).map((t) => {
      const li = document.createElement("li"), end = at + dur(t) * 1000;
      li.textContent = `${jam(at)}–${jam(end)}  ${t.title}${Number(t.duration) ? "" : " (durasi perkiraan)"}${t.duration === "live" ? " · siaran langsung, tanpa jam selesai" : ""}`;
      at = end; return li;
    }));
  }
  const fields = ["city", "adzanUrl", "adzanSubuhUrl"];
  const tried = new Set();
  // Lengkapi durasi untuk URL adzan yang tersimpan tanpa durasi.
  function detect() {
    [["adzanUrl", "adzanDuration"], ["adzanSubuhUrl", "adzanSubuhDuration"]].forEach(([u, d]) => {
      const url = set()[u];
      if (!url || Number(set()[d]) || tried.has(url + d)) return;
      tried.add(url + d);
      const audio = new Audio();
      readAudioDuration(audio, url)
        .then((x) => { if (Number.isFinite(x)) { set()[d] = Math.ceil(x); syncSave(); refresh(); } })
        .catch((e) => toast("Durasi adzan tidak terbaca: " + e.message))
        .finally(() => { audio.removeAttribute("src"); audio.load(); });
    });
  }
  function refresh() {
    estimate();
    detect();
    fields.forEach((f) => { if (document.activeElement !== $(f)) $(f).value = set()[f] || ""; });
    $("adzanInfo").textContent = [["adzanUrl", "adzanDuration", "Adzan"], ["adzanSubuhUrl", "adzanSubuhDuration", "Subuh"]]
      .map(([u, d, n]) => n + ": " + (!set()[u] ? "belum diisi" : Number(set()[d]) ? formatTime(set()[d]) : "durasi belum terdeteksi")).join(" · ");
    $("adzanOn").checked = set().adzanOn !== false;
    YapikaJadwal.override(s, serverNow());
    const select = $("progTrack"), chosen = select.value;
    select.replaceChildren(new Option("Tanpa audio (hanya info)", ""), ...(s.tracks || []).map((t) => new Option(t.title, YapikaRadio.id(t))));
    if (document.activeElement !== select) select.value = chosen;
    $("progList").replaceChildren(...YapikaJadwal.programs(set()).map((p, i) => {
      const li = document.createElement("li"), del = document.createElement("button");
      li.textContent = `${p.start}–${p.end} ${p.name} `;
      del.className = "btn red"; del.textContent = "Hapus";
      del.onclick = () => savePrograms(YapikaJadwal.programs(set()).filter((_, j) => j !== i));
      li.append(del); return li;
    }));
    $("jadwalPreview").innerHTML = YapikaJadwal.html(s);
  }
  function savePrograms(list) { set().programs = JSON.stringify(list); syncSave(); refresh(); }
  const probe = (url) => {
    if (!/^https:\/\//i.test(url)) return Promise.reject(Error("URL harus HTTPS"));
    const audio = new Audio();
    return readAudioDuration(audio, url).finally(() => { audio.removeAttribute("src"); audio.load(); });
  };
  $("progSource").onchange = () => {
    const baru = $("progSource").value === "url";
    $("progUrlBox").hidden = !baru; $("progTrackBox").hidden = baru;
  };
  $("addProg").onclick = async () => {
    const p = { name: $("progName").value.trim(), start: $("progStart").value, end: $("progEnd").value, trackId: "" };
    if (!p.name || !p.start || !p.end || p.start === p.end) return toast("Isi nama, jam mulai, dan jam selesai yang berbeda");
    if ($("progSource").value === "url") {
      p.url = $("progUrl").value.trim();
      $("addProg").disabled = true;
      try { p.duration = simpanDurasi(await probe(p.url)); }
      catch (e) { return toast("URL program tidak bisa dibaca: " + e.message); }
      finally { $("addProg").disabled = false; }
    } else p.trackId = $("progTrack").value;
    savePrograms([...YapikaJadwal.programs(set()), p]);
    ["progName", "progStart", "progEnd", "progTrack", "progUrl"].forEach((f) => { $(f).value = ""; $(f).blur(); });
    $("progSource").value = "playlist"; $("progSource").onchange();
  };
  $("city").onchange = () => { set().city = $("city").value.trim(); syncSave(); };
  [["adzanUrl", "adzanDuration"], ["adzanSubuhUrl", "adzanSubuhDuration"]].forEach(([u, d]) => {
    $(u).onchange = async () => {
      const url = $(u).value.trim();
      try {
        const seconds = url ? await probe(url) : 0;
        if (seconds === Infinity) throw Error("siaran langsung tidak bisa dipakai untuk adzan");
        set()[u] = url; set()[d] = seconds ? Math.ceil(seconds) : "";
        await syncSave(); refresh();
      } catch (e) { toast("Adzan tidak tersimpan: " + e.message); }
    };
  });
  $("adzanOn").onchange = () => { set().adzanOn = $("adzanOn").checked; syncSave(); };
  let live = false;
  $("liveBtn").onclick = async () => {
    const button = $("liveBtn"), info = $("liveInfo");
    button.disabled = true;
    try {
      if (live) { YapikaLive.stop(); set().liveId = ""; live = false; info.textContent = "Mikrofon mati."; await syncSave(); }
      else {
        set().liveId = await YapikaLive.start((n) => (info.textContent = `Mengudara, ${n} pendengar tersambung.`));
        live = true;
        if (!(await syncSave())) throw Error("Backend gagal menyimpan, pendengar tidak bisa tersambung");
        info.textContent = "Mengudara. Jangan tutup halaman ini.";
      }
    } catch (e) { YapikaLive.stop(); set().liveId = ""; live = false; info.textContent = "Live gagal: " + e.message; }
    button.textContent = live ? "Matikan mikrofon" : "Nyalakan mikrofon";
    button.disabled = false;
  };
  $("loops").oninput = estimate;
  setInterval(refresh, 5000); refresh();
})();
// Tab studio: kartu dikelompokkan agar tidak perlu menggulir jauh.
(() => {
  const groups = { Siaran: ["play", "liveBtn", "estList"], Playlist: ["addTrack", "playlist"], "Program & adzan": ["addProg", "adzanOn"], Salam: ["publishMessage"], Pengaturan: ["apiUrl", "export"] };
  const layout = document.querySelector(".layout"), extra = document.querySelector(".extra");
  const nav = document.createElement("nav"); nav.className = "tabs";
  layout.before(nav);
  Object.entries(groups).forEach(([name, ids], i) => {
    const pane = document.createElement("div"), button = document.createElement("button");
    pane.className = "pane"; button.textContent = name;
    ids.forEach((id) => pane.append($(id).closest(".card")));
    button.onclick = () => {
      document.querySelectorAll(".pane").forEach((p) => (p.hidden = p !== pane));
      [...nav.children].forEach((b) => b.setAttribute("aria-current", b === button));
    };
    nav.append(button); layout.before(pane);
    if (!i) button.click(); else pane.hidden = true;
  });
  layout.remove(); extra.remove();
})();
