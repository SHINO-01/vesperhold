/** The sheets of parchment. Each function builds one panel from the current state of the game. */
import { CODEX } from '../game/Codex.ts';
import { RECIPES, canCraft } from '../game/Alchemy.ts';
import { abandon, type Offer, nextStory, offers, type QuestDef, questOf, storyFrom } from '../game/Quests.ts';
import { MAX_LEVEL, SKILL_LEVEL, TRADES, TRADE_IDS, levelOf, levelPart, rankOf, rankPart, xpAt, xpStep } from '../game/Progress.ts';
import { NPCS, npcFace } from '../game/content/npcs.ts';
import { SKILLS, SKILLSET } from '../game/content/skills.ts';
import { MAX_PARTY } from '../game/Party.ts';
import { EMOTES, INSTRUMENTS } from '../game/content/emotes.ts';
import { FACTIONS, FACTION_IDS, SUBFACTIONS } from '../game/content/factions.ts';
import { EDIBLE, ITEMS, type ItemId } from '../game/content/items.ts';
import { BRIBE, CRATE_COST, JOIN_CREDIBILITY, MULE_FEE } from '../game/Dealings.ts';
import type { Game } from '../game/Game.ts';
import type { PanelId } from '../game/hooks.ts';
import { type Pack, maxVitality, packSlots, STACK, usedSlots } from '../game/character.ts';
import { TOWNS, type Spot } from '../game/World.ts';
import { TRIBUTE } from '../game/worldOps.ts';
import { METER_IDS, type ChronicleEntry, type EntryKind, type MeterId, type RegionId } from '../net/WorldStateSnapshot.ts';
import type { App } from './App.ts';
import { doll } from './Doll.ts';
import { icon, waxSeal } from './ProceduralIcons.ts';
import { ago, button, h } from './dom.ts';
import { mapView } from './WorldMap.ts';

export interface PanelView { title: string; sub?: string; body: HTMLElement; tabs?: { id: string; name: string }[]; tab?: string; width?: number }
type Build = (app: App, g: Game, spot: Spot | null) => PanelView;

export const REGION_NAMES: Record<RegionId, string> = {
  gilded: 'The Gilded Marches', salt: 'The Salt Flats of Hessam', blackbough: 'The Blackbough Reach', cinder: 'The Cinder-Scars', sunken: 'The Sunken Parishes',
};
const METER_NAMES: Record<MeterId, string> = { leakedTruth: 'What the public knows', wardIntegrity: 'Wards', dragonAlignment: 'Health of the dragons', riftSeverity: 'Rifts' };
const METER_HOW: Record<MeterId, string> = {
  leakedTruth: 'Goes up when someone posts a verified leak on a town board.', wardIntegrity: 'Goes up with every Ward-Spike and closed breach.',
  dragonAlignment: 'Goes up when people bring Vharoth things she needs.', riftSeverity: 'Creeps up by itself. Closing fissures and breaches brings it down.',
};
const KIND: Record<EntryKind, string> = { arrival: 'arrival', record: 'signed', leak: 'verified', rumor: 'rumour', decree: 'official', era: 'history' };
const count = (p: Pack, id: ItemId): number => p[id] ?? 0;
const body = (...kids: (Node | null)[]): HTMLElement => h('div', { class: 'body' }, ...kids);
const line = (name: string, ico: string, title: string, sub: string, ...end: (Node | null)[]): HTMLElement =>
  h('li', { 'data-id': name }, icon(ico, 28), h('div', { class: 'grow' }, h('strong', {}, title), sub ? h('small', {}, sub) : null), ...end);
