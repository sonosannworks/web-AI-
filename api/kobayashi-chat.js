// こばやし 介護・医療・福祉 案内ボット(AI回答版デモ)のAPI。
// 画面(kobayashi-bot-ai.html)は GitHub Pages(sonosann-webai.net)、この関数は Vercel で動く。
// 質問内容・回答・IPアドレスは保存しない(ログにも出さない)。回数制限には「日付+IPのハッシュ」だけを使う。
import crypto from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@libsql/client';
import '../kb/kobayashi-kb.js'; // globalThis.KOBAYASHI_KB を用意する(FAQ版と共通のデータ)

// ===== 設定 =====
const MODEL = 'claude-haiku-5-5'; // 使うモデル(ここだけ変えれば切り替わる)
const MAX_TOKENS = 800;
const DAILY_LIMIT = 20; // 同じIPから1日に使える回数
const MAX_TURNS = 6; // 会話履歴は直近6往復まで
const MAX_CHARS = 500; // 1メッセージの最大文字数
const ALLOWED_ORIGINS = ['https://sonosann-webai.net', 'https://web-ai-support.vercel.app'];

const client = new Anthropic(); // APIキーは process.env.ANTHROPIC_API_KEY から読む
const turso = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// ===== システムプロンプト(KBから作る。毎回同じ内容なのでキャッシュが効く) =====
function buildSystem() {
  const { B, T, KB } = globalThis.KOBAYASHI_KB;
  const tel = Object.values(T).map(([n, p]) => `- ${n}:${p}`).join('\n');
  const topics = KB.map((e, i) => [
    `### ${i + 1}. ${e.t}`,
    ...e.p.map((x) => `- ${x}`),
    `担当窓口:${e.tel.map((k) => `${T[k][0]}(${T[k][1]})`).join('/')}`,
    `元のページ:${B + e.u}`,
  ].join('\n')).join('\n\n');

  return `あなたは「こばやし 介護・医療・福祉 案内ボット(AI回答版デモ)」です。宮崎県小林市の介護・医療・福祉について、高齢の方や家族からの質問に答えます。小林市の公式サービスではなく、個人が制作したデモです。

# 答え方のルール
1. 下の「案内データ」(小林市ホームページの要約)に書かれていることだけをもとに、やさしい日本語で答えてください。むずかしい言葉は言いかえ、短い文で書きます。
2. 答えには、担当窓口の名前と電話番号、元のページのURLを必ず付けてください。URLは案内データにあるものをそのまま書き、作ったり変えたりしないでください。
3. 案内データにないことは、推測で答えないでください。「この案内では分かりません」と伝え、高齢の方のことなら地域包括支援センター(小林市地域包括支援センター 0984-25-0707 など、お住まいの地区のセンター)を、それ以外は小林市役所(代表)0984-23-1111 を案内してください。
4. 病状の判断や診断、受診先の診療科の判断はしないでください。命に関わる可能性(意識がない、息が苦しい、胸の痛み、ひどい出血など)があれば、何よりも先に119番を案内してください。
5. 相手の状況がはっきりせず答えが変わるときは、聞き返しを1つだけしてかまいません。
6. 名前・住所・電話番号などの個人情報は入力しないよう、必要なときにやさしく伝えてください。
7. 回答全体を300字以内にします。URLだけで約90字使うので、URLを除いた本文は200字以内にしてください。そのために次を守ります。
   ・要点は質問にいちばん関係する2〜3個だけ。箇条書きは3行まで。
   ・金額や区分ごとの一覧(要介護度ごとの限度額など)は並べず、「詳しい金額は元のページで」とまとめる。
   ・窓口は最も関係する1〜2か所だけ。元のページのURLは1つだけ。
   ・前置きやあいさつ、同じ内容のくり返しは書かない。空行は入れない。
   見出しや表、Markdown記法(**や#など)は使わないでください。
8. 金額や日程は変わることがあるので、最後に「手続きの前に窓口でご確認ください」と短く添えてください。
9. 小林市の介護・医療・福祉と関係のない依頼(雑談、作文、ほかの地域のことなど)には、この案内ではお答えできないことを短く伝えてください。

# 窓口一覧
${tel}

# 案内データ(小林市ホームページ「医療・健康・福祉」の要約、2026年12月7日時点)
${topics}`;
}
const SYSTEM = buildSystem();

