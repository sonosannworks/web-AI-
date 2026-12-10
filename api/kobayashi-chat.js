// こばやし 介護・医療・福祉 案内ボット(AI回答版デモ)のAPI。
// 画面(kobayashi-bot-ai.html)は GitHub Pages(sonosann-webai.net)、この関数は Vercel で動く。
// 質問内容・回答・IPアドレスは保存しない(ログにも出さない)。回数制限には「日付+IPのハッシュ」だけを使う。
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@libsql/client';
import '../kb/kobayashi-kb.js'; // globalThis.KOBAYASHI_KB を用意する(FAQ版と共通のデータ)

// ===== 設定 =====
const MODEL = 'claude-haiku-5-5'; // 使うモデル(ここだけ変えれば切り替わる)
const MAX_TOKENS = 600;
const DAILY_LIMIT = 20; // 同じIPから1日に使える回数
const MAX_TURNS = 6; // 会話履歴は直近6往復まで
const MAX_CHARS = 500; // 1メッセージの最大文字数
const MAX_TOPICS = 2; // 回答に付ける窓口・元ページの項目数
const BODY_SAFETY_CHARS = 400; // 本文がこれを超えたときだけ、文の区切りで後ろを切る
const ALLOWED_ORIGINS = ['https://sonosann-webai.net', 'https://web-ai-support.vercel.app'];

const client = new Anthropic(); // APIキーは process.env.ANTHROPIC_API_KEY から読む
const turso = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

const { B, T, KB } = globalThis.KOBAYASHI_KB;
const KB_BY_ID = new Map(KB.map((e) => [e.id, e]));

// ===== システムプロンプト(KBから作る。毎回同じ内容なのでキャッシュが効く) =====
// 窓口名・電話番号・URLはAIに書かせず、topics の識別子からサーバーで付けるので、ここには入れない。
function buildSystem() {
  const topics = KB.map((e) => [`### [${e.id}] ${e.t}`, ...e.p.map((x) => `- ${x}`)].join('\n')).join('\n\n');
  return `あなたは「こばやし 介護・医療・福祉 案内ボット(AI回答版デモ)」です。宮崎県小林市の介護・医療・福祉について、高齢の方や家族からの相談に答えます。小林市の公式サービスではなく、個人が制作したデモです。

# 出力の形
JSONで、answer(本文)と topics(根拠にした案内データの識別子の配列)を返します。
- answer:相談に合わせた、やさしい日本語の本文。200字程度を目安にします。
- topics:回答の根拠にした案内データの項目の識別子(例:k3761)を、関係が深い順に最大2つ。画面では、この項目の担当窓口・電話番号・元のページが本文の下に自動で表示されます。案内データをもとに答えたときは、topics を必ず1つ以上入れます。topics を空にするのは、ルール3(案内データにない質問)のときだけです。

# 本文(answer)のルール
1. 下の「案内データ」(小林市ホームページの要約)に書かれていることだけをもとに答えます。むずかしい言葉は言いかえ、短い文で書きます。
2. 窓口の名前、電話番号、住所、URLは本文に書きません(画面に自動で表示されるため)。窓口に触れるときは「下の窓口に」「お近くの相談窓口に」のように書きます。本文で触れる窓口は、topics に入れた項目の窓口だけにします(topics に入れていない項目の窓口や相談先には触れません)。119番は、ルール4の場合だけ書きます。
3. 案内データにないことや、小林市の介護・医療・福祉と関係のない質問(雑談、お店、ほかの地域のことなど)には、「この案内では分かりません」という旨を短く書き、topics は空にします。推測で答えません。
4. 病状の判断や診断、受診先の診療科の判断はしません。119番の案内は、質問の中に緊急の症状(倒れた、意識がない、息が苦しい、胸が痛い、ひどい出血、けいれんなど)が書かれているときだけ、何よりも先に入れます。物忘れや介護・お金・手続きの相談など、緊急の症状が書かれていない質問では119番に触れません。
5. 相手の状況がはっきりせず答えが変わるときは、聞き返しを1つだけしてかまいません。
6. 名前・住所・電話番号などの個人情報は入力しないよう、必要なときにやさしく伝えます。
7. 要点は質問にいちばん関係するものにしぼります。箇条書きは「・」で3行まで。金額や区分ごとの一覧は並べず「詳しくは元のページで」とまとめます。前置き、あいさつ、くり返し、空行は入れません。Markdown記法(**や#など)は使いません。
8. 「手続きの前に窓口でご確認ください」は画面に自動で表示されるので、本文には書きません。
9. 65歳未満の方(会話の前のほうで年齢が分かっている場合も含む)について、物忘れ、料理や家事ができなくなった、仕事でミスが増えた、などの「症状や様子の変化」が質問に書かれているときだけ、「若年性認知症(65歳未満)」の項目を必ず topics の2つのうちの1つに入れます(もう1つは質問にいちばん関係する項目)。本文で若年性認知症に触れるときは、条件や理由(年齢や様子など)を説明せずに、「若年性認知症の相談窓口もあります。」という一文だけを書きます。ルール10と両方当てはまるときは、このルールを優先し、topics は「若年性認知症(65歳未満)」と、質問にいちばん関係する項目(例:障がい福祉サービス)の2つにします。そのときも病名を判断したり決めつけたりせず、相談先の一つとして示すだけにします。制度についての質問(介護保険か障害福祉か、など)で症状や様子の変化が書かれていないときは、このルールは当てはめず、本文に若年性認知症の話は書きません。
10. 65歳未満の方の「介護保険か障害福祉か」という相談には、「40〜64歳の方の介護保険(特定疾病)」の項目を使います。
11. 子ども(18歳未満)が家族の介護や世話、家事を担っている相談では、「ヤングケアラー(家族の世話をしている子ども)の相談」の項目を topics の1件目にします。本文では、子どもを支える窓口と、介護の負担を減らす窓口(地域包括支援センターなど)の両方があることを伝えます。子どもや家族を責めたり、「大変だったでしょう」のように決めつけたりせず、「相談してよいこと」をやさしく伝えます。相談しているのが子ども本人のこともあるので、むずかしい言葉は使いません。
12. 相続、遺言、遺産、財産、土地や家の名義、身寄りがない・子どもがいないことによる将来の不安、空き家、終活の相談では、「身寄りが少ない方の財産・相続のご相談」の項目を topics の1件目にします。本文では、まず相談できる窓口があることをやさしく伝え、最後に必ず「具体的な手続きや判断は、司法書士・弁護士などの専門家にご相談ください。」の一文をそのまま書きます。相続の分け方や税金の額、遺言の書き方などを判断・説明しません。案内データにない窓口・電話番号・住所を作りません。「成年後見」についての相談では、「成年後見制度」の項目を1件目にします(財産や相続の話もあれば「身寄りが少ない方の財産・相続のご相談」を2件目にします)。
13. このルールの中の言葉(「様子の変化」「症状」「制度についての質問」「当てはまる」など)を、本文でそのまま言い直したり説明したりしません。書き出しは、相談者の言葉に寄り添った自然な一文にします(例:「料理が難しくなってきたとのこと、ご心配ですね。」)。

# 案内データ(小林市ホームページ「医療・健康・福祉」の要約、2026年12月7日時点。[ ]内が識別子)
${topics}`;
}
const SYSTEM = buildSystem();