const meter = (v: number, cls = ''): HTMLElement => h('div', { class: `meter ${cls}`, role: 'meter', 'aria-valuenow': Math.round(v), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${v}%` }));

/* ------------------------------------------------------------------ pack */

const inventory: Build = (app, g) => {
  const l = g.hero;
  const max = packSlots(l);
  const cells: HTMLElement[] = [];
  const ids = (Object.keys(l.pack) as ItemId[]).sort((a, b) => ITEMS[a].kind.localeCompare(ITEMS[b].kind) || ITEMS[a].name.localeCompare(ITEMS[b].name));
  if (!app.picked || count(l.pack, app.picked) < 1) app.picked = ids[0] ?? null;
  for (const id of ids) {
    let n = count(l.pack, id);
    while (n > 0) {
      const k = Math.min(STACK, n);
      n -= k;
      cells.push(h('button', { type: 'button', class: `slot ${ITEMS[id].contraband ? 'illicit' : ''}`, 'aria-pressed': String(app.picked === id), 'aria-label': `${ITEMS[id].name}, ${k}`, click: () => { app.picked = id; app.redraw(); } },
        icon(ITEMS[id].icon, 32), h('span', { class: 'n' }, k)));
    }
  }
  for (let i = cells.length; i < max; i++) cells.push(h('div', { class: 'slot' }));
  const id = app.picked;
  const it = id ? ITEMS[id] : null;
  const useful = id !== null && (EDIBLE[id] !== undefined || ['brineTonic', 'veilGrease', 'trueTongue', 'wyrmLure', 'tornPage'].includes(id));
  const side = it && id ? h('div', { class: 'stack' },
    h('div', { class: 'row' }, icon(it.icon, 44), h('div', {}, h('h3', { style: 'margin:0' }, it.name), h('span', { class: 'dim' }, `You have ${count(l.pack, id)}`))),
    h('p', {}, it.note), it.contraband ? h('p', { class: 'dim' }, 'Contraband. Guards will take it if they search you.') : null,
    h('div', { class: 'row wrap' },
      useful ? button(id === 'tornPage' ? 'Read' : 'Use', () => g.consume(id), 'main') : null,
      useful && id !== 'tornPage' ? button(l.quick === id ? 'On quick slot' : 'Set as quick item', () => { l.quick = id; app.changed(); }, '', l.quick === id) : null,
      button('Drop one', () => { g.spend(id, 1); app.changed(); })))
    : h('p', { class: 'dim' }, 'Your pack is empty. You can pick Salt-Fern beside most roads.');
  return { title: 'Pack', sub: `${usedSlots(l.pack)} of ${max} slots used, ${l.crowns} crowns`, body: h('div', { class: 'body pack' }, h('div', { class: 'slots' }, ...cells), side) };
};

/* ------------------------------------------------------------------ alchemy */

const alchemy: Build = (_app, g, spot) => {
  const p = g.player;
  const at = spot?.type === 'cauldron' && Math.hypot(spot.x - p.x, spot.y - p.y) < 4;
  // Hedgewitches can brew over any hearth.
  const can = at || (g.hero.allegiance === 'briar' && p.warm) || p.indoors;
  const list = RECIPES.map((r) => {
    const needs = (Object.keys(r.needs) as ItemId[]).map((k) => `${ITEMS[k].name} (you have ${count(g.hero.pack, k)})`).join(', ');
    return h('li', { style: 'align-items:flex-start' }, icon(ITEMS[r.id].icon, 40),
      h('div', { class: 'grow' }, h('strong', {}, ITEMS[r.id].name), h('small', {}, needs), h('p', {}, r.effect), h('small', {}, `Side effect: ${r.cost}`)),
      button('Brew', () => g.deals.brew(r.id), 'main small', !can || !canCraft(g.hero.pack, r.id)));
  });
  return { title: 'Recipes', sub: can ? 'You can brew here.' : 'You need a cauldron to brew. There is one in every town and one at the Coven camp.', body: body(h('ul', { class: 'lines' }, ...list)) };
};

/* ------------------------------------------------------------------ character */

const hero: Build = (_app, g) => {
  const l = g.hero;
  const level = levelOf(l.xp);
  const top = level >= MAX_LEVEL;
  const bar = (name: string, v: number, note: string, cls = 'good'): HTMLElement => h('div', {}, h('div', { class: 'row' }, h('strong', { class: 'grow' }, name), h('span', { class: 'num' }, note)), meter(v, cls));
  return { title: l.title ? `${l.name}, ${l.title}` : l.name, sub: `Level ${level}, ${FACTIONS[l.allegiance].name}`, body: body(
    h('div', { class: 'row about' }, h('div', { class: 'face' }, sized(doll(l.look))),
      h('div', { class: 'stack grow' },
        bar('Experience', levelPart(l.xp) * 100, top ? 'top level' : `${Math.floor(l.xp - xpAt(level))} of ${xpStep(level)}`),
        bar('Credibility', l.credibility, String(Math.round(l.credibility))),
        h('p', { class: 'dim' }, l.credibility < JOIN_CREDIBILITY ? `Credibility goes up when you do things people can check. At ${JOIN_CREDIBILITY}, some of the people you talk to will start telling you more.` : 'People take your word for things now, including some people who keep secrets.'),
        h('p', {}, `${maxVitality(l)} Vitality, ${packSlots(l)} pack slots, ${l.crowns} crowns, ${Math.round(g.explored.part * 100)}% of the map walked.`))),
    h('h3', {}, 'Skills'),
    h('ul', { class: 'lines' }, ...SKILLSET[l.allegiance].map((id, n) => {
      const s = SKILLS[id];
      const need = SKILL_LEVEL[n] ?? 1;
      return h('li', { class: level < need ? 'off' : '' }, icon(s?.icon ?? 'strike', 28), h('div', { class: 'grow' }, h('strong', {}, s?.name ?? ''), h('small', {}, s?.tip ?? '')), h('span', { class: level < need ? 'num' : 'num key-no' }, level < need ? `level ${need}` : `key ${n + 1}`));
    })),
    h('h3', {}, 'Trades'),
    h('ul', { class: 'lines' }, ...TRADE_IDS.map((t) => {
      const r = rankOf(l.trades[t]);
      return h('li', {}, icon(TRADES[t].icon, 28), h('div', { class: 'grow' }, h('strong', {}, `${TRADES[t].name}, rank ${r}`), h('small', {}, r > 0 ? TRADES[t].gives(r) : TRADES[t].how), meter(rankPart(l.trades[t]) * 100, 'good')));
    })),
    h('h3', {}, 'Suspicion'),
    h('p', { class: 'dim' }, 'How much each group has got against you. It wears off with time. The Iron Order searches you more as theirs goes up.'),
    h('ul', { class: 'lines' }, ...FACTION_IDS.map((id) => h('li', {}, waxSeal(id, 38), h('div', { class: 'grow' }, h('strong', {}, FACTIONS[id].name), h('small', {}, FACTIONS[id].face), meter(l.notoriety[id])), h('span', { class: 'num' }, Math.round(l.notoriety[id]))))),
    l.sub ? h('div', {}, h('h3', {}, `Secretly, ${SUBFACTIONS[l.sub].name}`), h('p', { class: 'under' }, SUBFACTIONS[l.sub].creed), h('p', { class: 'dim' }, l.deeds === 1 ? 'You have one thing to report to your contact.' : `You have ${l.deeds} things to report to your contact.`)) : null) };
};
const sized = (c: HTMLCanvasElement): HTMLCanvasElement => {
  c.style.width = '100%';
  return c;
};

/* ------------------------------------------------------------------ journal */

const pay = (d: QuestDef): string => `${d.crowns} crowns, ${d.xp} experience, ${d.cred} credibility`;
const journal: Build = (app, g) => {
  const l = g.hero;
  const tab = app.tab || 'quests';
  const tabs = [{ id: 'quests', name: 'Quests' }, { id: 'codex', name: 'Codex' }, { id: 'world', name: 'The world' }];
  const view = { title: 'Journal', tabs, tab };
  if (tab === 'codex') {
    const known = CODEX.filter((c) => l.codex.includes(c.id)).length;
    const out: Node[] = [h('div', { class: 'row' }, h('div', { class: 'grow' }, meter((known / CODEX.length) * 100, 'good')), h('span', { class: 'num' }, `${known} of ${CODEX.length}`))];
    for (const s of ['Truths', 'Places', 'Flora', 'Fauna', 'Anomalies', 'Brews'] as const) {
      const set = CODEX.filter((c) => c.section === s);
      const have = set.filter((c) => l.codex.includes(c.id));
      out.push(h('h3', {}, `${s} (${have.length} of ${set.length})`));
      if (have.length) out.push(h('ul', { class: 'lines' }, ...have.map((c) => h('li', {}, h('div', {}, h('strong', {}, c.name), h('small', {}, c.note))))));
    }
    return { ...view, body: body(...out) };
  }
  if (tab === 'world') {
    const v = (m: MeterId): string => String(Math.round(g.state.globalMeters[m].v));
    return { ...view, body: body(
      h('p', {}, 'All the players in the world push these four numbers around. When one of the endings below is reached, it happens to everybody and there is no going back.'),
      h('ul', { class: 'lines' }, ...METER_IDS.map((m) => h('li', {}, h('div', { class: 'grow' }, h('strong', {}, METER_NAMES[m]), h('small', {}, METER_HOW[m]), meter(g.state.globalMeters[m].v, m === 'riftSeverity' ? '' : 'cold')), h('span', { class: 'num' }, v(m))))),
      h('h3', {}, 'Possible endings'),
      h('ul', { class: 'lines' },
        line('a', 'wyrm', 'The Quiet Reforge', 'Public knowledge 75, wards 60, dragons 70, and rifts down to 45 or less.'),
        line('b', 'eye', 'The Pale Eclipse', 'Rifts 80 with wards still at 60, and public knowledge under 50.'),
        line('c', 'thorn', 'The Wild Reclamation', 'Rifts 75, wards under 22, and dragons under 28.'))) };
  }
  const next = nextStory(l);
  const who = next && NPCS.find((n) => n.id === next.def.giver);
  const rows = l.active.map((a) => {
    const d = questOf(a.id);
    if (!d) return null;
    const on = l.track === a.key;
    const from = NPCS.find((n) => n.id === d.giver);
    return h('li', { class: 'quest' }, waxSeal(d.from, 44), h('div', { class: 'grow' }, h('strong', {}, d.name), h('p', {}, d.goal.n > 1 ? `${d.task} (${a.progress} of ${d.goal.n})` : d.task), h('small', {}, `${from ? `${from.name}: ` : ''}"${d.text}"`), h('small', { class: 'pay' }, pay(d))),
      h('div', { class: 'stack acts' }, button(on ? 'Following' : 'Follow', () => { g.follow(a.key); app.redraw(); }, on ? 'main small' : 'small'), button('Drop', () => { abandon(l, a.key); g.guide.aim(); app.changed(); app.redraw(); }, 'small')));
  });
  return { ...view, sub: 'Follow a quest and the gold trail will lead you to it.', body: body(
    rows.length ? h('ul', { class: 'lines' }, ...rows) : h('p', {}, "You've no quests at the moment."),
    next?.state === 'open' && who ? h('p', { class: 'note' }, `${who.name} in ${TOWNS.find((t) => t.id === who.town)?.name ?? 'town'} wants to talk to you.`) : null,
    h('p', { class: 'dim' }, `There's more work on the notice board in every town. You've finished ${l.done.length} so far.`)) };
};

/* ------------------------------------------------------------------ people */

const people: Build = (app, g) => {
  const p = g.party;
  const near = [...g.net.peers.values()].filter((v) => v.lastSeen > 0);
  const mates = [...p.members].map(([uid, name]) => {
    const v = g.net.peers.get(uid);
    return line(uid, 'peers', name, v ? `Level ${v.card.level} ${FACTIONS[v.card.allegiance].name}` : 'Too far away to see');
  });
  return { title: 'People', sub: g.net.status.mode === 'solo' ? 'You are playing offline.' : near.length === 0 ? 'There is nobody near you right now.' : near.length === 1 ? 'One other player is nearby.' : `${near.length} other players are nearby.`, body: body(
    p.asks.size ? h('div', {}, h('h3', {}, 'Invitations'), h('ul', { class: 'lines' }, ...[...p.asks].map(([uid, a]) => line(uid, 'peers', a.name, 'wants you in their group',
      button('Join', () => { p.accept(uid); app.redraw(); }, 'main small'), button('No thanks', () => { p.decline(uid); app.redraw(); }, 'small'))))) : null,
    h('h3', {}, 'Your group'),
    mates.length ? h('div', {}, h('ul', { class: 'lines' }, ...mates), h('div', { class: 'row', style: 'margin-top:10px' }, button('Leave the group', () => { p.leave(); app.redraw(); })))
      : h('p', { class: 'dim' }, `You're on your own. In a group of up to ${MAX_PARTY}, everybody close by gets the experience and quest credit for a kill.`),
    h('h3', {}, 'Nearby'),
    near.length ? h('ul', { class: 'lines' }, ...near.map((v) => line(v.card.uid, 'peers', v.card.title ? `${v.card.name}, ${v.card.title}` : v.card.name, `Level ${v.card.level} ${FACTIONS[v.card.allegiance].name}`,
      p.has(v.card.uid) ? h('span', { class: 'dim' }, 'in your group') : button('Invite', () => { p.invite(v.card.uid); app.redraw(); }, 'small')))) : h('p', { class: 'dim' }, 'Players show up here when they come within a few minutes\' walk. Towns and breaches are good places to look.')) };
};

