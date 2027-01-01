const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export class VoiceChatManager {
  constructor(network, { onSpeakingChange, onStatusMessage } = {}) {
    this.net = network;
    this.onSpeakingChange = onSpeakingChange;
    this.onStatusMessage = onStatusMessage;

    this.micEnabled = false;
    this.listenEnabled = true;
    this.voiceAllowed = false;
    this.inRoom = false;

    this.localStream = null;
    this.peers = new Map(); // peerId -> { pc, audioEl, speaking, analyserTimer }
    this.knownPeerIds = new Set();

    this.audioCtx = null;
    this.localAnalyser = null;
    this.localSpeaking = false;
    this.monitorTimer = null;

    this.bindNetworkSignals();
  }

  bindNetworkSignals() {
    this.net.on('voice_offer', async ({ fromId, offer }) => {
      if (!this.voiceAllowed || !this.inRoom || !fromId || !offer) return;
      await this.handleOffer(fromId, offer);
    });

    this.net.on('voice_answer', async ({ fromId, answer }) => {
      if (!this.voiceAllowed) return;
      const peer = this.peers.get(fromId);
      if (!peer || !answer) return;
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(answer));
      } catch {
        // ignora erro de estado
      }
    });

    this.net.on('voice_ice', async ({ fromId, candidate }) => {
      if (!this.voiceAllowed) return;
      const peer = this.peers.get(fromId);
      if (!peer || !candidate) return;
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignora candidato inválido/atrasado
      }
    });

    this.net.on('voice_speaking', ({ playerId, speaking }) => {
      if (!this.voiceAllowed || !this.inRoom || !playerId) return;
      this.onSpeakingChange?.(playerId, Boolean(speaking));
    });
  }

  setVoiceAllowed(allowed) {
    this.voiceAllowed = Boolean(allowed);
    if (!this.voiceAllowed) {
      this.leaveRoom();
    }
  }

  setRoomPeers(playersList = [], localId) {
    if (!this.voiceAllowed) {
      this.leaveRoom();
      return;
    }
    this.inRoom = true;
    const nextIds = new Set(
      playersList
        .filter((p) => p.id !== localId && !p.disconnected && !p.isGuest)
        .map((p) => p.id)
    );

    // Fecha conexões de quem saiu
    for (const peerId of Array.from(this.peers.keys())) {
      if (!nextIds.has(peerId)) {
        this.closePeer(peerId);
      }
    }

    this.knownPeerIds = nextIds;

    // Cria conexão P2P se microfone estiver ativo ou para receber áudio
    if (this.micEnabled || this.listenEnabled) {
      for (const peerId of nextIds) {
        if (!this.peers.has(peerId) && String(localId) < String(peerId)) {
          this.createPeerAndOffer(peerId).catch(() => {});
        }
      }
    }
  }

  leaveRoom() {
    this.inRoom = false;
    this.knownPeerIds.clear();
    this.setMicEnabled(false);
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
  }

  setListenEnabled(enabled) {
    this.listenEnabled = Boolean(enabled);
    for (const peer of this.peers.values()) {
      if (peer.audioEl) {
        peer.audioEl.muted = !this.listenEnabled;
      }
    }
    return this.listenEnabled;
  }

  async setMicEnabled(enabled) {
    if (!this.voiceAllowed) {
      this.micEnabled = false;
      if (enabled) {
        this.onStatusMessage?.('Chat de voz disponível apenas para contas Google.');
      }
      return false;
    }
    if (!enabled) {
      this.micEnabled = false;
      this.stopLocalMonitor();
      if (this.localStream) {
        for (const track of this.localStream.getTracks()) {
          track.stop();
        }
        this.localStream = null;
      }
      for (const peer of this.peers.values()) {
        for (const sender of peer.pc.getSenders()) {
          if (sender.track) {
            try {
              peer.pc.removeTrack(sender);
            } catch {
              // ignora
            }
          }
        }
      }
      if (this.localSpeaking) {
        this.localSpeaking = false;
        this.net.sendVoiceSpeaking(false);
        if (this.net.playerId) this.onSpeakingChange?.(this.net.playerId, false);
      }
      return false;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      this.onStatusMessage?.(
        'Voz indisponível neste navegador (requer HTTPS e suporte a WebRTC).'
      );
      this.micEnabled = false;
      return false;
    }

    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.micEnabled = true;
      this.startLocalMonitor();

      // Renegocia ou cria ofertas com todos os peers da sala
      for (const peerId of this.knownPeerIds) {
        await this.createPeerAndOffer(peerId);
      }
      return true;
    } catch {
      this.micEnabled = false;
      this.onStatusMessage?.(
        'Permissão de microfone negada ou indisponível. Você ainda pode jogar normalmente.'
      );
      return false;
    }
  }

  startLocalMonitor() {
    this.stopLocalMonitor();
    if (!this.localStream) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.audioCtx = this.audioCtx || new AudioCtx();
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      const source = this.audioCtx.createMediaStreamSource(this.localStream);
      this.localAnalyser = this.audioCtx.createAnalyser();
      this.localAnalyser.fftSize = 256;
      source.connect(this.localAnalyser);

      const data = new Uint8Array(this.localAnalyser.frequencyBinCount);
      this.monitorTimer = setInterval(() => {
        if (!this.localAnalyser || !this.micEnabled) return;
        this.localAnalyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const speaking = avg > 16;
        if (speaking !== this.localSpeaking) {
          this.localSpeaking = speaking;
          this.net.sendVoiceSpeaking(speaking);
          if (this.net.playerId) {
            this.onSpeakingChange?.(this.net.playerId, speaking);
          }
        }
      }, 140);
    } catch {
      // fallback silencioso sem indicador local
    }
  }

  stopLocalMonitor() {
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = null;
    }
    this.localAnalyser = null;
  }

  ensurePeerConnection(peerId) {
    if (this.peers.has(peerId)) {
      return this.peers.get(peerId);
    }

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.playsInline = true;
    audioEl.muted = !this.listenEnabled;

    const peerObj = { pc, audioEl };
    this.peers.set(peerId, peerObj);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.net.sendVoiceSignal('voice_ice', peerId, { candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      if (ev.streams && ev.streams[0]) {
        audioEl.srcObject = ev.streams[0];
        audioEl.muted = !this.listenEnabled;
        audioEl.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.closePeer(peerId);
      }
    };

    return peerObj;
  }

  attachLocalTracks(pc) {
    if (!this.localStream || !this.micEnabled) return;
    const existingTracks = new Set(pc.getSenders().map((s) => s.track));
    for (const track of this.localStream.getTracks()) {
      if (!existingTracks.has(track)) {
        pc.addTrack(track, this.localStream);
      }
    }
  }

  async createPeerAndOffer(peerId) {
    if (typeof RTCPeerConnection === 'undefined') return;
    const peer = this.ensurePeerConnection(peerId);
    this.attachLocalTracks(peer.pc);
    try {
      const offer = await peer.pc.createOffer({ offerToReceiveAudio: true });
      await peer.pc.setLocalDescription(offer);
      this.net.sendVoiceSignal('voice_offer', peerId, { offer });
    } catch {
      // ignora erro de sinalização
    }
  }

  async handleOffer(fromId, offer) {
    if (typeof RTCPeerConnection === 'undefined') return;
    const peer = this.ensurePeerConnection(fromId);
    this.attachLocalTracks(peer.pc);
    try {
      await peer.pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(answer);
      this.net.sendVoiceSignal('voice_answer', fromId, { answer });
    } catch {
      // ignora erro de negociação
    }
  }

  closePeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    try {
      peer.pc.close();
    } catch {
      // ignora
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
    }
    this.peers.delete(peerId);
    this.onSpeakingChange?.(peerId, false);
  }
}
