// Jadwal siaran bersama: semua perangkat menghitung posisi yang sama dari perintah admin.
window.YapikaRadio = (() => {
  const id = (t) => String(t?.track_id || t?.id || "");
  const dur = (t) => t?.duration === "live" ? 86400 : Number(t?.duration) || 180;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  function sequence(state) {
    const all = state.tracks || [], set = state.settings || {};
    const jingles = all.filter((t) => t.category === "jingle");
    const programs = all.filter((t) => t.category !== "jingle");
    if (set.insertJingle === false || !jingles.length || !programs.length) return all;
    const n = Math.max(1, Math.floor(Number(set.jingleInterval) || 1));
    const total = (programs.length * n) / gcd(programs.length, n), out = [];
    for (let i = 0, j = 0; i < total; i++) {
      out.push(programs[i % programs.length]);
      if ((i + 1) % n === 0) out.push(jingles[j++ % jingles.length]);
    }
    return out;
  }
  // Hasil: null (berhenti/selesai) atau { track, position, next }
  function now(state, time) {
    const c = state.command || {}, set = state.settings || {};
    if (c.action !== "play" && c.action !== "pause") return null;
    const chosen = (state.tracks || []).find((t) => id(t) === String(c.trackId));
    if (!chosen) return null;
    const seq = sequence(state);
    const start = seq.findIndex((t) => id(t) === id(chosen));
    const loop = set.loopPlaylist !== false && set.autoNext !== false;
    let position = Math.max(0, Number(c.current_position) || 0);
    const started = Date.parse(c.started_at || "");
    if (c.action === "play" && started) position += Math.max(0, (time - started) / 1000);
    let list = start < 0 ? [chosen, ...seq] : seq.slice(start);
    if (set.autoNext === false) list = [chosen];
    else if (loop) {
      const cycle = start < 0 ? seq : [...list, ...seq.slice(0, start)];
      const length = cycle.reduce((sum, t) => sum + dur(t), 0);
      if (start < 0 && position >= dur(chosen)) { position -= dur(chosen); list = cycle; }
      else if (start >= 0) list = cycle;
      if (list === cycle) position %= length;
    }
    for (let i = 0; i < list.length; i++) {
      if (position < dur(list[i]))
        return { track: list[i], position, next: list[i + 1] || (loop ? seq[0] : null) };
      position -= dur(list[i]);
    }
    return null;
  }
  return { id, now, sequence };
})();