/* ------------------------------------------------------------------ chronicle */

const chronicle: Build = (app, g) => {
  const region = g.regionId();
  const entries = g.state.chronicleEntries.filter((e) => e.region === region);
  const seer = g.hero.sub === 'unblotted';
  const rows = entries.slice(0, 40).map((e) => entryRow(app, g, e, seer));
  const text = h('textarea', { maxlength: 420, rows: 3, 'aria-label': 'Your entry', placeholder: 'What happened, and where?' });
  const held = count(g.hero.pack, 'testimony');
  if (held > 0 && g.testimony) text.value = g.testimony;
  const kind = h('select', { 'aria-label': 'Kind of entry', style: 'width:auto' },
    h('option', { value: 'record' }, 'Signed with my name'), h('option', { value: 'rumor' }, 'Anonymous rumour'), held > 0 ? h('option', { value: 'leak', selected: true }, 'Verified leak (uses your testimony)') : null);
  const post = button('Post it', () => {
    post.disabled = true;
    void g.write(kind.value as EntryKind, text.value).then((ok) => {
      post.disabled = false;
      if (ok) {
        text.value = '';
        text.blur();
        app.redraw();
      }
    });
  }, 'main');
  const ink = count(g.hero.pack, 'ghostInk');
  return { title: 'Town board', sub: `Everything posted in ${REGION_NAMES[region].replace(/^The /, 'the ')}`, body: body(
    entries.length ? h('div', {}, ...rows) : h('p', {}, 'Nobody has posted anything here yet.'),
    h('h3', {}, 'Write something'), text, h('div', { class: 'row wrap', style: 'margin-top:10px' }, kind, post),
    ink > 0 ? h('div', {}, h('h3', {}, 'Ghost-Ink'), h('p', {}, `You have ${ink}. Use one to black out an entry, or to forge a writ that stops sales tax in this region for three days.`),
      h('div', { class: 'row', style: 'margin-top:8px' }, button('Forge a tax writ', () => { g.deals.forge(); app.redraw(); }, '', g.deals.taxHalted))) : null) };
};
function entryRow(app: App, g: Game, e: ChronicleEntry, seer: boolean): HTMLElement {
  const struck = g.redacted.has(e.entryHash);
  const open = app.openEntry === e.entryHash;
  const hidden = struck && !seer;
  const head = h('button', { type: 'button', 'aria-expanded': String(open), click: () => {
    app.openEntry = open ? '' : e.entryHash;
    g.ftue.did('chronicle');
    g.audio.cue('paper', g.player.x, g.player.y);
    app.redraw();
  } }, h('span', { class: 'lead' }, hidden ? 'Blacked out' : e.body), h('span', { class: `tag ${e.kind}` }, KIND[e.kind]), h('span', { class: 'tag' }, ago(e.createdAt)));
  return h('article', { class: 'entry' }, head, open ? h('div', { class: 'open stack' },
    h('p', {}, h('span', { class: hidden ? 'struck' : struck ? 'under' : '', 'aria-label': hidden ? 'This text has been blacked out' : undefined }, hidden ? e.body.replace(/\S/g, 'n') : e.body)),
    h('p', { class: 'dim' }, `Posted by ${e.author}, credibility ${e.credibility}.`, struck && seer ? ' The Censors blacked this out, but you know how to read it.' : ''),
    !struck && count(g.hero.pack, 'ghostInk') > 0 ? h('div', { class: 'row' }, button('Black this out', () => { g.deals.redact(e.entryHash); app.redraw(); }, 'small')) : null) : null);
}

