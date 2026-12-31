// Peer-to-peer audio + screen share. One connection per nearby person.
// The person with the smaller id always makes the offer, so offers never collide.
// Every connection carries a voice, a video and a shared-sound slot from the start, in
// that order; screen sharing just puts tracks into the last two (no renegotiation needed).
class Peers {
  constructor(socket, myId, iceServers, onChange) {
    this.socket = socket; this.myId = myId; this.iceServers = iceServers; this.onChange = onChange;
    this.map = new Map();
    this.mic = null; this.screen = null;
    this.audioCtx = null;
  }
  has(id) { return this.map.has(id); }
  get(id) { return this.map.get(id); }
  send(to, data) { this.socket.emit('signal', { to, data }); }

  open(id) {
    if (this.map.has(id)) return this.map.get(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const p = { id, pc, audioEl: new Audio(), shareEl: new Audio(), video: null, level: 0, analyser: null, queue: Promise.resolve(), audioTx: null, videoTx: null, shareTx: null };
    p.audioEl.autoplay = p.shareEl.autoplay = true;
    this.map.set(id, p);

    pc.onicecandidate = (e) => e.candidate && this.send(id, { candidate: e.candidate });
    pc.ontrack = (e) => {
      if (e.track.kind === 'audio') {
        const stream = new MediaStream([e.track]);
        if (this.audioSlots(pc)[1] === e.transceiver) { // sound of their shared screen
          p.shareEl.srcObject = stream;
          p.shareEl.play().catch(() => {});
          return;
        }
        p.audioEl.srcObject = stream;
        p.audioEl.play().catch(() => {});
        this.watchLevel(p, stream);
      } else {
        p.video = new MediaStream([e.track]);
      }
      this.onChange();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        console.warn('[hovr] audio connection failed with', id);
        if (this.onFail) this.onFail(id);
        if (this.myId < id) pc.restartIce();
      }
      this.onChange();
    };
    pc.onnegotiationneeded = async () => {
      if (this.myId > id) return; // only the offerer negotiates
      try {
        await pc.setLocalDescription();
        this.send(id, { description: pc.localDescription });
      } catch (err) { console.warn('offer failed', err); }
    };

    if (this.myId < id) {
      p.audioTx = pc.addTransceiver('audio', { direction: 'sendrecv' });
      p.videoTx = pc.addTransceiver('video', { direction: 'sendrecv' });
      p.shareTx = pc.addTransceiver('audio', { direction: 'sendrecv' });
      this.attachTracks(p);
    }
    return p;
  }

  audioSlots(pc) { return pc.getTransceivers().filter((t) => t.receiver.track.kind === 'audio'); }

  attachTracks(p) {
    const micTrack = this.mic && this.mic.getAudioTracks()[0];
    const scrTrack = this.screen && this.screen.getVideoTracks()[0];
    const sndTrack = this.screen && this.screen.getAudioTracks()[0];
    if (p.audioTx) p.audioTx.sender.replaceTrack(micTrack || null).catch(() => {});
    if (p.videoTx) p.videoTx.sender.replaceTrack(scrTrack || null).catch(() => {});
    if (p.shareTx) p.shareTx.sender.replaceTrack(sndTrack || null).catch(() => {});
  }

  close(id, notify) {
    const p = this.map.get(id);
    if (!p) return;
    this.map.delete(id);
    p.pc.close();
    p.audioEl.srcObject = p.shareEl.srcObject = null;
    if (notify) this.send(id, { bye: true });
    this.onChange();
  }

  closeAll() { for (const id of [...this.map.keys()]) this.close(id, false); }

  handle(from, data) {
    if (data.bye) return this.close(from, false);
    const p = this.open(from);
    p.queue = p.queue.then(() => this.process(p, data)).catch((err) => console.warn('signal error', err));
  }

  async process(p, { description, candidate }) {
    const pc = p.pc;
    if (description) {
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        // Answerer: take over the offerer's audio/video slots and send our tracks on them.
        const trs = pc.getTransceivers();
        [p.audioTx, p.shareTx] = this.audioSlots(pc);
        p.videoTx = p.videoTx || trs.find((t) => t.receiver.track.kind === 'video');
        for (const t of [p.audioTx, p.videoTx, p.shareTx]) if (t) t.direction = 'sendrecv';
        this.attachTracks(p);
        await pc.setLocalDescription();
        this.send(p.id, { description: pc.localDescription });
      }
    } else if (candidate) {
      try { await pc.addIceCandidate(candidate); } catch (err) { /* stale candidate */ }
    }
  }

  setMic(stream) { this.mic = stream; for (const p of this.map.values()) this.attachTracks(p); }
  setScreen(stream) { this.screen = stream; for (const p of this.map.values()) this.attachTracks(p); }

  // Track how loud each person is, for the "talking" ring.
  watchLevel(p, stream) {
    try {
      this.audioCtx = this.audioCtx || new AudioContext();
      const src = this.audioCtx.createMediaStreamSource(stream);
      const an = this.audioCtx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      p.analyser = an;
    } catch (err) { /* no WebAudio */ }
  }
}

function levelOf(analyser, buf) {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / buf.length);
}
