/* Pure emoji catalog, shortcode map, search, and skin-tone helpers. */
import type { CustomEmojiDef } from "./types";

export type EmojiCategoryId =
  | "smileys"
  | "people"
  | "nature"
  | "food"
  | "activity"
  | "travel"
  | "objects"
  | "symbols"
  | "flags";

export interface EmojiEntry {
  char: string;
  name: string;
  shortcodes: string[];
  keywords: string[];
  category: EmojiCategoryId;
  /** Supports Fitzpatrick skin-tone modifiers. */
  tone?: boolean;
}

export const EMOJI_CATEGORIES: ReadonlyArray<{ id: EmojiCategoryId; label: string }> = [
  { id: "smileys", label: "Smileys" },
  { id: "people", label: "People" },
  { id: "nature", label: "Nature" },
  { id: "food", label: "Food" },
  { id: "activity", label: "Activity" },
  { id: "travel", label: "Travel" },
  { id: "objects", label: "Objects" },
  { id: "symbols", label: "Symbols" },
  { id: "flags", label: "Flags" },
];

const e = (
  char: string,
  name: string,
  shortcodes: string[],
  keywords: string[] = [],
  tone = false,
): EmojiEntry => ({
  char,
  name,
  shortcodes,
  keywords,
  category: "smileys",
  ...(tone ? { tone: true } : {}),
});

