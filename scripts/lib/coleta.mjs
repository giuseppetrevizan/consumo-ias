// Le os registros que o Claude Code e o Ollama ja gravam e guarda SOMENTE numeros.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { arq, CASA, PASTA_CLAUDE, WINDOWS, config, comTrava, diaDe, gravarJson, lerJson, resumoCurto, somarDias, hoje } from './base.mjs';
import { tabela } from './precos.mjs';

const BLOCO = 4 * 1024 * 1024;

// Chama fn(linha, posicaoDepoisDela) para cada linha completa a partir de `pos`. Devolve onde parou.
export function lerLinhas(caminho, pos, fn) {
  const fd = fs.openSync(caminho, 'r');
  try {
    let resto = Buffer.alloc(0), lido = pos, base = pos;
    const buf = Buffer.allocUnsafe(BLOCO);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, BLOCO, lido);
      if (!n) break;
      lido += n;
      const dados = resto.length ? Buffer.concat([resto, buf.subarray(0, n)]) : buf.subarray(0, n);
      let ini = 0, fim;
      while ((fim = dados.indexOf(10, ini)) !== -1) {
        fn(dados.subarray(ini, fim), base + fim + 1);
        ini = fim + 1;
      }
      base += ini;
      resto = Buffer.from(dados.subarray(ini));
    }
    return base;
  } finally { fs.closeSync(fd); }
}

function* registrosDoClaude(pasta) {
  let itens;
  try { itens = fs.readdirSync(pasta, { withFileTypes: true }); } catch { return; }
  for (const i of itens) {
    const p = path.join(pasta, i.name);
    if (i.isDirectory()) yield* registrosDoClaude(p);
    else if (i.name.endsWith('.jsonl')) yield p;
  }
}

/* ---------- Claude ---------- */

const MARCA = Buffer.from('"type":"assistant"');

// O Claude Code guarda cada projeto numa pasta com o caminho "achatado". Acha o nome de verdade
// no comeco dos registros, para que subpastas visitadas na conversa nao virem outro projeto.
export const achatar = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');
function nomeDoProjeto(raiz, pasta) {
  let fs1; try { fs1 = fs.readdirSync(path.join(raiz, pasta)).filter((n) => n.endsWith('.jsonl')); } catch { return ''; }
  for (const n of fs1.slice(0, 20)) {
    const b = Buffer.alloc(262144); let k = 0;
    try { const fd = fs.openSync(path.join(raiz, pasta, n), 'r'); k = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); } catch { continue; }
    for (const m of b.toString('utf8', 0, k).matchAll(/"cwd":("(?:[^"\\]|\\.)*")/g)) {
      let c; try { c = JSON.parse(m[1]); } catch { continue; }
      if (achatar(c) === pasta) return base(c);
    }
  }
  return '';
}
const base = (c) => path.posix.basename(c.replace(/\\/g, '/')) || c;

export function linhaDoClaude(linha, desde, projeto) {
  if (!linha.includes(MARCA)) return null;
  let d; try { d = JSON.parse(linha.toString('utf8')); } catch { return null; }
  const m = d.message, u = m?.usage;
  if (d.type !== 'assistant' || !u || !m.id || !d.timestamp || !String(m.model).startsWith('claude-')) return null;
  if (desde && d.timestamp < desde) return null;
  const cc = u.cache_creation_input_tokens || 0;
  const c1h = u.cache_creation?.ephemeral_1h_input_tokens || 0;
  const entrada = u.input_tokens || 0, lido = u.cache_read_input_tokens || 0;
  let modelo = m.model.replace(/-20\d{6}$/, '');
  if (u.speed === 'fast') modelo += '#rapido';
  if (tabela(modelo)?.longo && entrada + cc + lido > 100000) modelo += '#longo';
  return {
    id: resumoCurto(m.id + '|' + (d.requestId || '')),
    em: d.timestamp, mes: diaDe(d.timestamp).slice(0, 7),
    // [dia, modelo, projeto, sessao, entrada, cache5m, cache1h, lidoDoCache, saida, raciocinio, buscas]
    v: [diaDe(d.timestamp), modelo, projeto || base(String(d.cwd || '?')), String(d.sessionId || '').slice(0, 8),
      entrada, cc - c1h, c1h, lido, u.output_tokens || 0,
      u.output_tokens_details?.thinking_tokens || 0, u.server_tool_use?.web_search_requests || 0],
  };
}