/* ------------------------------------------------------------------ town business */

const taker = (app: App, g: Game, o: Offer, label: string): HTMLButtonElement =>
  button(o.state === 'open' ? label : o.state === 'active' ? 'Taken' : 'Done', () => { g.take(o); app.redraw(); }, o.state === 'open' ? 'main small' : 'small', o.state !== 'open');
const contracts: Build = (app, g, spot) => {
  const list = offers(spot?.town ?? 'vesperhold', g.hero, Date.now()).map((o) => h('li', { class: 'quest' }, waxSeal(o.def.from, 44),
    h('div', { class: 'grow' }, h('strong', {}, o.def.name), h('p', {}, o.def.task), h('small', {}, `"${o.def.text}"`), h('small', { class: 'pay' }, `${pay(o.def)}${o.def.span === 'weekly' ? '. You have until the end of the week' : ''}`)),
    taker(app, g, o, 'Take it')));
  return { title: 'Notice board', sub: 'New jobs every day, and a couple of big ones each week.', body: body(h('ul', { class: 'lines' }, ...list)) };
};

const market: Build = (_app, g, spot) => {
  const r = g.region();
  const d = g.deals;
  const l = g.hero;
  const pay = spot?.town ? d.payout(spot.town) : 0;
  const goods = (Object.keys(l.pack) as ItemId[]).filter((k) => ITEMS[k].price > 0);
  return { title: 'Red Seal stall', sub: `You have ${l.crowns} crowns. Prices are ${r.priceModifier.v.toFixed(1)} times normal today.`, body: body(
    h('p', { class: 'dim' }, `The worse the fog, the higher the prices. ${d.taxHalted ? 'Nobody is collecting tax here at the moment.' : 'The Crown takes a quarter of anything you sell.'}`),
    l.crates > 0 ? h('div', { class: 'row', style: 'margin-top:12px' }, icon('crate', 34), h('div', { class: 'grow' }, h('strong', {}, l.crates === 1 ? 'One smuggled crate' : `${l.crates} smuggled crates`), h('small', { class: 'dim' }, pay > 0 ? ` worth ${pay} crowns here` : ' bought here, so sell them in another town')), button('Sell the crates', () => spot?.town && d.deliver(spot.town), 'main', pay <= 0)) : null,
    h('h3', {}, 'Buy'),
    h('ul', { class: 'lines' }, ...d.stock().map((id) => line(id, ITEMS[id].icon, ITEMS[id].name, ITEMS[id].note, h('span', { class: 'num' }, `${d.buyCost(id)} crowns`), button('Buy', () => d.buy(id), 'small', l.crowns < d.buyCost(id))))),
    h('h3', {}, 'Sell'),
    goods.length ? h('ul', { class: 'lines' }, ...goods.map((id) => {
      const n = count(l.pack, id);
      return line(id, ITEMS[id].icon, `${ITEMS[id].name}, ${n}`, ITEMS[id].contraband ? 'Contraband, but he never asks.' : '', h('span', { class: 'num' }, `${d.sellGain(id)} crowns`), button('Sell one', () => d.sell(id, 1), 'small'), n > 1 ? button('Sell all', () => d.sell(id, n), 'small') : null);
    })) : h('p', { class: 'dim' }, "You've nothing he wants.")) };
};