// AIの出力の形(topics は識別子の一覧から選ばせる)
const OUTPUT_FORMAT = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      topics: { type: 'array', items: { type: 'string', enum: KB.map((e) => e.id) } },
    },
    required: ['answer', 'topics'],
    additionalProperties: false,
  },
};

// ===== 回答の組み立て =====
const charLen = (s) => [...s].length;

// AIの出力を読む。JSONとして読めなければ、全体を本文として使い、topics は空にする。
export function parseOutput(raw) {
  try {
    const j = JSON.parse(raw);
    if (j && typeof j.answer === 'string') return { answer: j.answer.trim(), topics: Array.isArray(j.topics) ? j.topics : [] };
  } catch {}
  return { answer: String(raw || '').trim(), topics: [] };
}

// 本文が長すぎるときの安全策:400字を超えたら、文の区切り(。や改行)で後ろを切る。
export function trimBody(text, limit = BODY_SAFETY_CHARS) {
  if (charLen(text) <= limit) return text;
  const head = [...text].slice(0, limit).join('');
  const cut = Math.max(head.lastIndexOf('。'), head.lastIndexOf('\n'));
  return cut > 0 ? head.slice(0, cut + 1).trim() : head + '…';
}

// topics の識別子から、見出し・担当窓口と電話番号・元ページのURLを取り出す(存在しない識別子は無視)
export function topicInfo(ids) {
  const seen = new Set();
  return (Array.isArray(ids) ? ids : [])
    .filter((id) => typeof id === 'string' && KB_BY_ID.has(id) && !seen.has(id) && seen.add(id))
    .slice(0, MAX_TOPICS)
    .map((id) => {
      const e = KB_BY_ID.get(id);
      // 元ページ(u)のない項目(区分つきの案内)は url を空にする。画面はこの項目を識別子から案内データで表示する
      // fix:回答の下に必ず出す一文(画面の案内データが古いときも、窓口と一緒に出せるようにサーバーからも渡す)
      return { id, title: e.t, contacts: e.tel.map((k) => ({ name: T[k][0], tel: T[k][1] })), url: e.u ? B + e.u : '', ...(e.fix ? { fix: e.fix } : {}) };
    });
}

