/** Boot: bake the world, pick a character, then run input, simulation, picture and sound once per frame. */
import './ui/styles.css';
import { AudioEngine, type Mood } from './audio/AudioEngine.ts';
import { Input } from './engine/Input.ts';
import { Portrait } from './engine/Portrait.ts';
import { Renderer } from './engine/Renderer.ts';
import { WorldView } from './engine/WorldView.ts';
import { Game } from './game/Game.ts';
import { FIXED_DT, MAX_FRAME_DT } from './game/constants.ts';
import { biomeKey } from './game/terrain.ts';
import { SPAWN, World } from './game/World.ts';
import type { BackendAdapter } from './net/BackendAdapter.ts';
import { GoWsAdapter } from './net/GoWsAdapter.ts';
import { SaveStore } from './net/SaveStore.ts';
import { P2PMeshAdapter } from './net/P2PMeshAdapter.ts';
import { BroadcastTransport, SoloTransport, TrysteroTransport } from './net/transports.ts';
import { type WorldState, hydrate, importSnapshot } from './net/WorldStateSnapshot.ts';
import { App } from './ui/App.ts';
import { useBooth } from './ui/Doll.ts';
import { Title } from './ui/Title.ts';
import { h } from './ui/dom.ts';
import { loadPrefs } from './ui/prefs.ts';

const stage = document.getElementById('stage') as HTMLElement;
const root = document.getElementById('ui') as HTMLElement;
const query = new URLSearchParams(location.search);

/** Showers roll over every eleven minutes or so. Read from the clock, so everyone stands in the same rain. */
const rainAt = (now: number): number => {
  const t = now / 60_000;
  return Math.min(1, Math.max(0.25, 0.72 + Math.sin(t / 1.75) * 0.3 + Math.sin(t / 0.61) * 0.14));
};

function curtain(): { el: HTMLElement; say: (text: string, k: number) => void; lift: () => void } {
  const text = h('p', { role: 'status' });
  const bar = h('i');
  const el = h('div', { class: 'loading' }, text, h('div', { class: 'wick' }, bar));
  document.body.append(el);
  return {
    el,
    say: (t, k) => {
      if (text.textContent !== t) text.textContent = t;
      bar.style.transform = `scaleX(${k})`;
    },
    lift: () => {
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 650);
    },
  };
}