/** Curated Unicode catalog. First shortcode is canonical for autocomplete. */
export const EMOJI_CATALOG: readonly EmojiEntry[] = [
  // smileys
  { ...e("😀", "grinning face", ["grinning", "grin"], ["smile", "happy"]), category: "smileys" as const },
  { ...e("😄", "grinning face with smiling eyes", ["smile"], ["happy", "joy"]), category: "smileys" as const },
  { ...e("😂", "face with tears of joy", ["joy", "laughing"], ["lol", "laugh", "cry"]), category: "smileys" as const },
  { ...e("🤣", "rolling on the floor laughing", ["rofl"], ["lol", "laugh"]), category: "smileys" as const },
  { ...e("😅", "grinning face with sweat", ["sweat_smile"], ["nervous", "laugh"]), category: "smileys" as const },
  { ...e("🙂", "slightly smiling face", ["slight_smile", "slightly_smiling_face"], ["smile"]), category: "smileys" as const },
  { ...e("🙃", "upside-down face", ["upside_down_face"], ["sarcasm", "silly"]), category: "smileys" as const },
  { ...e("😉", "winking face", ["wink"], ["flirt"]), category: "smileys" as const },
  { ...e("😊", "smiling face with smiling eyes", ["blush", "relaxed"], ["happy", "warm"]), category: "smileys" as const },
  { ...e("😇", "smiling face with halo", ["innocent"], ["angel"]), category: "smileys" as const },
  { ...e("🥰", "smiling face with hearts", ["smiling_face_with_hearts"], ["love"]), category: "smileys" as const },
  { ...e("😍", "smiling face with heart-eyes", ["heart_eyes"], ["love"]), category: "smileys" as const },
  { ...e("🤩", "star-struck", ["star_struck"], ["excited", "wow"]), category: "smileys" as const },
  { ...e("😘", "face blowing a kiss", ["kissing_heart"], ["love", "kiss"]), category: "smileys" as const },
  { ...e("😎", "smiling face with sunglasses", ["sunglasses"], ["cool"]), category: "smileys" as const },
  { ...e("🤔", "thinking face", ["thinking"], ["hmm", "ponder"]), category: "smileys" as const },
  { ...e("🤨", "face with raised eyebrow", ["raised_eyebrow"], ["skeptical"]), category: "smileys" as const },
  { ...e("😐", "neutral face", ["neutral_face"], ["meh"]), category: "smileys" as const },
  { ...e("😑", "expressionless face", ["expressionless"], ["meh"]), category: "smileys" as const },
  { ...e("🙄", "face with rolling eyes", ["roll_eyes"], ["eye roll"]), category: "smileys" as const },
  { ...e("😏", "smirking face", ["smirk"], ["smug"]), category: "smileys" as const },
  { ...e("😬", "grimacing face", ["grimacing"], ["awkward"]), category: "smileys" as const },
  { ...e("😴", "sleeping face", ["sleeping"], ["tired", "sleep"]), category: "smileys" as const },
  { ...e("🥳", "partying face", ["partying_face"], ["party", "celebrate"]), category: "smileys" as const },
  { ...e("🥲", "smiling face with tear", ["smiling_face_with_tear"], ["touched"]), category: "smileys" as const },
  { ...e("🥹", "face holding back tears", ["holding_back_tears"], ["touched"]), category: "smileys" as const },
  { ...e("🫠", "melting face", ["melting_face"], ["hot", "embarrassed"]), category: "smileys" as const },
  { ...e("😭", "loudly crying face", ["sob"], ["cry", "sad"]), category: "smileys" as const },
  { ...e("😢", "crying face", ["cry"], ["sad"]), category: "smileys" as const },
  { ...e("😤", "face with steam from nose", ["triumph"], ["huff"]), category: "smileys" as const },
  { ...e("😡", "enraged face", ["rage"], ["angry"]), category: "smileys" as const },
  { ...e("🤯", "exploding head", ["exploding_head"], ["mind blown"]), category: "smileys" as const },
  { ...e("😱", "face screaming in fear", ["scream"], ["shock"]), category: "smileys" as const },
  { ...e("😳", "flushed face", ["flushed"], ["embarrassed"]), category: "smileys" as const },
  { ...e("😈", "smiling face with horns", ["smiling_imp"], ["devil"]), category: "smileys" as const },
  { ...e("👻", "ghost", ["ghost"], ["spooky"]), category: "smileys" as const },
  { ...e("💀", "skull", ["skull"], ["dead", "rip"]), category: "smileys" as const },
  // people
  { ...e("👋", "waving hand", ["wave"], ["hello", "hi", "bye"], true), category: "people" as const },
  { ...e("🤚", "raised back of hand", ["raised_back_of_hand"], ["stop"], true), category: "people" as const },
  { ...e("👌", "OK hand", ["ok_hand"], ["ok", "perfect"], true), category: "people" as const },
  { ...e("✌", "victory hand", ["v"], ["peace", "victory"], true), category: "people" as const },
  { ...e("🤞", "crossed fingers", ["crossed_fingers"], ["luck"], true), category: "people" as const },
  { ...e("🫰", "hand with index finger and thumb crossed", ["finger_heart"], ["love"], true), category: "people" as const },
  { ...e("🤟", "love-you gesture", ["love_you_gesture"], ["love"], true), category: "people" as const },
  { ...e("🤘", "sign of the horns", ["metal"], ["rock"], true), category: "people" as const },
  { ...e("🤙", "call me hand", ["call_me_hand"], ["shaka"], true), category: "people" as const },
  { ...e("👈", "backhand index pointing left", ["point_left"], ["left"], true), category: "people" as const },
  { ...e("👉", "backhand index pointing right", ["point_right"], ["right"], true), category: "people" as const },
  { ...e("👆", "backhand index pointing up", ["point_up"], ["up"], true), category: "people" as const },
  { ...e("👇", "backhand index pointing down", ["point_down"], ["down"], true), category: "people" as const },
  { ...e("👍", "thumbs up", ["thumbsup", "+1"], ["approve", "yes", "like"], true), category: "people" as const },
  { ...e("👎", "thumbs down", ["thumbsdown", "-1"], ["disapprove", "no"], true), category: "people" as const },
  { ...e("✊", "raised fist", ["fist"], ["power"], true), category: "people" as const },
  { ...e("👏", "clapping hands", ["clap"], ["applause", "bravo"], true), category: "people" as const },
  { ...e("🙌", "raising hands", ["raised_hands"], ["celebrate", "hooray"], true), category: "people" as const },
  { ...e("🫶", "heart hands", ["heart_hands"], ["love"], true), category: "people" as const },
  { ...e("🤝", "handshake", ["handshake"], ["deal", "agree"]), category: "people" as const },
  { ...e("🙏", "folded hands", ["pray"], ["thanks", "please"], true), category: "people" as const },
  { ...e("💪", "flexed biceps", ["muscle"], ["strong"], true), category: "people" as const },
  { ...e("🫂", "people hugging", ["hugging"], ["hug"]), category: "people" as const },
  { ...e("👀", "eyes", ["eyes"], ["look", "watching"]), category: "people" as const },
  { ...e("🧠", "brain", ["brain"], ["smart", "think"]), category: "people" as const },
  { ...e("🫡", "saluting face", ["salute", "saluting_face"], ["respect", "yes"]), category: "people" as const },
  { ...e("🧑‍💻", "technologist", ["technologist", "developer"], ["coder", "programmer"]), category: "people" as const },
  { ...e("🧑‍🎨", "artist", ["artist"], ["designer", "paint"]), category: "people" as const },
  { ...e("🕵️", "detective", ["detective"], ["investigate"]), category: "people" as const },
  { ...e("🦸", "superhero", ["superhero"], ["hero"]), category: "people" as const },
  // nature
  { ...e("🐶", "dog face", ["dog"], ["puppy", "pet"]), category: "nature" as const },
  { ...e("🐱", "cat face", ["cat"], ["kitten", "pet"]), category: "nature" as const },
  { ...e("🦊", "fox", ["fox_face", "fox"], ["clever"]), category: "nature" as const },
  { ...e("🐻", "bear", ["bear"], ["animal"]), category: "nature" as const },
  { ...e("🐼", "panda", ["panda_face", "panda"], ["animal"]), category: "nature" as const },
  { ...e("🦄", "unicorn", ["unicorn"], ["magic"]), category: "nature" as const },
  { ...e("🐝", "honeybee", ["bee"], ["bug"]), category: "nature" as const },
  { ...e("🦋", "butterfly", ["butterfly"], ["nature"]), category: "nature" as const },
  { ...e("🐢", "turtle", ["turtle"], ["slow"]), category: "nature" as const },
  { ...e("🐙", "octopus", ["octopus"], ["sea"]), category: "nature" as const },
  { ...e("🌱", "seedling", ["seedling"], ["plant", "grow"]), category: "nature" as const },
  { ...e("🌲", "evergreen tree", ["evergreen_tree"], ["tree", "forest"]), category: "nature" as const },
  { ...e("🌵", "cactus", ["cactus"], ["desert"]), category: "nature" as const },
  { ...e("🌸", "cherry blossom", ["cherry_blossom"], ["flower", "spring"]), category: "nature" as const },
  { ...e("🌻", "sunflower", ["sunflower"], ["flower"]), category: "nature" as const },
  { ...e("🌈", "rainbow", ["rainbow"], ["pride"]), category: "nature" as const },
  { ...e("🔥", "fire", ["fire"], ["hot", "lit", "flame"]), category: "nature" as const },
  { ...e("✨", "sparkles", ["sparkles"], ["shine", "new", "magic"]), category: "nature" as const },
  { ...e("⚡", "high voltage", ["zap", "high_voltage"], ["fast", "bolt", "lightning"]), category: "nature" as const },
  { ...e("🌊", "water wave", ["ocean", "wave"], ["sea"]), category: "nature" as const },
  { ...e("🌙", "crescent moon", ["crescent_moon"], ["night", "lunar"]), category: "nature" as const },
  { ...e("⭐", "star", ["star"], ["favorite"]), category: "nature" as const },
  { ...e("☀️", "sun", ["sunny"], ["sun", "day"]), category: "nature" as const },
  // food
  { ...e("☕", "hot beverage", ["coffee"], ["cafe", "espresso"]), category: "food" as const },
  { ...e("🍵", "teacup without handle", ["tea"], ["green tea"]), category: "food" as const },
  { ...e("🧋", "bubble tea", ["bubble_tea"], ["boba"]), category: "food" as const },
  { ...e("🍕", "pizza", ["pizza"], ["food"]), category: "food" as const },
  { ...e("🍔", "hamburger", ["hamburger"], ["burger"]), category: "food" as const },
  { ...e("🌮", "taco", ["taco"], ["mexican"]), category: "food" as const },
  { ...e("🍣", "sushi", ["sushi"], ["japanese"]), category: "food" as const },
  { ...e("🍜", "steaming bowl", ["ramen"], ["noodles"]), category: "food" as const },
  { ...e("🥗", "green salad", ["salad"], ["healthy"]), category: "food" as const },
  { ...e("🍩", "doughnut", ["doughnut", "donut"], ["sweet"]), category: "food" as const },
  { ...e("🍪", "cookie", ["cookie"], ["biscuit"]), category: "food" as const },
  { ...e("🍰", "shortcake", ["cake"], ["dessert"]), category: "food" as const },
  { ...e("🍫", "chocolate bar", ["chocolate_bar"], ["sweet"]), category: "food" as const },
  { ...e("🍎", "red apple", ["apple"], ["fruit"]), category: "food" as const },
  { ...e("🍋", "lemon", ["lemon"], ["citrus"]), category: "food" as const },
  { ...e("🍓", "strawberry", ["strawberry"], ["fruit"]), category: "food" as const },
  { ...e("🥑", "avocado", ["avocado"], ["fruit"]), category: "food" as const },
  { ...e("🍺", "beer mug", ["beer"], ["drink"]), category: "food" as const },
  { ...e("🥂", "clinking glasses", ["clinking_glasses"], ["cheers", "toast"]), category: "food" as const },
  { ...e("🎂", "birthday cake", ["birthday"], ["cake", "party"]), category: "food" as const },
  // activity
  { ...e("🎉", "party popper", ["tada", "party_popper"], ["celebrate", "hooray"]), category: "activity" as const },
  { ...e("🎊", "confetti ball", ["confetti_ball"], ["celebrate"]), category: "activity" as const },
  { ...e("🎯", "bullseye", ["dart", "bullseye"], ["target", "goal"]), category: "activity" as const },
  { ...e("🎨", "artist palette", ["art"], ["design", "paint", "palette"]), category: "activity" as const },
  { ...e("🎮", "video game", ["video_game"], ["gaming"]), category: "activity" as const },
  { ...e("🏆", "trophy", ["trophy"], ["win", "award"]), category: "activity" as const },
  { ...e("🏀", "basketball", ["basketball"], ["sport"]), category: "activity" as const },
  { ...e("⚽", "soccer ball", ["soccer"], ["football", "sport"]), category: "activity" as const },
  { ...e("🎸", "guitar", ["guitar"], ["music"]), category: "activity" as const },
  { ...e("🎧", "headphone", ["headphones"], ["music", "audio"]), category: "activity" as const },
  { ...e("🎬", "clapper board", ["clapper"], ["film", "action"]), category: "activity" as const },
  { ...e("🎲", "game die", ["game_die"], ["dice", "random"]), category: "activity" as const },
  { ...e("🧩", "puzzle piece", ["puzzle"], ["piece", "solve"]), category: "activity" as const },
  { ...e("🏓", "ping pong", ["ping_pong"], ["table tennis"]), category: "activity" as const },
  // travel
  { ...e("🚀", "rocket", ["rocket"], ["launch", "ship", "fast"]), category: "travel" as const },
  { ...e("✈️", "airplane", ["airplane"], ["flight", "travel"]), category: "travel" as const },
  { ...e("🚗", "automobile", ["car"], ["drive"]), category: "travel" as const },
  { ...e("🚲", "bicycle", ["bike"], ["cycle"]), category: "travel" as const },
  { ...e("🚂", "locomotive", ["steam_locomotive", "train"], ["railway"]), category: "travel" as const },
  { ...e("🚢", "ship", ["ship"], ["boat", "cruise"]), category: "travel" as const },
  { ...e("🗺️", "world map", ["world_map", "map"], ["travel"]), category: "travel" as const },
  { ...e("🧭", "compass", ["compass"], ["navigate"]), category: "travel" as const },
  { ...e("🏔️", "snow-capped mountain", ["mountain_snow"], ["peak"]), category: "travel" as const },
  { ...e("🏝️", "desert island", ["desert_island"], ["beach"]), category: "travel" as const },
  { ...e("🏠", "house", ["house", "home"], ["building"]), category: "travel" as const },
  { ...e("🏢", "office building", ["office"], ["work", "building"]), category: "travel" as const },
  { ...e("🌍", "globe showing Europe-Africa", ["earth_africa", "globe"], ["world"]), category: "travel" as const },
  // objects
  { ...e("💡", "light bulb", ["bulb", "light_bulb"], ["idea", "tip"]), category: "objects" as const },
  { ...e("📌", "pushpin", ["pushpin", "pin"], ["pinned"]), category: "objects" as const },
  { ...e("📎", "paperclip", ["paperclip"], ["attach", "attachment"]), category: "objects" as const },
  { ...e("📁", "file folder", ["file_folder", "folder"], ["files"]), category: "objects" as const },
  { ...e("📄", "page facing up", ["page_facing_up", "document"], ["doc", "file"]), category: "objects" as const },
  { ...e("📝", "memo", ["memo"], ["note", "write", "edit"]), category: "objects" as const },
  { ...e("📚", "books", ["books"], ["library", "docs"]), category: "objects" as const },
  { ...e("🔗", "link", ["link"], ["url", "chain"]), category: "objects" as const },
  { ...e("🔒", "locked", ["lock", "locked"], ["secure", "private"]), category: "objects" as const },
  { ...e("🔑", "key", ["key"], ["access"]), category: "objects" as const },
  { ...e("🛠️", "hammer and wrench", ["hammer_and_wrench", "tools"], ["build", "fix"]), category: "objects" as const },
  { ...e("💻", "laptop", ["laptop", "computer"], ["code", "work"]), category: "objects" as const },
  { ...e("📱", "mobile phone", ["iphone", "mobile_phone"], ["phone"]), category: "objects" as const },
  { ...e("⌨️", "keyboard", ["keyboard"], ["type"]), category: "objects" as const },
  { ...e("🖥️", "desktop computer", ["desktop_computer"], ["monitor"]), category: "objects" as const },
  { ...e("📷", "camera", ["camera"], ["photo"]), category: "objects" as const },
  { ...e("🎁", "wrapped gift", ["gift"], ["present"]), category: "objects" as const },
  { ...e("📦", "package", ["package"], ["box", "ship"]), category: "objects" as const },
  { ...e("🪄", "magic wand", ["magic_wand"], ["magic"]), category: "objects" as const },
  { ...e("🧪", "test tube", ["test_tube"], ["experiment", "lab"]), category: "objects" as const },
  // symbols
  { ...e("❤️", "red heart", ["heart"], ["love", "like"]), category: "symbols" as const },
  { ...e("🧡", "orange heart", ["orange_heart"], ["love"]), category: "symbols" as const },
  { ...e("💛", "yellow heart", ["yellow_heart"], ["love"]), category: "symbols" as const },
  { ...e("💚", "green heart", ["green_heart"], ["love"]), category: "symbols" as const },
  { ...e("💙", "blue heart", ["blue_heart"], ["love"]), category: "symbols" as const },
  { ...e("💜", "purple heart", ["purple_heart"], ["love"]), category: "symbols" as const },
  { ...e("🖤", "black heart", ["black_heart"], ["love"]), category: "symbols" as const },
  { ...e("💔", "broken heart", ["broken_heart"], ["sad"]), category: "symbols" as const },
  { ...e("💯", "hundred points", ["100", "hundred"], ["perfect", "score"]), category: "symbols" as const },
  { ...e("✅", "check mark button", ["white_check_mark", "check"], ["done", "yes"]), category: "symbols" as const },
  { ...e("☑️", "check box with check", ["ballot_box_with_check"], ["done"]), category: "symbols" as const },
  { ...e("❌", "cross mark", ["x", "cross"], ["no", "wrong"]), category: "symbols" as const },
  { ...e("⚠️", "warning", ["warning"], ["alert", "caution"]), category: "symbols" as const },
  { ...e("❓", "red question mark", ["question"], ["help"]), category: "symbols" as const },
  { ...e("❗", "red exclamation mark", ["exclamation"], ["important"]), category: "symbols" as const },
  { ...e("💬", "speech balloon", ["speech_balloon", "comment"], ["chat", "message"]), category: "symbols" as const },
  { ...e("💭", "thought balloon", ["thought_balloon"], ["thinking"]), category: "symbols" as const },
  { ...e("♻️", "recycling symbol", ["recycle"], ["reuse"]), category: "symbols" as const },
  { ...e("➕", "plus", ["heavy_plus_sign"], ["add"]), category: "symbols" as const },
  { ...e("➖", "minus", ["heavy_minus_sign"], ["remove"]), category: "symbols" as const },
  { ...e("✔️", "heavy check mark", ["heavy_check_mark"], ["done"]), category: "symbols" as const },
  { ...e("🔔", "bell", ["bell"], ["notification"]), category: "symbols" as const },
  { ...e("🔕", "bell with slash", ["no_bell", "mute"], ["silent"]), category: "symbols" as const },
  { ...e("🎵", "musical note", ["musical_note"], ["music"]), category: "symbols" as const },
  // flags
  { ...e("🏁", "chequered flag", ["checkered_flag", "flag"], ["finish"]), category: "flags" as const },
  { ...e("🚩", "triangular flag", ["triangular_flag_on_post"], ["red flag"]), category: "flags" as const },
  { ...e("🏳️", "white flag", ["white_flag"], ["surrender"]), category: "flags" as const },
  { ...e("🏴", "black flag", ["black_flag"], ["pirate"]), category: "flags" as const },
  { ...e("🇻🇳", "flag: Vietnam", ["vietnam"], ["vn"]), category: "flags" as const },
  { ...e("🇺🇸", "flag: United States", ["us", "usa"], ["america"]), category: "flags" as const },
  { ...e("🇬🇧", "flag: United Kingdom", ["gb", "uk"], ["britain"]), category: "flags" as const },
  { ...e("🇯🇵", "flag: Japan", ["jp", "japan"], ["tokyo"]), category: "flags" as const },
  { ...e("🇩🇪", "flag: Germany", ["de", "germany"], ["berlin"]), category: "flags" as const },
  { ...e("🇫🇷", "flag: France", ["fr", "france"], ["paris"]), category: "flags" as const },
  { ...e("🇧🇷", "flag: Brazil", ["br", "brazil"], ["rio"]), category: "flags" as const },
  { ...e("🇮🇳", "flag: India", ["in", "india"], ["delhi"]), category: "flags" as const },
  { ...e("🇪🇸", "flag: Spain", ["es", "spain"], ["madrid"]), category: "flags" as const },
  { ...e("🇨🇦", "flag: Canada", ["ca", "canada"], ["maple"]), category: "flags" as const },
];

