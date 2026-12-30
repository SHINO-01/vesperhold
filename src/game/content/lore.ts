import type { OriginId } from '../character.ts';
import type { RegionId } from '../../net/WorldStateSnapshot.ts';

/** The torn page each origin starts with. █ marks what the Censors blacked out. */
export const FRAGMENTS: Record<OriginId, { title: string; text: string }> = {
  scribe: { title: 'A page in your own handwriting', text: 'Copied for the archive, second hour of the night, candle nearly out: "...on the last night the ████ were singing and you could feel it through the floor. His Majesty ordered the ████ anyway." I have no memory of writing this. I do remember being sacked for it.' },
  dredger: { title: 'A dike crew tally', text: 'Silt 40 baskets. Stone 6. ████ 9 baskets. Foreman says write stone. I said stone is not warm. He said write stone. One of the ████ was longer than my arm. We put them all back and I have been sick since Tuesday.' },
  runner: { title: 'A customs receipt', text: 'One cart SALT, paid. Weight wrong by half. Origin crossed out: ████ PIT. On the back, in pencil, not my writing: "its not salt its ground up ████ dont let the kids have any".' },
};

/** Echo confessions. Each one, once heard, is a truth in the journal. */
export const ECHOES: Record<string, { name: string; text: string; truth: string }> = {
  'echo:spawn': {
    name: 'Echo of a bell-ringer',
    text: "Is that you, Aldous? Hold the ladder. I only rang it because nobody else was going to. The last of them came down in Potter's field, and there was this noise, and then there wasn't any noise at all, no birds or anything, and the ground just opened along the hedge. So I rang it. They said I'd caused a panic. Hold the ladder, would you? It's slippery.",
    truth: "The parish bell-ringer rang the night the last dragon was killed. The first rift opened the same night. They hanged him for the ringing.",
  },
  'echo:graves': {
    name: 'Echo of a pikeman',
    text: "They told us heretics. Four hundred of us went in. It was just her, on her eggs, and she never got up. She could've got up. After, the captain had us dig, and we thought it was for her, and it was too small for her. Jory said that, he said, that's never big enough. And then they told us to get in.",
    truth: 'The soldiers buried in Blackbough went in to kill a nesting dragon. Their own officers shot them afterwards so they could not talk.',
  },
};
/** Said when an Echo is asked with True-Tongue on the listener's lips. */
export const ECHO_TRUTH = "It's all written down. Slagwatch, the cooper's, under the floor. Ask Hale. He was next to me and he ran, and I'm glad he ran, you can tell him that.";

export const TESTIMONY: Record<string, { place: string; text: string }> = {
  'timebleed:gilded': { place: 'Aurel Rise', text: "I stood in the shrine on Aurel Rise the day they emptied it. There was a stone dragon over the altar, freshly painted. Two masons were cutting it off at the feet and arguing about whose turn it was to hold the ladder. I read the order over one man's shoulder. It had the royal seal on it and the date was eight days before the first rift." },
  'timebleed:salt': { place: "Hessam's Orchard", text: "Hessam's Orchard was in fruit. A dragon was asleep along the ridge and there were children sliding down her tail, and somebody's grandmother telling them to mind the apples. Then the knights came over the hill. I'm not going to write down the next part. By the time the sun set there was salt on everything." },
  'timebleed:blackbough': { place: 'The Hollow of Eggs', text: "I saw the nest. Eleven Coven women were standing in front of it holding hands, and one of them was about sixty and still had her apron on. The Order's report calls this an ambush." },
  'timebleed:sunken': { place: "Saint Orrin's Parish", text: "There was a dragon in the river at Saint Orrin's, singing, and while she sang the flood went down. I watched it go down a clear yard against the church door. The knights waited until she stopped for breath. The water came back up that night and it's still there." },
};

export const GRAFT_CALLS = ['Help! Over here!', "I've done my leg. Can you give me a hand up?", 'Traveller? Traveller? Traveller?', "It's cold in here, Mum."] as const;
export const HOLLOW_MURMURS = ['...left the lantern on...', '...is it my shift...', '...who had the key...'] as const;

