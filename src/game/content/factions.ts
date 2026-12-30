export const FACTION_IDS = ['iron', 'conclave', 'briar', 'wardens', 'redseal', 'censors', 'lantern'] as const;
export type FactionId = (typeof FACTION_IDS)[number];
export const ALLEGIANCES = ['iron', 'conclave', 'briar', 'lantern'] as const;
export type Allegiance = (typeof ALLEGIANCES)[number];

export interface FactionDef { id: FactionId; name: string; face: string; truth: string; ink: string; sigil: string }

export const FACTIONS: Record<FactionId, FactionDef> = {
  iron: { id: 'iron', name: 'The Iron Order', face: "Soldiers. They run the checkpoints and enforce the Edict.", truth: "There are dragon graves under half their forts, and they know it.", ink: '#5d666d', sigil: 'tower' },
  conclave: { id: 'conclave', name: 'The Pale Conclave', face: "Scholars. They study the rifts and say they're keeping them shut.", truth: "They run the city's lamps off the rifts, and the rifts get wider every time.", ink: '#63688a', sigil: 'eye' },
  briar: { id: 'briar', name: 'The Briar Coven', face: "Witches, herbalists, and anyone who's been thrown out of a town. They get blamed for the ash.", truth: "They hid the last three dragon eggs.", ink: '#5b6b43', sigil: 'thorn' },
  wardens: { id: 'wardens', name: 'The Last Wardens', face: "The dragons. Extinct, officially.", truth: "A few are left. They're hurt, and they're what's holding the seal shut.", ink: '#7a4a3a', sigil: 'wyrm' },
  redseal: { id: 'redseal', name: 'The Red Seal Guild', face: "Merchants. If you've bought salt, you bought it from them.", truth: "Every time a town gets fogged in, they end up owning more of it.", ink: '#8a2f2a', sigil: 'coin' },
  censors: { id: 'censors', name: 'The Censors of the Choir', face: "The state church. They decide what goes on the boards and what gets blacked out.", truth: "They burned the archive themselves.", ink: '#3f3a4e', sigil: 'quill' },
  lantern: { id: 'lantern', name: 'The Lantern-Keepers', face: "Miners, carters and dike crews. The people who keep the water out.", truth: "They've been quietly writing down who goes missing.", ink: '#a2742f', sigil: 'lantern' },
};

export const SUBFACTION_IDS = ['ashVow', 'ironFist', 'paleLanterns', 'wyrmTenders', 'bitterRoot', 'unblotted'] as const;
export type SubfactionId = (typeof SUBFACTION_IDS)[number];

export interface SubfactionDef {
  id: SubfactionId;
  name: string;
  within: FactionId;
  rival: SubfactionId | null;
  creed: string;
  /** Meter nudges applied each time a member completes a deed for the cell. */
  pull: { leakedTruth: number; wardIntegrity: number; dragonAlignment: number; riftSeverity: number };
}

export const SUBFACTIONS: Record<SubfactionId, SubfactionDef> = {
  ashVow: { id: 'ashVow', name: 'The Ash-Vow', within: 'iron', rival: 'ironFist', creed: "We were there, or our fathers were. We've read the transcripts and we're not marching for it again.", pull: { leakedTruth: 2, wardIntegrity: 1, dragonAlignment: 1, riftSeverity: 0 } },
  ironFist: { id: 'ironFist', name: 'The Iron Fist', within: 'iron', rival: 'ashVow', creed: "If people find out what's under the citadel, there'll be riots by Friday. We make sure they don't find out.", pull: { leakedTruth: -2, wardIntegrity: 2, dragonAlignment: -1, riftSeverity: 0 } },
  paleLanterns: { id: 'paleLanterns', name: 'The Pale Lanterns', within: 'conclave', rival: null, creed: "The rifts are getting bigger because our own side is opening them. We copy the measurements and pass them on.", pull: { leakedTruth: 1, wardIntegrity: 1, dragonAlignment: 0, riftSeverity: -2 } },
  wyrmTenders: { id: 'wyrmTenders', name: 'The Wyrm-Tenders', within: 'briar', rival: 'bitterRoot', creed: "There are a few dragons left and they're in a bad way. We look after them, and that's really all we do.", pull: { leakedTruth: 0, wardIntegrity: 1, dragonAlignment: 2, riftSeverity: -1 } },
  bitterRoot: { id: 'bitterRoot', name: 'The Bitter Root', within: 'briar', rival: 'wyrmTenders', creed: "There's an old one under the hills that hates everybody. We want to wake it up and point it at the capital.", pull: { leakedTruth: 0, wardIntegrity: -2, dragonAlignment: -2, riftSeverity: 2 } },
  unblotted: { id: 'unblotted', name: 'The Unblotted', within: 'censors', rival: null, creed: "Whatever the Censors black out, we've already hidden a copy in the hymn book.", pull: { leakedTruth: 3, wardIntegrity: 0, dragonAlignment: 0, riftSeverity: 0 } },
};