const tavern: Build = (app, g, spot) => {
  const t = TOWNS.find((x) => x.id === spot?.town);
  const l = g.hero;
  const side = (p: Pack, deposit: boolean): HTMLElement => {
    const ids = Object.keys(p) as ItemId[];
    return ids.length ? h('div', { class: 'slots' }, ...ids.map((id) => h('button', { type: 'button', class: 'slot', 'aria-label': `${deposit ? 'Store' : 'Take'} ${ITEMS[id].name}, ${p[id]}`, title: ITEMS[id].name, click: () => g.deals.bank(id, deposit) }, icon(ITEMS[id].icon, 30), h('span', { class: 'n' }, p[id])))) : h('p', { class: 'dim' }, deposit ? 'Your pack is empty.' : 'You have nothing stored.');
  };
  return { title: t?.tavern ?? 'Tavern', sub: "It's warm in here, and nothing from the fog can get in.", body: body(
    h('div', { class: 'row wrap' }, button('Rest here', () => g.deals.rest(), 'main'), button('Play some music', () => app.open('jam', spot ?? undefined))),
    h('h3', {}, 'Your pack'), h('p', { class: 'dim' }, 'Click something to store it. You can get it back at any tavern, and guards can\'t find it.'), side(l.pack, true),
    h('h3', {}, 'Stored'), side(l.bank, false)) };
};

