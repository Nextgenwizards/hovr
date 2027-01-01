# Hovr

A small 2D virtual office. Pick an avatar (ball, car, UFO or blob), move around with WASD or the arrow keys, and talk to whoever is near you. You can share your screen with the people you're talking to.

## How talking works
- **Open floor:** you hear people inside your dashed circle. They get quieter as they move away, and the call drops when they're out of range.
- **Rooms** (Meeting Room, Lounge, Focus Room A/B): everyone in the same room hears each other at full volume. Walls block sound, so people outside a room can't hear in, and vice versa.
- **Screen share:** the 🖥️ button shares your screen with everyone who can hear you. Click a shared screen to see it big.
- **Sharing sound:** in Chrome or Edge, share a tab with "Also share tab audio" on. On some computers, recent versions can also share the sound of a window or the whole computer; Hovr leaves its own voices out so nobody hears an echo. Firefox and Safari share the picture only.
- **M** mutes and unmutes you. Everyone starts muted. After a dropped connection your mic stays as it was.

## Team features
- **Together panel:** when you can hear someone, a panel at the top shows where you are (the room, or whose desk), everyone's ball, who is muted or talking, and shared screens. The two arrow buttons make it smaller or fill the window; Esc leaves the full view.
- **Emotes:** the 😀 button or keys 1 to 4 float an emote above you. Key 5 raises your hand until you press it again.
- **Status:** Available, Busy, Away or Do not disturb, shown as a dot by your name. Do not disturb silences everything, blocks waves, turns your mic off and blurs your view of the office.
- **Wave and find:** in the 👥 list, wave at someone (you both get a sound and a notice; theirs stays up with how long ago it was until they go to you or dismiss it) or click their name to run to them.
- **Look around:** drag the map to see another part of the office; walking or **Back to me** brings you back. Zooming out all the way shows the whole office.
- **Click someone** (their ball, their name, or their face in the together panel) to wave or go to them. If they're on do not disturb, it says so instead of offering a wave.
- **Mute someone:** point at their face in the together panel and press **Mute**, or use the 👥 list. It turns their microphone off for everybody; they're told who did it and can unmute themselves. Nobody can turn on someone else's microphone.

Audio and screens go directly between browsers (WebRTC). The server only keeps positions and helps browsers find each other.

## The office map
- **Map maker** (admins, 🎨 Edit map): drag objects in, move, turn, recolour, stretch or delete them, change floors and the seasonal theme, then **Save for everyone**. It won't save a map that blocks a room, a desk or the entrance. Walls and rooms are fixed.
- **Links:** select an object in the map maker and paste a link. Clicking that object then offers to open it.
- **Your desk:** claim one, then **Decorate** it or **Lock** it. While it's locked, nobody else can walk in or hear you from outside. Only its owner can lock or unlock it, admins included, and it stays locked until they unlock it. Desks, decorations and the map are saved in `DATA_DIR/office.json`.
- **Lounge** plays soft music that each person can switch off. 🎉 throws confetti.
- **Day and night:** the office follows each person's own computer clock. It dims a little between 5:30 and 8 PM, lamps come on one by one, and it brightens again between 6 and 7:30 AM. Add `?hour=21` to the address to preview another time. The map maker always shows daylight.

Code: `public/map.js` (rooms, object catalog, built-in layout, checks; shared with the server), `public/art.js` (drawing), `public/light.js` (day and night), `public/mapmaker.js`, `public/extras.js`, `public/together.js` (the panel at the top), `office.js` (saving).

## Run locally
```
npm install
npm start
```
Open http://localhost:3000 in two browser windows.

## Deploy on Railway
1. New project, then Deploy from GitHub repo, pick this repo. Railway detects Node and runs `npm start`.
2. In Settings, Networking, click Generate Domain.
3. Optional variables (Variables tab):

| Variable | What it does |
|---|---|
| `ADMIN_EMAIL` | Your email. You become the admin. On first start the logs show a one-time link to set your password. |
| `DATA_DIR` | Where accounts are saved. Point it at a Railway volume (e.g. `/data`) so they survive updates. |
| `PUBLIC_URL` | The site address, used in the admin setup link (e.g. `https://hovr.nextgenwizards.com`). |
| `MAX_PLAYERS` | Defaults to 50. |
| `TURN_URLS` | Comma-separated TURN server URLs, e.g. `turn:turn.example.com:3478,turns:turn.example.com:5349` |
| `TURN_SECRET` | Shared secret for a coturn server using `use-auth-secret` (preferred) |
| `TURN_USERNAME` / `TURN_CREDENTIAL` | Static TURN login, if you don't use `TURN_SECRET` |

### About TURN
Without a TURN server, most people connect fine, but people behind strict office or mobile networks may not hear each other. A small coturn server (for example on a Contabo VPS) fixes that. Set `TURN_URLS` and `TURN_SECRET` once it's running.

## Limits
- Everyone connects to everyone nearby directly, so a single room works best with up to about 8 to 10 people talking.
- Staying logged in: a login lasts a year from your last visit, and being idle never ends it. After a dropped connection (sleep, wifi, a server restart) you come back to the same spot on your own.
- Accounts: only people the admin adds can log in. The admin panel (🛡️) adds people, copies login links, makes other people admins, and removes people (they are kicked out at once). The `ADMIN_EMAIL` person always stays an admin.
- Desktop browsers only for now (no touch controls). Screen sharing needs Chrome, Edge or Firefox on a computer.