export const EMOJI_BY_SHORTCODE: ReadonlyMap<string, EmojiEntry> = (() => {
  const map = new Map<string, EmojiEntry>();
  for (const entry of EMOJI_CATALOG) {
    for (const code of entry.shortcodes) {
      if (!map.has(code)) map.set(code, entry);
    }
  }
  return map;
})();

/** Canonical shortcode map consumed by the markdown parser. */
export const SHORTCODE_EMOJI: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [code, entry] of EMOJI_BY_SHORTCODE) map.set(code, entry.char);
  return map;
})();

export const SKIN_TONES = [
  { id: "default", label: "Default", swatch: "🖐", modifier: "" },
  { id: "light", label: "Light", swatch: "🖐🏻", modifier: "\u{1F3FB}" },
  { id: "medium-light", label: "Medium light", swatch: "🖐🏼", modifier: "\u{1F3FC}" },
  { id: "medium", label: "Medium", swatch: "🖐🏽", modifier: "\u{1F3FD}" },
  { id: "medium-dark", label: "Medium dark", swatch: "🖐🏾", modifier: "\u{1F3FE}" },
  { id: "dark", label: "Dark", swatch: "🖐🏿", modifier: "\u{1F3FF}" },
] as const;

export type SkinToneId = (typeof SKIN_TONES)[number]["id"];

