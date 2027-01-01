let inMemoryUser = null;

function decodeJwtPayload(token) {
  const part = token.split('.')[1];
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  const json = decodeURIComponent(
    atob(base64)
      .split('')
      .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
      .join('')
  );
  return JSON.parse(json);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Falha ao carregar Google Identity Services.'));
    document.head.appendChild(script);
  });
}

export function getSavedUser() {
  return inMemoryUser;
}

export function saveUser(user) {
  inMemoryUser = user || null;
}

export function clearUser() {
  inMemoryUser = null;
}

export function loginAsGuest(nickname) {
  const clean = (nickname || '').trim() || `Convidado_${Math.floor(100 + Math.random() * 900)}`;
  const user = {
    id: `guest_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: clean.slice(0, 18),
    isGuest: true,
    avatar: '',
  };
  saveUser(user);
  return user;
}

export async function initGoogleAuth({ buttonContainer, hintElement, onLogin }) {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();

  if (!clientId) {
    if (hintElement) {
      hintElement.textContent =
        'Convidado joga com esfera aleatória, sem ranking e sem chat de voz. Conta Google libera personalização na nuvem, pontuação e voz.';
    }
    return;
  }

  try {
    await loadScript('https://accounts.google.com/gsi/client');

    if (!window.google?.accounts?.id) {
      throw new Error('SDK do Google não inicializou.');
    }

    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => {
        try {
          const payload = decodeJwtPayload(response.credential);
          const user = {
            id: `google_${payload.sub}`,
            name: (payload.name || payload.given_name || 'Jogador').slice(0, 18),
            email: payload.email || '',
            avatar: payload.picture || '',
            isGuest: false,
          };
          saveUser(user);
          onLogin(user);
        } catch {
          if (hintElement) {
            hintElement.textContent = 'Não foi possível concluir o login Google. Tente novamente.';
          }
        }
      },
      error_callback: () => {
        if (hintElement) {
          hintElement.textContent = 'Não foi possível abrir o login Google agora. Tente novamente ou jogue como Convidado.';
        }
      },
    });

    if (buttonContainer) {
      buttonContainer.innerHTML = '';
      window.google.accounts.id.renderButton(buttonContainer, {
        theme: 'filled_blue',
        size: 'medium',
        shape: 'pill',
        text: 'signin_with',
      });
    }

    if (hintElement) {
      hintElement.textContent =
        'Convidado joga com esfera aleatória, sem ranking e sem chat de voz. Conta Google libera personalização salva na nuvem, pontuação e voz.';
    }
  } catch {
    if (hintElement) {
      hintElement.textContent =
        'Login Google indisponível no momento. Você pode jogar como Convidado normalmente.';
    }
  }
}
