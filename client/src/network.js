function resolveWebSocketUrl() {
  let raw = (import.meta.env.VITE_WS_URL || '').trim();
  if (!raw) {
    throw new Error(
      'Variável VITE_WS_URL não configurada. Defina o endereço do servidor WebSocket no .env.'
    );
  }

  const isHttps = window.location.protocol === 'https:';

  if (!/^wss?:\/\//i.test(raw)) {
    raw = (isHttps ? 'wss://' : 'ws://') + raw.replace(/^\/+/, '');
  } else if (isHttps && raw.toLowerCase().startsWith('ws://')) {
    raw = 'wss://' + raw.slice(5);
  }

  return raw;
}

export class NetworkClient {
  constructor() {
    this.ws = null;
    this.playerId = null;
    this.handlers = new Map();
  }

  on(event, fn) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(fn);
  }

  emit(event, payload) {
    const list = this.handlers.get(event);
    if (!list) return;
    for (const fn of list) fn(payload);
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve, reject) => {
        this.ws.addEventListener('open', () => resolve(), { once: true });
        this.ws.addEventListener(
          'error',
          () => reject(new Error('Falha ao conectar no servidor.')),
          { once: true }
        );
      });
    }

    const url = resolveWebSocketUrl();

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.emit('connected');
        resolve();
      });

      ws.addEventListener('message', (ev) => {
        let data;
        try {
          data = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (data.type === 'welcome') {
          this.playerId = data.playerId;
        }
        this.emit(data.type, data);
      });

      ws.addEventListener('close', () => {
        this.emit('disconnected');
      });

      ws.addEventListener('error', () => {
        reject(new Error(`Não foi possível conectar ao servidor WebSocket (${url}).`));
      });
    });
  }

  send(type, payload = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type, ...payload }));
  }

  joinPublic(name, auth = null, customization = null) {
    this.send('join_public', { name, auth, customization });
  }

  createPrivate(name, auth = null, customization = null) {
    this.send('create_private', { name, auth, customization });
  }

  joinPrivate(code, name, auth = null, customization = null) {
    this.send('join_private', { code, name, auth, customization });
  }

  updateCustomization(customization) {
    this.send('update_customization', { customization });
  }

  startMatch() {
    this.send('start_match');
  }

  leaveRoom() {
    this.send('leave_room');
  }

  sendInput({ move, jump, dash, usePower = false }) {
    this.send('input', { move, jump, dash, usePower });
  }

  sendVoiceSignal(type, targetId, payload = {}) {
    this.send(type, { targetId, ...payload });
  }

  sendVoiceSpeaking(speaking) {
    this.send('voice_speaking', { speaking: Boolean(speaking) });
  }

  disconnect() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignora
      }
      this.ws = null;
    }
  }
}
