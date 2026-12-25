// Panel studio: perkiraan jam selesai, program, adzan, dan Live Mic.
(() => {
  const set = () => (s.settings ||= {});
  const dur = (t) => Number(t.duration) || 180;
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
      li.textContent = `${jam(at)}–${jam(end)}  ${t.title}${Number(t.duration) ? "" : " (durasi perkiraan)"}`;
      at = end; return li;
    }));
  }
  const fields = ["city", "adzanUrl", "adzanSubuhUrl", "adzanDuration"];
  function refresh() {
    estimate();
    fields.forEach((f) => { if (document.activeElement !== $(f)) $(f).value = set()[f] || ""; });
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
  $("addProg").onclick = () => {
    const p = { name: $("progName").value.trim(), start: $("progStart").value, end: $("progEnd").value, trackId: $("progTrack").value };
    if (!p.name || !p.start || !p.end || p.start === p.end) return toast("Isi nama, jam mulai, dan jam selesai yang berbeda");
    savePrograms([...YapikaJadwal.programs(set()), p]);
  };
  fields.forEach((f) => ($(f).onchange = () => { set()[f] = $(f).value.trim(); syncSave(); }));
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
