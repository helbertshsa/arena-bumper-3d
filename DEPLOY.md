# Guia de Deploy — Arena Bumper 3D

Este projeto foi configurado no modelo **Plug & Play**: você não precisa alterar nenhuma linha de código para publicar em produção. Basta configurar as variáveis de ambiente nos painéis do **Render** (servidor) e do **Cloudflare Pages** (frontend).

---

## 1. Subir o Servidor (`/server`) no Render

1. No painel do **Render**, clique em **New +** > **Web Service**.
2. Conecte seu repositório e configure:
   - **Root Directory**: `server`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/health`
3. Na aba **Environment** (Variáveis de Ambiente), adicione:

| Variável | Valor recomendado | Observação |
| :--- | :--- | :--- |
| `CLIENT_ORIGIN` | `https://seu-jogo.pages.dev` | URL do seu site no Cloudflare Pages. Para liberar múltiplos domínios, separe por vírgula (ex: `https://a.pages.dev,https://meudominio.com`). Use `*` apenas para testes. |
| `PORT` | *(Automático no Render)* | O Render injeta `PORT` automaticamente; não precisa fixar. |
| `SUPABASE_URL` | *(Opcional)* | URL do seu projeto Supabase, caso queira salvar vitórias direto pelo servidor. |
| `SUPABASE_SERVICE_ROLE_KEY` | *(Opcional)* | Chave `service_role` do Supabase (mantenha apenas no servidor). |

4. Após o deploy, copie a URL gerada pelo Render (ex: `https://arena-bumper-server.onrender.com`).

---

## 2. Subir o Frontend (`/client`) no Cloudflare Pages

1. No painel do **Cloudflare Pages**, crie um projeto conectado ao seu repositório e configure:
   - **Root directory (Build directory)**: `client`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
2. Em **Settings > Environment variables** (Produção e Preview), adicione:

| Variável | Valor recomendado | Observação |
| :--- | :--- | :--- |
| `VITE_WS_URL` | `wss://arena-bumper-server.onrender.com` | Endereço do servidor no Render. Se você colocar sem protocolo ou com `ws://`, o jogo converte automaticamente para `wss://` quando estiver em HTTPS. |
| `VITE_GOOGLE_CLIENT_ID` | *(Opcional)* | Seu Client ID do Google Cloud Console para habilitar o botão "Entrar com Google". Se ficar vazio, o jogo funciona normalmente com "Jogar como Convidado". |
| `VITE_SUPABASE_URL` | *(Opcional)* | URL do seu projeto Supabase para exibir o Top 5 Ranking online. |
| `VITE_SUPABASE_ANON_KEY` | *(Opcional)* | Chave pública (`anon`) do Supabase. |

> [!TIP]
> Se você ativar o **Login com Google** (`VITE_GOOGLE_CLIENT_ID`), lembre-se de adicionar a URL do Cloudflare Pages (ex: `https://seu-jogo.pages.dev`) em **Origens JavaScript autorizadas** no painel do Google Cloud Console.

---

## 3. Teste Local Rápido (Windows)

Na raiz do projeto, dê dois cliques em `iniciar_teste.bat`. Ele abrirá dois terminais:
- Servidor WebSocket rodando na porta `3001` (`npm start` em `/server`)
- Frontend Vite rodando com hot-reload (`npm run dev` em `/client`)
