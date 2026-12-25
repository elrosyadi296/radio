// Waktu sholat (API Aladhan, metode 20 Kemenag) dan program siaran.
window.YapikaJadwal = (() => {
  const NAMA = { Fajr: "Subuh", Dhuhr: "Dzuhur", Asr: "Ashar", Maghrib: "Maghrib", Isha: "Isya" };
  let data = null, key = "", retry = 0;
  const zone = () => data?.zone || "Asia/Jakarta";
  const parts = (ms) => new Intl.DateTimeFormat("en-GB", { timeZone: zone(), hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(ms).reduce((o, p) => ((o[p.type] = p.value), o), {});
  const secs = (ms) => { const p = parts(ms); return p.hour * 3600 + p.minute * 60 + +p.second; };
  const toSec = (hm) => { const [h, m] = String(hm).split(":").map(Number); return h * 3600 + m * 60; };
  const clock = (ms) => `${parts(ms).hour}:${parts(ms).minute}`;
  const programs = (set) => { try { return JSON.parse(set.programs || "[]"); } catch { return []; } };
  async function load(set, now) {
    const city = set.city || "Kebumen", p = parts(now), date = `${p.day}-${p.month}-${p.year}`;
    const k = city + date;
    if (k === key || Date.now() < retry) return;
    const cached = localStorage.getItem("yfm_sholat");
    try { const c = JSON.parse(cached); if (c.key === k) { data = c; key = k; return; } } catch {}
    retry = Date.now() + 60000;
    try {
      const r = await (await fetch(`https://api.aladhan.com/v1/timingsByCity/${date}?city=${encodeURIComponent(city)}&country=Indonesia&method=20`)).json();
      const times = Object.keys(NAMA).map((n) => ({ id: n, name: NAMA[n], time: r.data.timings[n].slice(0, 5) }));
      data = { key: k, city, times, zone: r.data.meta.timezone }; key = k;
      localStorage.setItem("yfm_sholat", JSON.stringify(data));
    } catch {}
  }
  // Prioritas: adzan, lalu program. null = ikuti playlist.
  function override(state, now) {
    const set = state.settings || {}; load(set, now);
    const t = secs(now);
    if (set.adzanOn !== false && data) {
      // Subuh memakai audio sendiri dan tidak pernah meminjam adzan biasa.
      const len = (x) => Number(x.id === "Fajr" ? set.adzanSubuhDuration : set.adzanDuration) || 240;
      const a = data.times.find((x) => t >= toSec(x.time) && t < toSec(x.time) + len(x));
      if (a) {
        const url = a.id === "Fajr" ? set.adzanSubuhUrl : set.adzanUrl;
        const title = "Adzan " + a.name;
        return { special: true, silent: !url, position: t - toSec(a.time), track: { title, audio_url: url, duration: len(a) } };
      }
    }
    for (const p of programs(set)) {
      const from = toSec(p.start), to = toSec(p.end);
      const on = from <= to ? t >= from && t < to : t >= from || t < to;
      const track = on && (p.url ? { title: p.name, audio_url: p.url, duration: p.duration } : (state.tracks || []).find((x) => YapikaRadio.id(x) === p.trackId));
      if (track) {
        const elapsed = (t - from + 86400) % 86400;
        return { special: true, position: elapsed % (Number(track.duration) || 180), track: { ...track, title: p.url ? p.name : p.name + " · " + track.title } };
      }
    }
    return null;
  }
  function html(state) {
    const set = state.settings || {}, esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const times = data ? data.times.map((x) => `<span><b>${x.name}</b>${x.time}</span>`).join("") : "Memuat jadwal sholat…";
    const list = programs(set).sort((a, b) => a.start.localeCompare(b.start))
      .map((p) => `<li><time>${esc(p.start)}–${esc(p.end)}</time> ${esc(p.name)}</li>`).join("") || "<li>Belum ada program.</li>";
    return `<h2>Waktu sholat ${esc(set.city || "Kebumen")}</h2><div class="sholat">${times}</div><h2>Program siaran</h2><ul>${list}</ul>`;
  }
  return { override, html, programs, clock };
})();