/** Static baseline and local cache. A live host's copy is merged in later, when one answers. */
async function openWorld(store: SaveStore): Promise<WorldState> {
  const cache = await store.loadWorld();
  try {
    const res = await fetch('./world-state.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return hydrate(null, cache, await importSnapshot(await res.text())).state;
  } catch (err) {
    if (!cache) throw new Error('Could not load the world. Check your connection and try again.', { cause: err });
    console.warn('Static world record unavailable; using the copy on this device.', err);
    return cache;
  }
}

function backend(world: World): BackendAdapter {
  const server = query.get('server');
  if (server && /^wss?:\/\//.test(server)) return new GoWsAdapter(server);
  const net = query.get('net');
  return new P2PMeshAdapter(net === 'off' ? new SoloTransport() : net === 'local' ? new BroadcastTransport() : new TrysteroTransport(), world);
}

/**
 * Browsers stop drawing hidden tabs, but a hidden tab may still be hosting an area for other people.
 * Worker timers keep running there, so the simulation carries on for as long as anyone needs it.
 */
function keepHosting(game: Game): void {
  const src = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' }));
  const still = { moveX: 0, moveY: 0, sprint: false };
  let last = 0;
  new Worker(src).onmessage = () => {
    const now = performance.now();
    if (document.hidden && game.net.status.peers > 0 && last > 0) {
      for (let left = Math.min(0.25, (now - last) / 1000); left > FIXED_DT; left -= MAX_FRAME_DT) game.frame(Math.min(left, MAX_FRAME_DT), still);
    }
    last = now;
  };
}

async function boot(): Promise<void> {
  const cover = curtain();
  cover.say('Starting up', 0.05);
  const prefs = loadPrefs();
  const store = await SaveStore.open();
  const state = await openWorld(store);
  const world = new World();
  const r = new Renderer(stage, world, prefs.low);
  useBooth(new Portrait(r));
  r.motion = !prefs.still;
  r.onAutoLow = () => r.setLow(true);
  await r.preload(SPAWN.x, SPAWN.y, (k) => cover.say('Building the world', 0.1 + k * 0.9));

  const audio = new AudioEngine();
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => audio.unlock());
  const mood: Mood = { biome: 'sunken', dredge: 0.3, composure: 100, tension: 0, rain: 0.8, indoors: false, wyrm: 0, night: 0.3 };

  /* The title stands over the living world. */
  let last = performance.now();
  let title = true;
  const idle = (now: number): void => {
    if (!title) return;
    const dt = Math.min(MAX_FRAME_DT, (now - last) / 1000);
    r.judging = now - last < 350 && document.hasFocus();
    last = now;
    r.rainLevel = 1;
    r.daylight = 0.42;
    r.dredge = 0.3;
    r.eye.yaw = Math.PI + 0.55 + (r.motion ? Math.sin(r.time * 0.05) * 0.35 : 0);
    r.eye.pitch = 0.12;
    r.eye.want = 7;
    r.beginLights();
    r.render(dt, SPAWN.x, SPAWN.y);
    audio.update(mood, SPAWN.x, SPAWN.y);
    requestAnimationFrame(idle);
  };
  requestAnimationFrame(idle);
  cover.lift();

  const { hero, account, fresh } = await new Title(root, store).choose();
  title = false;
  r.eye.pitch = 0.24;
  r.eye.want = 4.9;
  const game = new Game(world, hero, state, backend(world));
  if (Math.hypot(hero.x - SPAWN.x, hero.y - SPAWN.y) > 12) {
    const wait = curtain();
    await r.preload(hero.x, hero.y, (k) => wait.say('Loading the area around you', k));
    wait.lift();
  }

  const view = new WorldView(r, game, stage);
  view.adopt((i) => r.isLoaded(i));
  const input = new Input();
  input.attach(stage);
  const applyPrefs = (): void => {
    r.motion = !prefs.still;
    r.setLow(prefs.low);
  };
  const app = new App({ root, game, input, audio, prefs, store, account, onPrefs: applyPrefs });
  r.onAutoLow = () => {
    // For this visit only. One bad minute should not dim the game for good.
    prefs.low = true;
    r.setLow(true);
    app.toast('The game was running slowly, so the lighting has been turned down. You can turn it back up in Settings.');
  };
  game.ui = app;
  game.audio = audio;
  game.fx = view;
  const failed = (err: unknown): void => {
    console.error('Saving failed', err);
    app.toast('Could not save your character. Your browser may be out of storage space.', 'bad');
  };
  game.onSave = (l) => void store.save(l).catch(failed);
  game.onJourney = (x, y) => {
    const wait = curtain();
    input.captured = true;
    // Face the stable, so the camera stands in the street and not in the hay.
    game.player.heading = r.eye.yaw = Math.PI;
    void r.preload(x, y, (k) => wait.say('On the road', k)).then(wait.lift);
  };
  game.onWorldSave = (w) => void store.saveWorld(w).catch(failed);
  const onPeer = game.onPeer.bind(game);
  game.onPeer = (peer, joined) => {
    onPeer(peer, joined);
    if (joined) view.addPeer(peer);
    else view.dropPeer(peer);
  };
  await game.start();
  if (game.era) app.era(game.era);
  if (fresh) await game.announceArrival();
  document.addEventListener('visibilitychange', () => document.hidden && game.save());
  window.addEventListener('pagehide', () => {
    game.save();
    game.net.close();
  });
  keepHosting(game);
  if (import.meta.env.DEV) Object.assign(window, { vesper: { game, view, r, app, audio, input } });

  const aim = { x: 0, y: 0 };
  const vharoth = game.world.spots.find((s) => s.type === 'wyrm');
  const act = (slot: number): void => {
    // A plain strike turns to whoever is in reach. Skills go where the cursor points, or to the nearest foe without one.
    if (slot !== 0 || !game.aim(aim, 3)) {
      if (input.mouse) {
        r.toWorld(input.pointerX, input.pointerY, aim);
        game.snap(aim);
      } else if (!game.aim(aim)) {
        aim.x = game.player.x + Math.sin(r.eye.yaw) * 3;
        aim.y = game.player.y + Math.cos(r.eye.yaw) * 3;
      }
    }
    game.useSkill(slot, aim.x, aim.y);
  };
  const walk = { moveX: 0, moveY: 0, sprint: false };
  last = performance.now();
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    const dt = Math.min(MAX_FRAME_DT, (now - last) / 1000);
    r.judging = now - last < 350 && document.hasFocus();
    last = now;
    app.facing = r.eye.yaw;
    app.frame(dt);
    input.poll(dt);
    r.eye.orbit(input.look.x, input.look.y);
    r.eye.zoom(input.look.zoom);
    if (input.captured) input.drain();
    else {
      const p = game.player;
      if (input.clicked) {
        input.clicked = false;
        r.toWorld(input.pointerX, input.pointerY, aim);
        game.snap(aim, 1.1);
        game.click(aim.x, aim.y);
      }
      if (input.take('attack')) act(0);
      if (input.take('skill1')) act(1);
      if (input.take('skill2')) act(2);
      if (input.take('skill3')) act(3);
      if (input.take('consumable')) game.consume(hero.quick);
      if (input.take('interact')) game.interact();
      if (input.take('lantern')) p.lantern = !p.lantern;
      if (input.take('crouch')) p.crouch = !p.crouch;
    }
    // Keys and thumbs push relative to the view.
    const fx = Math.sin(r.eye.yaw);
    const fy = Math.cos(r.eye.yaw);
    walk.moveX = -fx * input.moveY - fy * input.moveX;
    walk.moveY = -fy * input.moveY + fx * input.moveX;
    walk.sprint = input.sprint;
    game.frame(dt, walk);
    r.eye.follow(game.player.heading, game.player.speed > 0.4 && game.player.casting < 0 ? (input.moveX || input.moveY ? 0.75 : 1.4) : 0, dt);
    r.rainLevel = rainAt(Date.now());
    view.frame(dt);
    const p = game.player;
    mood.biome = biomeKey(world.biomeAt(p.x, p.y));
    mood.dredge = game.dredge;
    mood.composure = p.composure;
    mood.tension = game.tension;
    mood.rain = r.rain;
    mood.indoors = p.indoors;
    mood.wyrm = vharoth ? Math.max(0, 1 - Math.hypot(vharoth.x - p.x, vharoth.y - p.y) / 26) : 0;
    mood.night = 1 - game.daylight;
    audio.update(mood, p.x, p.y, r.eye.yaw);
  };
  requestAnimationFrame(loop);
}

boot().catch((err: unknown) => {
  console.error(err);
  document.querySelector('.loading')?.remove();
  document.body.append(h('div', { class: 'loading', role: 'alert' },
    h('p', {}, err instanceof Error ? err.message : 'Something went wrong while loading.'),
    h('button', { type: 'button', class: 'btn main', click: () => location.reload() }, 'Try again')));
});