export const SEED_CHRONICLE: readonly { region: RegionId; author: string; kind: 'decree' | 'record' | 'rumor'; body: string; credibility: number; daysAgo: number }[] = [
  { region: 'sunken', author: 'Office of the Edict', kind: 'decree', credibility: 60, daysAgo: 40, body: 'The Salt and Iron Edict is extended for one further season. This is the fourteenth extension and remains a temporary measure. Dike levies rise by a fifth from the first of the month.' },
  { region: 'sunken', author: 'Maud Fennick', kind: 'record', credibility: 55, daysAgo: 21, body: "Salt came eleven days late. I weighed it and it was light, so I tasted it and it was half chalk. Shared it out by the head. If anybody from the Guild is reading this I'd like a word, I'm in most evenings." },
  { region: 'sunken', author: 'a dike hand', kind: 'rumor', credibility: 22, daysAgo: 9, body: "three of the west dike lads gone since monday. tam orrell said he could hear the chapel bell. we havent got a chapel its been under water since before i was born" },
  { region: 'gilded', author: 'The Choir of Censors', kind: 'decree', credibility: 70, daysAgo: 33, body: 'The faithful are reminded that the fissures were caused by witches, and that there were never dragons on the shrines. Any person who remembers dragons on the shrines should call at the Dean\'s office, weekdays, before noon.' },
  { region: 'gilded', author: 'Ansel Crewe', kind: 'record', credibility: 40, daysAgo: 12, body: 'There is a grey scum on the river below the sluice, downstream side only. I mention it because two guests asked. The terrace remains open.' },
  { region: 'salt', author: 'Red Seal Guild', kind: 'decree', credibility: 50, daysAgo: 28, body: 'All Salt-Fern picked on the Flats must be declared at the counter. This includes children. Prices are under review and will be going up.' },
  { region: 'salt', author: 'Bette Sorrel', kind: 'rumor', credibility: 35, daysAgo: 6, body: "Someone's digging at the East Pit at night. I saw what was in the baskets and it was long and curved and it wasn't bloody salt. The sacks that come out say SALT on them. I can read, you know." },
  { region: 'blackbough', author: 'Wenna Thrice-Born', kind: 'record', credibility: 44, daysAgo: 17, body: "Stags have moved their trail a mile east. I went and stood on the old one to see why. It's warm, and it goes up and down a bit. Use the new one." },
  { region: 'cinder', author: 'Provost Ilmarin', kind: 'decree', credibility: 58, daysAgo: 25, body: 'The lights over the observatories are routine and miners should stop asking about them. A shift was lost on Thursday because everybody was looking up.' },
  { region: 'cinder', author: 'Dunstan Pike', kind: 'record', credibility: 48, daysAgo: 4, body: "Lost shaft nine. It didn't fall in, it filled up, from the bottom, with something purple. Everyone got out except Merrick's lunch. Relays were on all night, same as when we lost seven and same as when we lost four." },
];

export const ERAS = {
  reforge: { name: 'The Quiet Reforge', text: "The dragons were nursed back to health and the seal was mended. The Edict got read out in court, all fourteen extensions of it, and it took two days. There's a council now, Lantern-Keepers and Wardens. They argue about roads." },
  eclipse: { name: 'The Pale Eclipse', text: "The rifts are wedged half open and that's how they'll stay. The Marches run on the light from them and it's very beautiful there. Everywhere else, it doesn't really get to be morning any more." },
  reclamation: { name: 'The Wild Reclamation', text: "The ward-towers came down and the aqueducts filled with ash. Nobody's in charge. You see small fires in the ruins at night, and people will generally let you sit by one if you've brought something for the pot." },
} as const;

export const LETTERS = ["It's worse at the pumps than they're saying. Burn this.", 'Mule leaves at second bell. Bring your own rope this time.', "Tell Hale I've copied it out twice.", 'She opened one eye today!! Come and see.'] as const;
