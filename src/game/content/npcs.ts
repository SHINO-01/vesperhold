import type { TownId } from '../World.ts';
import { hashString } from '../../engine/Prng.ts';
import type { Face } from './looks.ts';
import type { FactionId, SubfactionId } from './factions.ts';

export interface NpcDef {
  id: string;
  name: string;
  role: 'keeper' | 'officer' | 'contact' | 'folk';
  town: TownId;
  dx: number;
  dy: number;
  look: { mantle: number; hood: number; accent: number; build: number };
  faction?: FactionId;
  sub?: SubfactionId;
  /** What they do, shown under their name. */
  job: string;
  lines: readonly string[];
}

const L = (mantle: number, hood: number, accent: number, build = 1): NpcDef['look'] => ({ mantle, hood, accent, build });

const WOMEN = new Set(['maud', 'corvane', 'bette', 'wenna', 'isaura', 'lisbet']);
export const npcFace = (n: NpcDef): Face => ({ seed: 100 + (hashString(n.id) % 800), soft: WOMEN.has(n.id) });

export const NPCS: readonly NpcDef[] = [
  /* Vesperhold */
  { id: 'maud', name: 'Maud Fennick', role: 'keeper', town: 'vesperhold', dx: -4.6, dy: -0.8, look: L(1, 0, 3), faction: 'lantern', job: 'Keeps the Drowned Lantern', lines: [
    "Boots off if they're wet. They're wet. Everybody's are wet.",
    "You'll hear a bell out on the east road. Leave it be. Our tower went under when I was a girl and there's been no bell in this parish since.",
    "Half the last salt ration was chalk. I weighed it on my own scales, and then I weighed it on the priest's in case mine were wrong.",
    "Room's three crowns if you can pay and nothing if you can't, but you'll help with the pots."] },
  { id: 'osric', name: 'Sergeant Osric Vane', role: 'officer', town: 'vesperhold', dx: 8.6, dy: 2, look: L(4, 3, 0, 2), faction: 'iron', job: 'Iron Order, checkpoint duty', lines: [
    "Pack on the table, please. No, the other table, that one's got my lunch on it.",
    "I've been on my feet since four. If you're going to be difficult, could you be difficult to Corporal Ames?",
    "Temporary, they said, when they brought the Edict in. My dad said that to people at this same post."] },
  { id: 'pell', name: 'Pell the Cantor', role: 'contact', town: 'vesperhold', dx: -12.4, dy: 4.4, look: L(3, 1, 5), faction: 'censors', sub: 'unblotted', job: 'Sings at the chapel of ease', lines: [
    "Oh! Sorry. You made me jump. I thought you were the Dean.",
    "Do you sing at all? We're short of a tenor. Well, we're short of a lot of things, the tenor just gets noticed.",
    "If you ever get bored in evensong, hold the hymn sheet up to a candle. Not near one of the Censors, obviously. Just, generally."] },
  /* Aurelmark */
  { id: 'ansel', name: 'Ansel Crewe', role: 'keeper', town: 'aurelmark', dx: -4.6, dy: -0.8, look: L(5, 0, 4), faction: 'redseal', job: 'Keeps the Gilt Ewer', lines: [
    "Good evening. There is a mat. I had it put there for a reason.",
    "The Marlstone red is very good this year. I'm told it's the ash in the soil, so there you are, every cloud.",
    "The parishes? I had an aunt out there. She writes. I don't always open them."] },
  { id: 'corvane', name: 'Captain Isolde Corvane', role: 'officer', town: 'aurelmark', dx: 8.6, dy: 2, look: L(4, 3, 1, 2), faction: 'iron', job: 'Iron Order, city garrison', lines: [
    "State your business. Quickly, I've a parade at noon and half of them can't march.",
    "Nothing is under the citadel. I don't know who keeps telling people to ask me that."] },
  { id: 'harrow', name: 'Harrow', role: 'contact', town: 'aurelmark', dx: 12.6, dy: 4.2, look: L(0, 1, 0, 2), faction: 'iron', sub: 'ironFist', job: "Won't say what they do", lines: [
    "I like you. You look like someone who can carry something heavy and forget about it.",
    "Everyone wants the truth until the bread stops. Then they want me.",
    "You've been talking to Hale. It's all right. I talk to him too, he just doesn't know it's me."] },
  /* Brinehollow */
  { id: 'bette', name: 'Bette Sorrel', role: 'keeper', town: 'brinehollow', dx: -4.6, dy: -0.8, look: L(1, 2, 2), faction: 'lantern', job: 'Keeps the Salted Tongue', lines: [
    "What do you want? There's pie or there's no pie.",
    "Don't drink out of the black pools. The carp drink out of them, and have you ever had a proper look at one of those carp?",
    "Guild's paying double for night work at the pit. Double! For salt! Do I look like I was born on a Wednesday?",
    "If my cousin Maud sent you, tell her she still owes me a goose."] },
  { id: 'tolliver', name: 'Factor Tolliver', role: 'officer', town: 'brinehollow', dx: 8.6, dy: 2, look: L(5, 2, 0), faction: 'redseal', job: 'Red Seal Guild, prices', lines: [
    "Now, I don't set the prices. I write the prices down. People do shout at me as if I set them.",
    "Is it dear? It's very dear. Next week it'll be dearer, so really I'm saving you money.",
    "Chalk? In our salt? You'd be amazed what a cart picks up off the road."] },
  /* Thornwake */
  { id: 'wenna', name: 'Wenna Thrice-Born', role: 'keeper', town: 'thornwake', dx: -4.6, dy: -0.8, look: L(2, 1, 2), faction: 'briar', job: 'Keeps the Bruised Bough', lines: [
    "Drowned once, hanged once. Third time I was only asleep, but the name had stuck.",
    "Lost in the woods? Find a stag and go where it goes. They can smell bad ground, clever things. Don't try it with a boar, a boar will eat you.",
    "They hanged my aunt over the first fissure. Then the second one opened, and you'd think they'd have said sorry."] },
  { id: 'isaura', name: 'Isaura of the Hollow', role: 'contact', town: 'thornwake', dx: -12.4, dy: 4.4, look: L(2, 1, 3), faction: 'briar', sub: 'wyrmTenders', job: 'Herbalist, of a sort', lines: [
    "Mind the basket, there's a hatch... there's eggs in it. Hens' eggs.",
    "Willow sap, if you find any. Clover's better, but nobody gives up clover. How are your hands? Let me see your hands.",
    "I've a patient up near Slagwatch who's been poorly for thirty years. She never complains, that's what worries me."] },
  { id: 'gorse', name: 'Gorse', role: 'contact', town: 'thornwake', dx: 12.4, dy: 5, look: L(0, 1, 2), faction: 'briar', sub: 'bitterRoot', job: 'Busy', lines: [
    "What are you looking at?",
    "Isaura thinks you can fix this with soup. I'm twenty-three and I've been to nineteen funerals.",
    "Got any Rot-Bloom? I'll take all of it. Stand over there while you count it out, I'm covered in the stuff."] },
  { id: 'rook', name: 'Rook', role: 'officer', town: 'thornwake', dx: 8.6, dy: 2, look: L(2, 2, 0), faction: 'briar', job: 'Watches the path', lines: [
    "Heard you coming since the stream.", "Boars are bad this year. Go round.", "Mm."] },
  /* Slagwatch */
  { id: 'dunstan', name: 'Dunstan Pike', role: 'keeper', town: 'slagwatch', dx: -4.6, dy: -0.8, look: L(1, 2, 4, 2), faction: 'lantern', job: 'Keeps the Last Ember', lines: [
    "Ember-Cap stew, love? It's Monday's, but it gets better. By Thursday you can feel it in your knees.",
    "See the lights go up on the observatory last night? Every time they do that, we lose a shaft. Every time! I've started a list.",
    "I did thirty years underground and the thing that got me was the cooking. Look at that. That's a ladle burn."] },
  { id: 'brannoc', name: 'Brannoc Hale', role: 'contact', town: 'slagwatch', dx: -12.4, dy: 4.4, look: L(4, 0, 4, 2), faction: 'iron', sub: 'ashVow', job: 'Cooper, used to be a soldier', lines: [
    "Barrels. That's all I do now. Do you need a barrel?",
    "I marched in the Wyrm-Hunt parade nine years running. They'd give you a ribbon. I've still got them, I don't know why.",
    "There's a few of us who don't sleep. We've got houses in most towns, if you ever need somewhere to put your head down and not answer questions."] },
  { id: 'lisbet', name: 'Lisbet Arn', role: 'contact', town: 'slagwatch', dx: 12.4, dy: 5, look: L(3, 1, 1), faction: 'conclave', sub: 'paleLanterns', job: 'Conclave, instruments', lines: [
    "I'm on my break. If anyone asks, I'm on my break.",
    "When I started here the rift was four inches across. I measured it. I measure it every day, that's my whole job, and nobody has ever once asked me what it says.",
    "Glass-Beetles get in the lenses. It's a known problem. I've written three reports about how it's a known problem."] },
  { id: 'provost', name: 'Provost Ilmarin', role: 'officer', town: 'slagwatch', dx: 8.6, dy: 2, look: L(3, 0, 1), faction: 'conclave', job: 'Conclave, head of the works', lines: [
    "We don't say 'flood'. We say 'unplanned ingress'.",
    "Shaft nine is a success if you look at the numbers from before it filled up.",
    "Are you the new inspector? No? Then please don't lean on that."] },
];