export function applySkinTone(char: string, tone: SkinToneId): string {
  const entry = SKIN_TONES.find((t) => t.id === tone);
  if (!entry || !entry.modifier) return char;
  return char + entry.modifier;
}

/** Applies a tone only when the shortcode resolves to a tone-capable emoji. */
export function applySkinToneToShortcode(shortcode: string, tone: SkinToneId): string | null {
  const entry = EMOJI_BY_SHORTCODE.get(normalizeShortcode(shortcode));
  if (!entry) return null;
  return entry.tone ? applySkinTone(entry.char, tone) : entry.char;
}

export function normalizeShortcode(input: string): string {
  return input.trim().replace(/^:+|:+$/g, "").toLowerCase();
}

function searchHaystack(entry: EmojiEntry): string {
  return [entry.name, ...entry.shortcodes, ...entry.keywords, entry.category].join(" ").toLowerCase();
}

/** Token search over names, shortcodes, keywords and aliases. */
export function searchEmoji(query: string, limit = 60): EmojiEntry[] {
  const raw = query.trim().toLowerCase();
  if (!raw) return EMOJI_CATALOG.slice(0, limit);
  const q = normalizeShortcode(raw);
  if (!q) return EMOJI_CATALOG.slice(0, limit);
  const tokens = q.split(/[\s_-]+/).filter(Boolean);
  const scored: Array<{ entry: EmojiEntry; score: number; index: number }> = [];
  EMOJI_CATALOG.forEach((entry, index) => {
    if (entry.char === raw) {
      scored.push({ entry, score: 1000, index });
      return;
    }
    const codes = entry.shortcodes.map((s) => s.toLowerCase());
    const name = entry.name.toLowerCase();
    if (codes.includes(q) || name === q) {
      scored.push({ entry, score: 900, index });
      return;
    }
    if (codes.some((c) => c.startsWith(q))) {
      scored.push({ entry, score: 700, index });
      return;
    }
    if (name.startsWith(q)) {
      scored.push({ entry, score: 600, index });
      return;
    }
    const hay = searchHaystack(entry);
    if (!tokens.every((t) => hay.includes(t))) return;
    const kw = entry.keywords.some((k) => k.toLowerCase().includes(q)) ? 80 : 0;
    const nameHit = name.includes(q) ? 120 : 0;
    const codeHit = codes.some((c) => c.includes(q)) ? 90 : 0;
    scored.push({ entry, score: 100 + nameHit + codeHit + kw, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, limit).map((s) => s.entry);
}

export function emojiShortcodeFor(char: string): string | null {
  for (const entry of EMOJI_CATALOG) {
    if (entry.char === char) return entry.shortcodes[0] ?? null;
  }
  return null;
}

/** Workspace demo custom emoji referenced by `:shortcode:` and rendered as styled tokens. */
export const DEFAULT_CUSTOM_EMOJIS: readonly CustomEmojiDef[] = [
  { shortcode: "shipit", name: "Ship It", glyph: "🚢", keywords: ["deploy", "release"], tone: "accent" },
  { shortcode: "fast", name: "Fast Chat", glyph: "⚡", keywords: ["speed", "quick"], tone: "warning" },
  { shortcode: "design-ok", name: "Design Approved", glyph: "🎨", keywords: ["design", "approve"], tone: "success" },
  { shortcode: "zen", name: "Zen", glyph: "🧘", keywords: ["calm", "focus"], tone: "success" },
  { shortcode: "party-parrot", name: "Party Parrot", glyph: "🪩", keywords: ["party", "celebrate"], tone: "danger" },
] as const;

export function customEmojiMap(extra: readonly CustomEmojiDef[] = []): Map<string, CustomEmojiDef> {
  const map = new Map<string, CustomEmojiDef>();
  for (const def of [...DEFAULT_CUSTOM_EMOJIS, ...extra]) {
    const key = normalizeShortcode(def.shortcode);
    if (key) map.set(key, def);
  }
  return map;
}

/** Search across custom emoji definitions (used by the Custom tab). */
export function searchCustomEmoji(
  query: string,
  extra: readonly CustomEmojiDef[] = [],
): CustomEmojiDef[] {
  const all = [...DEFAULT_CUSTOM_EMOJIS, ...extra];
  const q = normalizeShortcode(query);
  if (!q) return all;
  return all.filter((def) =>
    [def.shortcode, def.name, ...(def.keywords ?? [])].join(" ").toLowerCase().includes(q),
  );
}