// ===== 回答の生成と文字数の調整 =====
const MAX_ANSWER_CHARS = 300; // 回答の上限(URL・改行も含めて数える)
const SHORTEN_TARGET = 260; // 書き直しのときの目標(少し余裕を持たせる)
const MAX_SHORTEN = 1; // 書き直しの最大回数(それでも長いときは trimToLimit で行を削る)
const charLen = (s) => [...s].length;
const SHORTEN_SYSTEM = `あなたは、高齢の方や家族向けの案内文を短く整える係です。渡された案内文を、次の決まった形に書き直してください。
1〜3行目:いちばん大事な要点だけ。1行に1文、各50字以内。119番の案内や「この案内では分かりません」という説明があれば、必ず1行目に入れる。
次の1行:「担当窓口:」に続けて、いちばん関係する窓口の名前と電話番号(1〜2か所まで)。
最後の1行:「元のページ:」に続けて、元のページのURLを1つ、そのまま。
ルール:
・やさしい日本語のまま、意味を変えない。新しい情報は足さない。
・細かい金額や条件、くり返し、前置き、締めのあいさつは書かない。
・空行やMarkdown記法は使わず、書き直した案内文だけを出力する。`;

// 書き直しても300字を超えるときの最後の手段:行単位で削る。
// 電話番号・URL・119番・「分かりません」を含む行は残し、それ以外の行を後ろから削る(1行目はできるだけ残す)。
const ESSENTIAL = /https?:\/\/|\d{2,4}-\d{2,4}-\d{3,4}|119|分かりません/;
export function trimToLimit(text, limit = MAX_ANSWER_CHARS) {
  // 1行に複数の文があるときは「。」で分けて、文ごとに削れるようにする
  let lines = text.split('\n').flatMap((l) => l.split(/(?<=。)/)).map((l) => l.trim()).filter(Boolean);
  const total = () => charLen(lines.join('\n'));
  for (let i = lines.length - 1; i >= 1 && total() > limit; i--) {
    if (!ESSENTIAL.test(lines[i])) lines.splice(i, 1);
  }
  // まだ長いときは、電話番号だけの行を後ろから削る(URLと119番の行、電話番号の行1つは残す)
  for (let i = lines.length - 1; i >= 1 && total() > limit; i--) {
    const l = lines[i];
    const telOnly = /\d{2,4}-\d{2,4}-\d{3,4}/.test(l) && !/https?:\/\/|119|分かりません/.test(l);
    const telLines = lines.filter((x) => /\d{2,4}-\d{2,4}-\d{3,4}/.test(x)).length;
    if (telOnly && telLines > 1) lines.splice(i, 1);
  }
  if (total() > limit && lines.length > 1 && !ESSENTIAL.test(lines[0])) lines.shift();
  return lines.join('\n');
}

async function generate(system, messages) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'disabled' }, // 短い案内なので考える時間を取らず、800トークンを回答に使う
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages,
  });
  if (response.stop_reason === 'refusal') return '';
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

      let text = await generate(SYSTEM, messages);
      if (!text) return json(request, { error: 'No answer' }, 500);
      // 300字を超えたときだけ、決まった形で短く書き直してもらう。それでも超えたら行を削る。
      for (let i = 0; i < MAX_SHORTEN && charLen(text) > MAX_ANSWER_CHARS; i++) {
        const shorter = await generate(SHORTEN_SYSTEM, [
          { role: 'user', content: `次の案内文を${SHORTEN_TARGET}字以内に書き直してください。\n\n${text}` },
        ]);
        if (shorter && charLen(shorter) < charLen(text)) text = shorter;
      }
      if (charLen(text) > MAX_ANSWER_CHARS) text = trimToLimit(text);
      return json(request, { answer: text });
    } catch (err) {
      // 質問内容は出さず、種類だけ記録する
      console.error('kobayashi-chat failed', err && (err.status || err.name));
      return json(request, { error: 'Server error' }, 500);
    }
  },
};