function coletarClaude() {
  const cursor = lerJson(arq('cursor.json'), { arquivos: {} });
  const livros = new Map(), mexidos = new Set();
  const livro = (mes) => {
    if (!livros.has(mes)) livros.set(mes, lerJson(arq('livro', mes + '.json'), {}));
    return livros.get(mes);
  };
  const raiz = path.join(PASTA_CLAUDE, 'projects'), desde = config().claude_desde;
  let novas = 0;
  cursor.projetos ??= {};
  for (const f of registrosDoClaude(raiz)) {
    const rel = path.relative(raiz, f).replace(/\\/g, '/');
    let tam; try { tam = fs.statSync(f).size; } catch { continue; }
    let pos = cursor.arquivos[rel] || 0;
    if (tam < pos) pos = 0;               // arquivo refeito: rele; a repeticao e descartada pelo id
    if (tam === pos) continue;
    const pasta = rel.split('/')[0];
    const projeto = (cursor.projetos[pasta] ||= nomeDoProjeto(raiz, pasta));
    cursor.arquivos[rel] = lerLinhas(f, pos, (l) => {
      const r = linhaDoClaude(l, desde, projeto);
      if (!r) return;
      const L = livro(r.mes), velho = L[r.id];
      if (velho) {                        // a mesma resposta aparece varias vezes; vale a mais completa
        if (r.v[8] <= velho[8]) return;
        r.v[2] = velho[2]; r.v[3] = velho[3];
      } else novas++;
      L[r.id] = r.v; mexidos.add(r.mes);
    });
  }
  for (const mes of mexidos) gravarJson(arq('livro', mes + '.json'), livros.get(mes));
  gravarJson(arq('cursor.json'), cursor);
  return { novas, mexidos };
}

function resumirMes(mes) {
  const dias = {};
  for (const v of Object.values(lerJson(arq('livro', mes + '.json'), {}))) {
    const p = ((dias[v[0]] ??= {})[v[1]] ??= {});
    const s = (p[v[2]] ??= [0, 0, 0, 0, 0, 0, 0, 0]);
    s[0]++;
    for (let i = 4; i < 11; i++) s[i - 3] += v[i] || 0;
  }
  return dias;
}

/* ---------- Ollama (Qwen) ---------- */

export function pastasDoOllama() {
  if (process.env.CONSUMO_IAS_OLLAMA) return [process.env.CONSUMO_IAS_OLLAMA];
  return WINDOWS
    ? [path.join(process.env.LOCALAPPDATA || path.join(CASA, 'AppData', 'Local'), 'Ollama')]
    : [path.join(CASA, '.ollama', 'logs')];
}

const ROTAS = /"\/(?:api\/(?:chat|generate)|v1\/(?:chat\/completions|completions|messages|responses))"/;
const GIN = /^\[GIN\] (\d{4})\/(\d\d)\/(\d\d) - (\d\d:\d\d:\d\d) \|/;

