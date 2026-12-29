// Pastas, configuracao, leitura e gravacao segura, datas e formatos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CASA = os.homedir();
export const WINDOWS = process.platform === 'win32';
export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PASTA_CLAUDE = process.env.CLAUDE_CONFIG_DIR || path.join(CASA, '.claude');
export const ESTADO = process.env.CONSUMO_IAS_ESTADO || path.join(PASTA_CLAUDE, 'state', 'consumo-ias');
export const arq = (...p) => path.join(ESTADO, ...p);

export function lerJson(caminho, padrao) {
  try { return JSON.parse(fs.readFileSync(caminho, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT' && e instanceof SyntaxError) {
      // arquivo estragado: guarda uma copia em vez de apagar o historico em silencio
      try { fs.copyFileSync(caminho, caminho + '.estragado'); } catch { /* sem copia */ }
    }
    return padrao;
  }
}

export function gravar(caminho, texto, modo) {
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  const tmp = `${caminho}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, texto, modo ? { mode: modo } : undefined);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, caminho); return; }
    catch (e) { // no Windows o destino pode estar aberto por um instante
      if (i >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      esperar(60);
    }
  }
}
export const gravarJson = (caminho, obj) => gravar(caminho, JSON.stringify(obj));

export const esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const PADRAO = {
  maquina: os.hostname().toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 32) || 'maquina',
  fuso: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  qwen: { ligacao: 'local', modelo: 'qwen3.5', contexto: 16384 },
  trocar_com: [],          // [{ host, comando }]
  caracteres_por_token_claude: 2.3,
  caracteres_por_token_qwen: 3.2,
  placa_watts: 200,
  tarifa_kwh: 1.0,         // em reais; suposicao, ajuste pela sua conta de luz
};

let _config;
export function config() {
  if (!_config) {
    const c = lerJson(arq('config.json'), {});
    _config = { ...PADRAO, ...c, qwen: { ...PADRAO.qwen, ...(c.qwen || {}) } };
  }
  return _config;
}
export const zerarConfig = () => { _config = undefined; };

// Trava entre sessoes abertas ao mesmo tempo. Guarda o numero do processo dono: quando uma sessao
// fecha, o Claude Code encerra a coleta no meio, e a trava orfa precisa ser liberada na hora.
function orfa(t, velhaMs) {
  try {
    const idade = Date.now() - fs.statSync(t).mtimeMs, pid = Number(fs.readFileSync(t, 'utf8'));
    if (idade > velhaMs) return true;
    if (!pid) return idade > 3000;        // ainda sendo escrita
    try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
  } catch { return false; }               // sumiu ou esta sendo trocada: tenta de novo
}

export function comTrava(nome, fn, { esperaMs = 0, velhaMs = 5 * 60e3 } = {}) {
  const t = arq(`${nome}.trava`);
  fs.mkdirSync(ESTADO, { recursive: true });
  const fim = Date.now() + esperaMs;
  for (let livrou = false; ;) {
    try { fs.writeFileSync(t, String(process.pid), { flag: 'wx' }); break; }
    catch (e) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(e.code)) throw e;
      if (!livrou && orfa(t, velhaMs)) { livrou = true; fs.rmSync(t, { force: true }); continue; }
      if (Date.now() >= fim) return undefined;
      esperar(100);
    }
  }
  const soltar = () => fs.rmSync(t, { force: true });
  let r;
  try { r = fn(); } catch (e) { soltar(); throw e; }
  if (r && typeof r.then === 'function') return r.finally(soltar);
  soltar();
  return r;
}

const cacheDia = new Map();
let fmt;
export function diaDe(ts) { // dia local (AAAA-MM-DD) de uma data ISO, com cache a cada 10 minutos
  const chave = ts.slice(0, 15);
  let d = cacheDia.get(chave);
  if (!d) {
    fmt ??= new Intl.DateTimeFormat('en-CA', { timeZone: config().fuso, year: 'numeric', month: '2-digit', day: '2-digit' });
    d = fmt.format(new Date(ts));
    cacheDia.set(chave, d);
  }
  return d;
}
export const hoje = () => diaDe(new Date().toISOString());
export function somarDias(dia, n) {
  const d = new Date(dia + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const resumoCurto = (txt, n = 12) => crypto.createHash('sha1').update(txt).digest('base64url').slice(0, n);

const nf = (min, max) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });
const N0 = nf(0, 0), N1 = nf(1, 1), N2 = nf(2, 2);
export function tok(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return N2.format(n / 1e9) + ' bi';
  if (a >= 1e6) return N1.format(n / 1e6) + ' mi';
  if (a >= 1e4) return N0.format(n / 1e3) + ' mil';
  return N0.format(n);
}
export const num = (n) => N0.format(n);
export const num1 = (n) => N1.format(n);
const dinheiro = (sigla) => (n) => {
  const a = Math.abs(n);
  return a > 0 && a < 0.005 ? `menos de ${sigla} 0,01` : (n < 0 ? '-' : '') + `${sigla} ` + N2.format(a);
};
export const usd = dinheiro('US$'), brl = dinheiro('R$');
export function haQuanto(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  if (!(m >= 0)) return 'agora';
  if (m < 2) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 48 * 60) return `há ${Math.round(m / 60)} h`;
  return `há ${Math.round(m / 1440)} dias`;
}
