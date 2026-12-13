# EchoPlaza

Anonymous 3D forest spatial audio hangout, anime avatar customizer, real-time Web Audio voice effects, and **Slugger Bash** multiplayer party game. No login required — enter any room number or share a `?room=CODE` link and start playing across devices.

## Features

- **Zero-Login Cross-Device Rooms**: Enter any number or code (or share `?room=CODE`). Works out of the box on both **Vercel** (zero-config peer-to-peer WebRTC rooms & audio) and Node.js WebSocket servers (`server.ts`).
- **Anime Avatars & Cartoon Lobby Presets**: Pick a famous-style quick preset (`Riku`, `Hana`, `Kai`, `Mina`, `Ren`, `Neko`, `Yuna`, `Sora`) or customize anime boy/girl rigs, hair, outfits, eye colors, and bats including **The Hell Slugger**.
- **Daytime Forest Clearing & Ambient Music**: Multi-branch forest trees, grass meadow, wildflowers, and gentle procedural forest music.
- **Real-Time Spatial Audio & Voice Effects**: WebRTC peer audio routed through Web Audio `PannerNode` (HRTF) 3D positioning, stage-wide acoustic broadcast, plus 6 live voice effects (`Natural`, `Robot`, `Helium`, `Deep Bass`, `Radio`, `Hall`) and a self-monitor toggle.
- **Slugger Bash Mini-Game**: Whack running 3D mice (`+25`), cockroaches (`+15`), and rival players (`+30` + knockback) with your bat (`F`, `E`, or click).

## Local Development

```bash
npm install
npm run dev
```

Runs the Express + WebSocket server and Vite dev middleware at `http://localhost:3000`.

## Deploying to GitHub & Vercel (Zero Extra Setup)

1. Push this repository to **GitHub**.
2. Go to **Vercel** → **Add New Project** → **Import** your GitHub repository → click **Deploy** (`vercel.json` builds the frontend with `npx vite build`).
3. No environment variables are required! Deployed on Vercel, EchoPlaza automatically connects players across different devices and networks using serverless WebRTC (`PeerJS`) room hosting, spatial voice audio, chat, and Slugger Bash sync.
4. *(Optional)* If you ever want a dedicated central WebSocket server, deploy `server.ts` (`npm run build && npm start`) on a Node host and set `VITE_WS_URL=wss://your-server-domain/ws` in Vercel.