const stable: Build = (_app, g, spot) => {
  const l = g.hero;
  const here = spot?.town;
  const others = TOWNS.filter((t) => t.id !== here);
  const rides = others.map((t) => ({ t, fare: g.deals.fare(t.id) })).filter((o) => l.codex.includes(`place:${o.t.id}`));
  return { title: 'Drover', sub: `You have ${l.crowns} crowns.`, body: body(
    h('h3', {}, 'Take a cart'),
    rides.length === 0 ? h('p', { class: 'dim' }, "Carts go to any town you've already walked to. So far that's just this one.")
      : l.crates > 0 ? h('p', { class: 'dim' }, "\"Not with those on you. If they search my cart it's my neck.\" Sell your crates first.")
      : h('ul', { class: 'lines' }, ...rides.map(({ t, fare }) => line(t.id, 'run', t.name, REGION_NAMES[t.region], h('span', { class: 'num' }, `${fare} crowns`), button('Go', () => g.deals.ride(t.id), 'main small', fare === null || l.crowns < fare)))),
    h('h3', {}, 'Smuggle salt'),
    h('p', {}, "\"She's slow and she won't be hurried, but nothing out there bothers her. Keep her on dry ground if you can, she hates water. And go round the checkpoints, for God's sake, not through them.\""),
    l.crates > 0 ? h('p', { class: 'note' }, `You've already got ${l.crates === 1 ? 'a crate' : `${l.crates} crates`} on a mule. Sell at the stall in any other town.`)
      : h('div', { class: 'row wrap', style: 'margin-top:12px' }, ...[1, 2, 3].map((n) => button(`${n === 1 ? 'One crate' : `${n} crates`}, ${MULE_FEE + CRATE_COST * n} crowns`, () => here && g.deals.load(n, here), n === 1 ? 'main' : '', l.crowns < MULE_FEE + CRATE_COST * n))),
    h('p', { class: 'dim', style: 'margin-top:16px' }, 'What crates are going for:'),
    h('ul', { class: 'lines' }, ...others.map((t) => {
      const r = g.state.regions[t.region];
      const watch = r.scrutiny.v;
      return line(t.id, 'coin', t.name, watch > 60 ? 'Guards are searching everybody' : watch > 30 ? 'Some searches on the road' : 'Hardly any guards about', h('span', { class: 'num' }, `${(2 + (r.dredgeLevel.v / 100) * 2).toFixed(1)}x`));
    }))) };
};

