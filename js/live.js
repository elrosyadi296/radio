// Live Mic via WebRTC (PeerJS). Studio membuat ID acak; pendengar tersambung ke ID itu.
window.YapikaLive = (() => {
  let peer, mic, hostId = "", ducking = false;
  const listeners = new Map();
  async function start(onCount) {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    hostId = "yapika-" + crypto.randomUUID();
    peer = new Peer(hostId);
    await new Promise((ok, fail) => { peer.on("open", ok); peer.on("error", fail); });
    peer.on("connection", (conn) => conn.on("open", () => {
      const call = peer.call(conn.peer, mic);
      listeners.set(conn.peer, call); onCount(listeners.size);
      conn.on("close", () => { call.close(); listeners.delete(conn.peer); onCount(listeners.size); });
    }));
    return hostId;
  }
  function stop() { mic?.getTracks().forEach((t) => t.stop()); peer?.destroy(); listeners.clear(); }
  let current = "", client, voice, retryAt = 0;
  function end() { ducking = false; client?.destroy(); client = null; current = ""; if (voice) voice.srcObject = null; }
  function listen(liveId) {
    if (!liveId) return current && end();
    if (liveId === current || Date.now() < retryAt || !window.Peer) return;
    end(); current = liveId; retryAt = Date.now() + 8000;
    voice ||= new Audio(); voice.autoplay = true;
    client = new Peer();
    client.on("open", () => client.connect(liveId).on("close", end));
    client.on("call", (call) => {
      call.answer();
      call.on("stream", (stream) => { voice.srcObject = stream; ducking = true; resume(); });
      call.on("close", end);
    });
    client.on("error", end);
  }
  function resume() {
    voice?.srcObject && voice.play().catch(() => document.getElementById("tap")?.classList.remove("hidden"));
  }
  return { start, stop, listen, resume, get ducking() { return ducking; } };
})();