// Le um log do Ollama a partir de `pos`; chama fn({dia, quando, modelo, prompt, saida, msPrompt, msSaida}).
export function lerLogDoOllama(caminho, estado, fn) {
  let modelo = estado.modelo || 'qwen (local)', segura = estado.pos || 0;
  const abertas = new Map(), prontas = [];
  let espera = [];                        // lidos, mas so contados quando a posicao segura avanca
  const fim = lerLinhas(caminho, segura, (buf, depois) => {
    const l = buf.toString('utf8').trimEnd();
    let m;
    if ((m = /\bmodel=(?:registry\.ollama\.ai\/)?((?!"|\S*sha256)\S+)/.exec(l))) modelo = m[1].replace(/^library\//, '');
    if ((m = /\| task (\d+) \| new prompt.*task\.n_tokens = (\d+)/.exec(l))) abertas.set(m[1], { prompt: +m[2], msPrompt: 0 });
    else if ((m = /\| task (\d+) \| prompt eval time =\s*([\d.]+) ms \/\s*(\d+) tokens/.exec(l))) {
      const a = abertas.get(m[1]) || { prompt: +m[3] };
      a.msPrompt = +m[2]; abertas.set(m[1], a);
    } else if ((m = /\| task (\d+) \|\s+eval time =\s*([\d.]+) ms \/\s*(\d+) tokens/.exec(l))) {
      const a = abertas.get(m[1]) || { prompt: 0, msPrompt: 0 };
      abertas.delete(m[1]);
      prontas.push({ ...a, msSaida: +m[2], saida: +m[3], modelo });
    } else if ((m = GIN.exec(l)) && ROTAS.test(l)) {
      const r = prontas.shift();
      if (r) espera.push({ ...r, dia: `${m[1]}-${m[2]}-${m[3]}`, quando: `${m[1]}-${m[2]}-${m[3]}T${m[4]}` });
      else abertas.clear();               // pedido interrompido
    }
    // So avanca quando nada ficou pela metade, para reler o pedido inteiro na proxima vez.
    const parou = depois - segura > 5e6;  // pedido que nunca terminou: segue em frente
    if (parou) { abertas.clear(); prontas.length = 0; }
    if (!abertas.size && !prontas.length) { segura = depois; espera.forEach(fn); espera = []; }
  });
  return { pos: Math.min(segura, fim), modelo };
}

function coletarOllama() {
  const q = lerJson(arq('qwen.json'), { logs: {}, dias: {} });
  const desde = config().qwen_desde;      // data e hora locais, ex. 2026-12-29T16:00:00
  let novos = 0;
  for (const pasta of pastasDoOllama()) {
    let nomes; try { nomes = fs.readdirSync(pasta).filter((n) => /^server(-\d+)?\.log$/.test(n)); } catch { continue; }
    for (const n of nomes) {
      const f = path.join(pasta, n);
      let id = ''; // o log muda de nome quando o Ollama reinicia; o primeiro horario dentro dele nao muda
      try {
        const fd = fs.openSync(f, 'r'), b = Buffer.alloc(8192), k = fs.readSync(fd, b, 0, 8192, 0);
        fs.closeSync(fd);
        id = /^time=(\S+)/m.exec(b.toString('utf8', 0, k))?.[1] || '';
      } catch { /* sumiu no meio */ }
      if (!id) continue;
      const est = q.logs[id] || { pos: 0 };
      if (fs.statSync(f).size <= est.pos) continue;
      const r = lerLogDoOllama(f, est, (u) => {
        if (desde && u.quando < desde) return;
        const s = ((q.dias[u.dia] ??= {})[u.modelo] ??= [0, 0, 0, 0, 0]);
        s[0]++; s[1] += u.prompt; s[2] += u.saida; s[3] += Math.round(u.msPrompt || 0); s[4] += Math.round(u.msSaida);
        novos++;
      });
      q.logs[id] = { ...r, visto: hoje() };
    }
  }
  const velho = somarDias(hoje(), -120);
  for (const [k, v] of Object.entries(q.logs)) if ((v.visto || velho) < velho) delete q.logs[k];
  if (novos || Object.keys(q.logs).length) gravarJson(arq('qwen.json'), q);
  return { dias: q.dias, novos };
}

/* ---------- Extras: cota do plano e dolar ---------- */

function coletarCota() {
  const velha = lerJson(arq('cota.json'), null);
  if (process.env.CONSUMO_IAS_SEM_REDE || (velha && Date.now() - Date.parse(velha.tentado || velha.em) < 15 * 60e3)) return velha;
  const nome = WINDOWS ? 'ai-usagebar.exe' : 'ai-usagebar';
  const bin = [path.join(CASA, '.local', 'bin', nome), path.join(CASA, '.cargo', 'bin', nome)].find((p) => fs.existsSync(p));
  if (!bin) return velha;
  const r = spawnSync(bin, ['usage', '--json'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  let nova = null;
  try {
    const c = JSON.parse(r.stdout).entries.find((e) => e.id === 'anthropic');
    const pega = (seg) => c.metrics.find((m) => m.window_secs === seg);
    const s = pega(18000), w = pega(604800);
    if (!c.error && w) nova = { em: new Date().toISOString(), plano: c.plan || '', sessao: s?.percent ?? null, sessao_renova: s?.reset_at, semana: w.percent, semana_renova: w.reset_at, semana_acaba: w.runs_out_at || null };
  } catch { /* sem leitura agora */ }
  const fica = nova || (velha && { ...velha, tentado: new Date().toISOString() });
  if (fica) gravarJson(arq('cota.json'), fica);
  return fica;
}

async function coletarDolar() {
  const velho = lerJson(arq('dolar.json'), null);
  if (process.env.CONSUMO_IAS_SEM_REDE || velho?.visto === hoje()) return velho;
  try {
    const r = await fetch('https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados/ultimos/1?formato=json', { signal: AbortSignal.timeout(6000) });
    const [x] = await r.json();
    if (!(+x.valor > 0)) return velho;
    const novo = { valor: +x.valor, data: x.data, visto: hoje() };
    gravarJson(arq('dolar.json'), novo);
    return novo;
  } catch { return velho; }
}

/* ---------- Delegacoes (gravadas por qwen.mjs) ---------- */

export function lerDelegacoes() {
  const m = new Map();
  let txt; try { txt = fs.readFileSync(arq('delegacoes.jsonl'), 'utf8'); } catch { return []; }
  for (const l of txt.split('\n')) {
    if (!l) continue;
    let d; try { d = JSON.parse(l); } catch { continue; }
    if (d.nota && !d.em) { const x = m.get(d.id); if (x) { x.nota = d.nota; x.conf = d.conf; } }
    else m.set(d.id, d);
  }
  return [...m.values()];
}

/* ---------- Tudo junto ---------- */

export async function coletar({ esperaMs = 0, extras = true } = {}) {
  return comTrava('coleta', async () => {
    const c = config(), meu = arq('dados', c.maquina + '.json');
    const pacote = lerJson(meu, { v: 1, claude: {} });
    const { novas, mexidos } = coletarClaude();
    for (const mes of mexidos) {
      for (const d of Object.keys(pacote.claude)) if (d.startsWith(mes)) delete pacote.claude[d];
      Object.assign(pacote.claude, resumirMes(mes));
    }
    const q = coletarOllama();
    const [cota, dolar] = extras ? [coletarCota(), await coletarDolar()] : [lerJson(arq('cota.json'), null), lerJson(arq('dolar.json'), null)];
    Object.assign(pacote, { v: 1, maquina: c.maquina, atualizado: new Date().toISOString(), qwen: q.dias, delegacoes: lerDelegacoes(), cota, dolar });
    gravarJson(meu, pacote);
    return { novas, qwen: q.novos };
  }, { esperaMs });
}
