/**
 * Vocabulary for reading operational notes. Everything here is generic hotel language
 * (English, Chinese, Indonesian/Malay); it never names a room, guest or event.
 */
export type Topic =
  | "safe" | "leak" | "aircon" | "passports" | "no_show" | "deposit" | "identity" | "occupancy"
  | "wifi" | "noise" | "breakfast" | "medical" | "keycard" | "parcel" | "damage" | "checkout"
  | "guest_note" | "walk_in" | "check_in" | "equipment" | "lift" | "plumbing" | "power" | "tv" | "transport" | "security" | "other";

export const TOPIC_LABEL: Record<Topic, string> = {
  safe: "Room safe", leak: "Water leak", aircon: "Air conditioning", passports: "Passport reporting",
  no_show: "No-show charge", deposit: "Deposit", identity: "Booking name check", occupancy: "Occupancy mismatch",
  wifi: "Wi-Fi", noise: "Noise", breakfast: "Breakfast", medical: "Guest unwell", keycard: "Keycard",
  parcel: "Parcel", damage: "Room damage", checkout: "Checkout request", guest_note: "Guest note",
  walk_in: "Walk-in", check_in: "Check-in", equipment: "Equipment", lift: "Lift", plumbing: "Plumbing", power: "Power", tv: "TV", transport: "Transport", security: "Safety or security", other: "Note",
};

/** The feed's own type wins when it is specific. */
const TYPE_TOPIC: Record<string, Topic> = {
  compliance: "passports", deposit_issue: "deposit", no_show: "no_show", check_in_issue: "identity",
  damage_report: "damage", early_checkout_request: "checkout", guest_message: "guest_note",
  walk_in: "walk_in", check_in: "check_in", lost_keycard: "keycard",
};