const npc: Build = (app, g, spot) => {
  const n = spot?.npc;
  if (!n) return { title: 'Nobody', body: body(h('p', {}, 'They seem to have left.')) };
  const d = g.deals;
  const l = g.hero;
  const story = storyFrom(n.id, l);
  const task = story && l.active.find((a) => a.key === story.key);
  const asks = !app.line && story !== null && story.state === 'open';
  const say = app.line || (asks ? story.def.text : n.lines[0]) || '';
  const next = (): void => {
    const i = n.lines.indexOf(say);
    app.line = n.lines[(i + 1) % n.lines.length] ?? '';
    app.redraw();
  };
  const acts: (Node | null)[] = [asks ? button(story.def.id === 'under-the-scars' ? "I'll go" : "I'll do it", () => { if (g.take(story)) app.close(); }, 'main') : null, button(asks ? 'Not now' : 'Chat', next)];
  if (g.player.tongue > 0) acts.push(button('Ask for the truth', () => { app.line = d.question(n) ?? say; app.redraw(); }, 'main'));
  if (n.role === 'officer') acts.push(button(`Bribe them (${BRIBE} crowns)`, () => d.bribe(), '', l.crowns < BRIBE));
  let secret: Node | null = null;
  if (n.sub) {
    const s = SUBFACTIONS[n.sub];
    const sub = n.sub;
    if (l.sub === sub) secret = h('div', {}, h('h3', {}, s.name), h('p', { class: 'under' }, s.creed), h('div', { class: 'row', style: 'margin-top:10px' }, button(`Report what you've done (${l.deeds})`, () => d.report(sub), 'main', l.deeds < 1)));
    else if (d.trusts(n)) secret = h('div', {}, h('h3', {}, `${n.name} checks who's listening`), h('p', { class: 'under' }, `"${s.creed}"`), h('p', {}, l.sub ? `If you join ${s.name} you'll have to leave ${SUBFACTIONS[l.sub].name}${SUBFACTIONS[l.sub].rival === sub ? ', and they hate each other' : ''}.` : `They're asking you to join ${s.name}. Other players won't be able to see it.`), h('div', { class: 'row', style: 'margin-top:10px' }, button(`Join ${s.name}`, () => d.join(sub), 'main')));
    else secret = h('p', { class: 'dim', style: 'margin-top:14px' }, `You get the feeling there's something they're not telling you. Come back when you have ${JOIN_CREDIBILITY} credibility.`);
  }
  return { title: n.name, sub: n.job, body: body(
    h('div', { class: 'row about' }, h('div', { class: 'face' }, sized(doll({ ...n.look, lantern: 0, weapon: 'none', face: 0 }, npcFace(n)))), h('div', { class: 'stack grow' }, h('p', { class: 'read' }, `"${say}"`), asks ? h('p', { class: 'note' }, `${story.def.name}: ${story.def.task}. ${pay(story.def)}.`) : task && story ? h('p', { class: 'note' }, `You said you'd do something for them: ${story.def.task.toLowerCase()} (${task.progress} of ${story.def.goal.n}).`) : null, h('div', { class: 'row wrap' }, ...acts))), secret) };
};

const wyrm: Build = (_app, g) => {
  const gifts = (Object.keys(TRIBUTE) as ItemId[]);
  return { title: 'Vharoth', sub: 'Dragon, not extinct', body: body(
    h('p', { class: 'read' }, "You took her for part of the hill until she breathed. There are spear shafts all down her side, snapped off, and the skin has healed over some of them. She's lying on a crack in the ground about as long as she is. Purple light comes out from under her when she shifts, so mostly she doesn't."),
    h('div', { style: 'margin-top:14px' }, h('strong', {}, 'How she is doing'), meter(g.state.globalMeters.dragonAlignment.v, 'cold')),
    h('h3', {}, 'Give her something'),
    h('ul', { class: 'lines' }, ...gifts.map((id) => line(id, ITEMS[id].icon, ITEMS[id].name, `You have ${count(g.hero.pack, id)}`, button('Give one', () => g.deals.tribute(id), 'small', count(g.hero.pack, id) < 1))))) };
};

/* ------------------------------------------------------------------ the rest */

const map: Build = (_app, g) => ({ title: 'Map', sub: `You've walked ${Math.round(g.explored.part * 100)}% of it. The blank parts fill in as you go.`, width: 1000, body: body(mapView(g)) });