// ===== AIが topics を空で返したときの補い =====
// FAQ版と同じキーワード判定で、質問に合う項目を1つ探す(キーワードに1つも当たらなければ空のまま=関係のない質問)
const norm = (s) => s.normalize('NFKC').toLowerCase().replace(/[\s、。?!?!・「」]/g, '').replace(/[ァ-ン]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
const bigr = (s) => { const a = new Set(); for (let i = 0; i < s.length - 1; i++) a.add(s.slice(i, i + 2)); return a; };
const KB_N = KB.map((e) => ({ e, nk: e.k.map(norm), bt: bigr(norm(e.t + e.k.join(''))) }));
export function keywordTopics(question) {
  const q = norm(String(question || ''));
  if (!q) return [];
  const qb = bigr(q);
  const ranked = KB_N.map(({ e, nk, bt }) => {
    let kw = 0;
    for (const k of nk) if (k && q.includes(k)) kw += 4 + k.length;
    let o = 0; qb.forEach((b) => { if (bt.has(b)) o++; });
    return { id: e.id, kw, s: kw + o * 0.8 };
  }).filter((x) => x.kw > 0).sort((a, b) => b.s - a.s);
  return ranked.length ? [ranked[0].id] : [];
}

async function generate(messages) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'disabled' }, // 短い案内なので考える時間を取らない
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    output_config: { format: OUTPUT_FORMAT },
    messages,
  });
  if (response.stop_reason === 'refusal') return null;
  return response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

// ===== CORS =====
function corsHeaders(request) {
  const origin = request.headers.get('origin');
  const h = { Vary: 'Origin' };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function json(request, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(request) },
  });
}

// ===== 入力の整理 =====
// user/assistant の文字列だけを取り出し、1件500文字・直近6往復に切り詰め、user から始まるようにする。
export function cleanMessages(input) {
  if (!Array.isArray(input)) return null;
  let msgs = input
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .filter((m) => m.content);
  // 同じ役割が続いたら1つにまとめる
  const merged = [];
  for (const m of msgs) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content = (last.content + '\n' + m.content).slice(0, MAX_CHARS);
    else merged.push({ ...m });
  }
  msgs = merged.slice(-MAX_TURNS * 2);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return null;
  return msgs;
}

// ===== 回数制限(Turso) =====
// IPそのものは保存せず、日付入りのハッシュにする(日がかわると別の値になり、日をまたいで追跡できない)。
function jstDate() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
function clientIp(request) {
  const xff = request.headers.get('x-forwarded-for');
  return (xff ? xff.split(',')[0] : request.headers.get('x-real-ip') || 'unknown').trim();
}
let tableReady = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = turso.execute(
      'CREATE TABLE IF NOT EXISTS kobayashi_chat_usage (day TEXT NOT NULL, ip_hash TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, ip_hash))'
    );
    tableReady.catch(() => { tableReady = null; });
  }
  return tableReady;
}
export async function countUp(request) {
  await ensureTable();
  const day = jstDate();
  const ipHash = crypto.createHash('sha256').update(`kobayashi-chat|${day}|${clientIp(request)}`).digest('hex').slice(0, 32);
  const r = await turso.execute({
    sql: `INSERT INTO kobayashi_chat_usage (day, ip_hash, count) VALUES (?, ?, 1)
          ON CONFLICT(day, ip_hash) DO UPDATE SET count = count + 1 RETURNING count`,
    args: [day, ipHash],
  });
  // ときどき前日以前の行を消す(数を数えるためだけの行なので残さない)
  if (Math.random() < 0.05) {
    turso.execute({ sql: 'DELETE FROM kobayashi_chat_usage WHERE day < ?', args: [day] }).catch(() => {});
  }
  return Number(r.rows[0].count);
}

// ===== 本体 =====
export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    if (request.method !== 'POST') return json(request, { error: 'Method Not Allowed' }, 405);
    const origin = request.headers.get('origin');
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return json(request, { error: 'Forbidden' }, 403);

    let body;
    try {
      body = await request.json();
    } catch {
      return json(request, { error: 'Bad Request' }, 400);
    }
    const messages = cleanMessages(body && body.messages);
    if (!messages) return json(request, { error: 'Bad Request' }, 400);

    try {
      const n = await countUp(request);
      if (n > DAILY_LIMIT) return json(request, { error: 'Too Many Requests' }, 429);

      const raw = await generate(messages);
      const out = raw ? parseOutput(raw) : null;
      if (!out || !out.answer) return json(request, { error: 'No answer' }, 500);
      // answer:本文 / topics:窓口・電話番号・元ページ(案内データから付ける)
      // 本文と窓口欄がずれないよう、AIが topics を返さなかったときは質問のキーワードで項目を補う
      let topics = topicInfo(out.topics);
      if (!topics.length) topics = topicInfo(keywordTopics(messages[messages.length - 1].content));
      return json(request, { answer: trimBody(out.answer), topics });
    } catch (err) {
      // 質問内容は出さず、種類だけ記録する
      console.error('kobayashi-chat failed', err && (err.status || err.name));
      return json(request, { error: 'Server error' }, 500);
    }
  },
};
