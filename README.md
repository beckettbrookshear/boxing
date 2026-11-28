# Block Brawl Boxing

A 3D arcade boxing game built to be played with an **Xbox controller**. It runs in a web browser
(including Microsoft Edge on the Xbox itself), is served by a tiny server, and is set up so it can
be packaged as an installable app later.

Right now it uses **blocky graphics** built entirely in code. The game logic and the graphics are
kept separate, so the visuals can be upgraded step by step without rewriting the gameplay.

## Run it

You need **Python 3** (no extra packages).

```bash
python3 server.py
```

It prints two addresses:

- `http://localhost:8080`: open this on the computer running the server
- `http://<your-ip>:8080`: open this on your **Xbox** or any other device on the same Wi-Fi

### Inside VS Code (built-in browser)

1. Start the server: **Terminal → Run Task… → Start game server** (or run `python3 server.py`).
2. Press **Ctrl+Shift+P**, run **Simple Browser: Show**, and enter `http://localhost:8080`.
3. Click **"Click here to play"** to give the game focus. Without focus your keys go to VS Code.
   The fight pauses automatically whenever you click back into the editor.

Inside VS Code the Fullscreen option is hidden because the built-in browser doesn't allow it. If
the bottom-right corner says the view blocks controllers, open the same address in Chrome or Edge
to use the controller. A USB cable is the easiest way to connect it on Linux.

### Docker (for running on a real server)

```bash
docker build -t block-brawl .
docker run -p 8080:8080 block-brawl
```

## Playing on Xbox

1. Start the server on a computer that's on the same network as the Xbox.
2. On the Xbox, open **Microsoft Edge** and go to `http://<your-ip>:8080`.
3. Press any button on the controller, then choose **Start Fight**.
4. Choose **Toggle Fullscreen** from the menu for the best view. The game asks Edge to send
   controller input straight to the game. If the controller drives a mouse cursor instead, check
   Edge's settings on the console for a controller or gamepad input mode.

A controller plugged into a PC (USB or Bluetooth) works the same way in Edge or Chrome.

## Controls

| Action | Xbox controller | Keyboard |
|---|---|---|
| Move / circle | Left stick / D-pad | WASD |
| Jab | A | J |
| Cross | B | K |
| Hook | X | L |
| Uppercut | Y | I |
| Block (hold) | LT or RT | Space / Shift |
| Slip left / right | LB / RB | Q / E |
| Switch camera | View | C |
| Pause | Menu | Esc |
| Get up after a knockdown | Mash punch buttons | Mash J/K/L/I |

Hit-landed rumble works on controllers that support it.

## How the fight works

- **Stamina:** every punch costs stamina. A tired boxer moves slower and hits softer.
- **Counters:** hitting someone while they are winding up or recovering does 1.5× damage.
- **Blocking:** absorbs most damage but drains stamina. Run out of stamina and your guard breaks.
  Uppercuts get through a guard the most.
- **Slips:** a well-timed LB/RB slip dodges a punch entirely.
- **Knockdowns:** a 10-count. Mash buttons to get up, and each knockdown makes it harder. Three
  knockdowns in one round is a TKO.
- **Scoring:** 10-point-must per round (more damage wins the round, and each knockdown costs a point).

There are 3 opponents with different strengths, 3 difficulty levels, and options for the number of
rounds and the round length.

## Project layout

```
server.py                 Static web server (Python stdlib); also /healthz for hosting
Dockerfile                Container for deploying to any server
public/
  index.html, css/        Page, HUD and menus (sized for TVs, with title-safe margins)
  manifest.webmanifest    Makes it an installable app (PWA)
  sw.js                   Offline caching (works on https or localhost)
  js/main.js              Game flow, menus, roster
  js/input.js             Xbox controller + keyboard, rumble
  js/audio.js             Synthesized sound effects (no audio files yet)
  js/game/                PURE GAME LOGIC: fighter.js, match.js, controllers.js (AI)
  js/render/blocky.js     Current graphics tier (Three.js boxes)
  vendor/three.module.js  Three.js r170, stored locally so it works offline
  vendor/addons/          Official Three.js add-ons used by HD (bloom, reflections)
  dev/sim.html            Simulates 12 CPU-vs-CPU fights, for balance testing
tools/make_icons.py       Regenerates the PNG app icons
```

## Roadmap: blocky to high-end graphics

Gameplay never touches the graphics code. A renderer only has to provide `setFighters()`,
`effect()`, `render()` and `resize()`.

1. **Blocky** (`render/blocky.js`): boxes built in code, procedural animation, synthesized audio.
2. **Smooth** (`render/smooth.js`): rounded bodies with muscles and faces, glossy gloves, satin
   trunks, round ropes, colored rim lighting, and a rounded crowd.
3. **HD** (`render/hd.js`, the default): sculpted, organic bodies (curved biceps, calves and a
   V-shaped torso), a sculpted head with eyelids, lips and nose, knees and ankles for a crouched
   boxing stance, reflections on skin and gloves, glowing lights, smoother edges, and soft shadows
   under the feet. It is still built entirely in code. If a device can't run it, the game falls
   back to Smooth, then Blocky.

   Switch between styles with **Graphics** on the title menu. `dev/model.html?g=hd&view=face`
   shows close-ups of the boxer models.
4. **Modeled:** replace the code-built bodies with `.glb` models (made in Blender) loaded with
   Three.js's `GLTFLoader`, and add recorded sound effects.
5. **Detailed:** rigged and skinned characters with mocap animations, PBR materials,
   post-processing (bloom, depth of field, motion blur), and sweat and impact effects.
6. **High end:** if you outgrow the browser, the logic in `js/game/` is simple enough to port to
   Unity or Unreal (the only route to a native, retail Xbox release through the ID@Xbox program).

To add a tier, create `js/render/hd.js` with the same methods and switch the import in `main.js`.
You can also offer both as a "Graphics quality" setting.

## Turning it into an app later

The game is already a **Progressive Web App** (manifest, icons, service worker). Host it on HTTPS
and then:

- **Xbox / Windows (Microsoft Store):** go to [PWABuilder](https://www.pwabuilder.com), enter your
  site's URL and download the Windows package. Submit it through Partner Center. PWAs can be
  published to the Xbox Store as UWP/MSIX apps.
- **Install directly:** in Edge or Chrome on PC, use the "Install app" icon in the address bar.
- **Android / iOS:** wrap `public/` with [Capacitor](https://capacitorjs.com).
- **Desktop (Steam, etc.):** wrap `public/` with Electron or Tauri.

Online multiplayer would plug into the same structure: a `NetworkController` in
`js/game/controllers.js` next to the human and AI controllers, plus a WebSocket endpoint on the
server.