const settings: Build = (app, g) => {
  const slider = (name: string, key: 'master' | 'music' | 'sfx'): HTMLElement => h('label', { class: 'field' }, h('span', {}, name),
    h('input', { type: 'range', min: 0, max: 100, value: Math.round(app.audio.volumes[key] * 100), input: (e) => app.audio.setVolumes({ [key]: Number((e.target as HTMLInputElement).value) / 100 }) }));
  const check = (name: string, note: string, key: 'still' | 'low' | 'captions'): HTMLElement => h('li', {}, h('label', { class: 'row grow', style: 'cursor:pointer' },
    h('input', { type: 'checkbox', checked: app.prefs[key], style: 'width:20px;height:20px;accent-color:#8b352b', change: (e) => app.setPref(key, (e.target as HTMLInputElement).checked) }), h('span', { class: 'grow' }, h('strong', {}, name), h('small', {}, note))));
  const s = g.net.status;
  const host = s.hosting > 0 || import.meta.env.DEV;
  return { title: 'Settings', body: body(
    h('h3', {}, 'Sound'), h('div', { class: 'stack' }, slider('Volume', 'master'), slider('Music', 'music'), slider('Effects', 'sfx')),
    h('h3', {}, 'Display'), h('ul', { class: 'lines' },
      check('Reduce motion', 'Turns off camera shake, swaying, flicker and rain.', 'still'),
      check('Low-power lighting', 'Try this if the game runs slowly.', 'low'),
      check('Sound captions', 'Shows important sounds as text, like [Bell-Moss chimes].', 'captions')),
    ...keeping(app),
    h('h3', {}, 'Connection'),
    h('p', {}, s.mode === 'solo' ? 'You are playing offline. The world is saved on this device.' : `Connected through ${s.mode}. ${s.peers === 0 ? 'Nobody else is nearby' : s.peers === 1 ? 'One other player is nearby' : `${s.peers} other players are nearby`}, and your computer is running ${s.hosting} of the ${s.rooms} areas around you.`),
    host ? h('div', { class: 'stack', style: 'margin-top:8px' }, h('p', { class: 'dim' }, 'For the site owner: this saves the shared world as a file, which can replace public/world-state.json in the repository.'), h('div', { class: 'row' }, button('Export World Snapshot', () => void app.exportWorld()))) : null,
    h('h3', {}, 'Controls'),
    h('dl', { class: 'keys' }, ...KEYS.flatMap(([k, what]) => [h('dt', {}, k), h('dd', {}, what)])),
    h('div', { class: 'row', style: 'margin-top:16px' }, button('Save and quit', () => app.leave()))) };
};
const KEYS = [
  ['WASD or click', 'Move'], ['Drag, left and right arrows', 'Look around'], ['Wheel', 'Zoom'], ['Shift', 'Run'], ['C', 'Crouch'], ['F', 'Lantern on or off'], ['Space or right click', 'Strike'], ['1, 2, 3', 'Skills'], ['4', 'Quick item'], ['E', 'Use, talk, pick up'],
  ['H', 'Character'], ['I', 'Pack'], ['J', 'Journal'], ['M', 'Map'], ['K', 'Recipes'], ['O', 'People and group'], ['T', 'Emotes'], ['P', 'Play music'], ['Enter', 'Chat'],
] as const;

/** Backup code and password, in Settings. */
function keeping(app: App): Node[] {
  const out = h('textarea', { readonly: true, rows: 4, spellcheck: 'false', hidden: true, 'aria-label': 'Your backup code' });
  const kids: Node[] = [
    h('h3', {}, 'Backup'), h('p', {}, 'Your character is saved in this browser only. If you clear your browsing data it goes too. A backup code is your character as a long line of text that you can paste into Vesperhold anywhere else. Keep it to yourself, because anyone who has it can play your character.'),
    out,
    h('div', { class: 'row wrap', style: 'margin-top:10px' }, button('Copy backup code', () => {
      void app.backupCode().then((code) => {
        out.hidden = false;
        out.value = code;
        out.select();
        navigator.clipboard.writeText(code).then(() => app.toast('Backup code copied.', 'good'), () => app.toast('Your browser blocked copying. The code is selected, so press Ctrl+C.'));
      });
    })),
  ];
  if (app.account.guest) {
    const pass = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'New password' });
    const err = h('p', { class: 'err', role: 'alert' });
    kids.push(h('h3', {}, 'Password'), h('p', {}, "If other people use this computer you can put a password on this character. It can't be reset if you forget it."),
      h('form', { class: 'row', style: 'margin-top:8px', submit: (e) => { e.preventDefault(); app.protect(pass.value).then(() => app.toast('Password set.', 'good')).catch((x: Error) => (err.textContent = x.message)); } }, pass, h('button', { type: 'submit', class: 'btn' }, 'Set password')), err);
  }
  return kids;
}

const emote: Build = (app, g) => ({ title: 'Emotes', body: body(h('div', { class: 'row wrap' }, ...EMOTES.map((e, i) => button(e.name, () => { g.uses.emote(i); app.close(); })))) });

const jam: Build = (app, g) => ({ title: INSTRUMENTS[app.instrument] ?? 'Instrument', sub: 'Keys 1 to 8. Notes snap to a shared beat so you can play together.', body: body(
  h('div', { class: 'row wrap', style: 'margin-bottom:12px' }, ...INSTRUMENTS.map((n, i) => button(n, () => { app.instrument = i; app.redraw(); }, 'small', app.instrument === i))),
  h('div', { class: 'notes' }, ...Array.from({ length: 8 }, (_, i) => h('button', { type: 'button', class: 'btn', 'aria-label': `Note ${i + 1}`, pointerdown: () => g.playNote(app.instrument, i), click: (e) => (e as MouseEvent).detail === 0 && g.playNote(app.instrument, i) }, String(i + 1))))) });

const echo: Build = (app) => ({ title: app.page.title, body: body(h('p', { class: 'read' }, app.page.text)), width: 600 });

export const PANELS: Record<PanelId, Build> = { inventory, alchemy, hero, journal, people, chronicle, contracts, market, tavern, stable, npc, wyrm, map, settings, emote, jam, echo };