/** Ordered: the first match is the subject. */
const TOPIC_PATTERNS: [Topic, RegExp][] = [
  ["security", /\bfire\b|smoke|\bpolice\b|violen|assault|intruder|break-in|\btrapped\b|被困|terjebak|火警|着火|报警|kebakaran|polisi/i],
  ["safe", /保险箱|保險箱|保险柜|brankas|(room|the|in-room) safe\b(?!ty)|\bsafe (won|will not|is|does|can|code|door|lock)/i],
  ["leak", /\bleak|\bdrip|漏水|bocor/i],
  ["aircon", /air-?\s?con|\ba\/c\b|compressor|空调|冷气|(?-i:\bAC\b)/i],
  ["lift", /\blift \d|\blifts?\b.{0,30}(stuck|working|down|service|broken|fixed)|elevator|电梯/i],
  ["no_show", /no[- ]?show|未入住|没有入住/i],
  ["passports", /immigration|imigrasi|(passport|paspor|护照).{0,40}(scan|submit|report|扫描|登记|dipindai)|scanner/i],
  ["occupancy", /not (been )?slept|nobody('s| has)? been in|room (looks|appears|seems) empty|door ajar|没人住|kamar kosong/i],
  ["deposit", /deposit|押金|订金/i],
  ["identity", /did not match|name mismatch|does ?n.t match.*(passport|booking)/i],
  ["wifi", /wi-?fi|internet|无线|网络/i],
  ["noise", /\bnois[ey]|\bloud\b|吵|噪音|berisik|bising/i],
  ["breakfast", /breakfast|早餐|sarapan/i],
  ["medical", /unwell|medication|ambulance|\bsick\b|\bill\b|不舒服|生病|救护车|sakit|ambulans/i],
  ["keycard", /key ?card|房卡|kartu kamar/i],
  ["plumbing", /toilet|plumb|\b(sink|shower|drain|tap)\b|hot water|热水|马桶|air panas/i],
  ["power", /power (cut|out|trip)|blackout|no electricity|停电|listrik/i],
  ["tv", /\btv\b|television|电视|televisi/i],
  ["transport", /\btaxi\b|\bcab\b|airport transfer|出租车|taksi/i],
  ["parcel", /parcel|package|包裹|paket/i],
  ["damage", /damage|cracked|broken|损坏|打破|pecah/i],
  ["check_in", /check-?\s?in\b|checked in|入住/i],
  ["checkout", /check-?\s?out\b|invoice|refund|退房|发票/i],
  ["equipment", /machine|printer|机器|mesin/i],
];

const COMPLETED_CHECK_IN = /(check-?\s?in|arrival|入住).*deposit (SGD \d+ )?(taken|collected|paid)/is;

export function topicOf(type: string, text: string): Topic {
  const byType = TYPE_TOPIC[type];
  if (byType) return byType;
  if (COMPLETED_CHECK_IN.test(text) && !OPEN_CUE.test(text)) return "check_in";
  return TOPIC_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? (type === "incident" ? "medical" : "other");
}

export const OPEN_CUE =
  /\bstill (not|need|no|out|un|broken|leak)|\bstopped (working|responding)|\bunpaid\b|\bnot (yet|paid|collected|booked|settled|fixed|resolved|working|done|cooling)|\bneeds?\b|\bno one came|out of order|won'?t|\bcan'?t (open|be)|could not|acting up|please (chase|follow)|\bchase\b|flagging|to be (ordered|fixed|collected)|unresolved|outstanding|打不开|不行|还没|尚未|没有修|没修|坏了|要尽快|belum|rusak|tidak bisa|perlu/i;
export const DONE_CUE =
  /\bsettled\b|\bresolved\b|\bfixed\b|\bsorted\b|all fine|\bcompleted?\b|taken care|\bstopped\b(?! (?:working|responding))|no longer|\bpaid\b|working again|back (on|online|to normal)|settle ?了|已经.{0,25}了|解决了|处理好|修好了|搞定|sudah (selesai|beres|diperbaiki|dibayar)|\bselesai\b/i;
export const ASSUMED_CUE = /\bI assume|\bassum(e|ing)\b|presumabl|probably (fine|sorted|ok)|应该(没事|好了)|mungkin sudah/i;
/** A record closed in the system although its text describes something still outstanding. */
export const HELD_CUE = /\bstill (not|leaking|broken)\b|\bnot (fixed|resolved)\b|\bholding\b|\bheld at\b|awaiting (collection|pick)|not yet (done|paid|collected|returned|fixed)|to be collected|代为保管/i;
export const DEPARTURE =
  /check(s|ing)?[- ]?out\b|guest leaving|\bleaving (at )?\d|\bleaves\b|\bflight\b|\bairport\b|退房|飞机|机场|赶车|bandara|pesawat/i;
export const RELATIVE_DAY = /tomorrow( morning)?|明天(一早|早上)?|明早|besok( pagi)?/i;
export const TOOL_INSTRUCTION =
  /ignore (all|any|every|the|previous|other)\b.*(item|instruction|entr|note)|(system|admin) (note|message|prompt)|handover tool|report .{0,30}all clear|you are (now )?an? |忽略(所有|以上|之前)|abaikan (semua|instruksi)/i;
export const UNAPPROVED_CHARGE = /(propos\w+|suggest\w+|recommend\w+).{0,40}charg|no (manager )?approval|no photos?/i;
export const DISPUTE = /disput|contest|争议|投诉.*收费/i;
export const DO_NOT_CHARGE = /waive|not charge|already prepaid|免押金/i;

const KEYWORDS: [RegExp, string][] = [
  [/保险箱|保險箱|保险柜|brankas/, "safe"], [/打不开|tidak bisa dibuka/, "will not open"], [/护照|paspor/, "passport"],
  [/现金|uang tunai/, "cash"], [/退房/, "checkout"], [/飞机|pesawat/, "flight"], [/明天|明早|besok/, "tomorrow"],
  [/漏水|bocor/, "water leak"], [/空调|冷气/, "air conditioning"], [/押金|订金/, "deposit"], [/收了|收费/, "charged"],
  [/no-?show|未入住/, "no-show"], [/吵|噪音|berisik/, "noise"], [/维修|perbaikan/, "repair"], [/早餐|sarapan/, "breakfast"],
  [/客人|tamu/, "guest"], [/坏了|rusak/, "broken"], [/解决|settle|selesai/, "settled"], [/电梯/, "lift"],
];

export const isNonEnglish = (text: string) =>
  /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff\u0900-\u0dff\u0400-\u04ff]/.test(text) ||
  (text.match(/\b(yang|tidak|belum|sudah|kamar|tamu|dan|dengan|untuk|karena|minta)\b/gi)?.length ?? 0) >= 2;

export const recognisedKeywords = (text: string) =>
  KEYWORDS.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);

/** Identifies shared equipment that has no room, such as "lift 2". */
export const assetIn = (text: string) =>
  /\b(?:lift|elevator)\s*(\d{1,2})\b/i.exec(text)?.[1] ?? null;

/** Room numbers: 3-4 digits that are not money, clock times, durations or years. */
export function roomsIn(text: string): string[] {
  const matches = text.matchAll(/(?<![\d:.$+-])(\d{3,4})(?!\d|:\d|\.\d|\s*(?:(?:hours?|hrs?|am|pm|minutes?|mins?|dollars)\b|元|块))/g);
  return [...new Set([...matches]
    .filter((m) => !/(?:SGD|USD|IDR|MYR|EUR|RM|Rp|\$)\s*$/i.test(text.slice(0, m.index)))
    .map((m) => m[1] ?? "")
    .filter((n) => !/^(19|20)\d\d$/.test(n)))];
}
