// Troca os totais (so numeros) entre os computadores da mesma pessoa, por SSH.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { arq, config, comTrava, gravarJson, lerJson, RAIZ, resumoCurto } from './base.mjs';
import { rodar } from './qwen.mjs';

const MARCA = 'CONSUMO-IAS:';
const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5'];
const LOCAL = { windows: '%USERPROFILE%\\.claude\\skills\\consumo-ias\\scripts\\consumo.mjs', unix: '~/.claude/skills/consumo-ias/scripts/consumo' };
const comandoDe = (p) => p.comando || (p.sistema === 'windows' ? `node "${LOCAL.windows}"` : `sh ${LOCAL.unix}`);

export function lerPacotes() {
  let nomes; try { nomes = fs.readdirSync(arq('dados')); } catch { return []; }
  return nomes.filter((n) => /^[a-z0-9-]{1,32}\.json$/.test(n)).map((n) => lerJson(arq('dados', n), null)).filter((p) => p?.maquina);
}

export function receber(pacotes) {
  let novos = 0;
  for (const p of Array.isArray(pacotes) ? pacotes : []) {
    if (!p || p.v !== 1 || !/^[a-z0-9-]{1,32}$/.test(p.maquina) || p.maquina === config().maquina) continue;
    const f = arq('dados', p.maquina + '.json'), meu = lerJson(f, null);
    if (meu && meu.atualizado >= p.atualizado) continue;
    gravarJson(f, p); novos++;
  }
  return novos;
}

export const envelope = () => MARCA + JSON.stringify(lerPacotes());
export function abrirEnvelope(txt) {
  const i = txt.indexOf(MARCA);
  if (i < 0) return null;
  try { return JSON.parse(txt.slice(i + MARCA.length)); } catch { return null; }
}

export async function trocar({ minutos = 0 } = {}) {
  const lista = config().trocar_com || [];
  if (!lista.length) return [];
  return (await comTrava('troca', async () => {
    const est = lerJson(arq('troca.json'), {});
    const r = await Promise.all(lista.map(async (p) => {
      const e = (est[p.host] ??= {});
      if (minutos && Date.now() - Date.parse(e.tentado || 0) < minutos * 60e3) return { host: p.host, pulou: true };
      e.tentado = new Date().toISOString();
      const x = await rodar('ssh', [...SSH, p.host, comandoDe(p) + ' responder'], envelope(), 60);
      const pacotes = x.rc === 0 ? abrirEnvelope(x.saida) : null;
      if (!pacotes) { e.erro = (x.erro.trim().split('\n').pop() || 'sem resposta').slice(0, 160); return { host: p.host, erro: e.erro }; }
      e.ok = e.tentado; delete e.erro;
      return { host: p.host, novos: receber(pacotes) };
    }));
    gravarJson(arq('troca.json'), est);
    return r;
  }, { esperaMs: minutos ? 0 : 8000, velhaMs: 2 * 60e3 })) || [];
}

// Impressao digital do programa instalado, para comparar computadores.
export function versao() {
  const fs1 = ['SKILL.md', 'references/precos.json', 'scripts/consumo', 'scripts/consumo.mjs', ...fs.readdirSync(path.join(RAIZ, 'scripts', 'lib')).sort().map((n) => 'scripts/lib/' + n)];
  return resumoCurto(fs1.map((n) => n + '\n' + fs.readFileSync(path.join(RAIZ, n), 'utf8')).join('\n'), 8);
}

// Copia o programa desta maquina para as outras (sem dados nem configuracao).
export function distribuir() {
  const pai = path.dirname(RAIZ), nome = path.basename(RAIZ);
  if (nome !== 'consumo-ias') return ['A pasta da skill precisa se chamar consumo-ias.'];
  const pac = spawnSync('tar', ['-czf', '-', '--exclude=.git', '-C', pai, nome], { maxBuffer: 64e6 });
  if (pac.status !== 0) return ['Não consegui empacotar: ' + pac.stderr];
  return (config().trocar_com || []).map((p) => {
    const cmd = p.sistema === 'windows'
      ? '(if not exist "%USERPROFILE%\\.claude\\skills" mkdir "%USERPROFILE%\\.claude\\skills") & tar -xzf - -C "%USERPROFILE%\\.claude\\skills"'
      : 'mkdir -p ~/.claude/skills && tar -xzf - -C ~/.claude/skills';
    const r = spawnSync('ssh', [...SSH, p.host, cmd], { input: pac.stdout, timeout: 60e3 });
    if (r.status !== 0) return `${p.host}: falhou: ${String(r.stderr).trim().split('\n').pop()}`;
    // so diz que deu certo se o outro lado tiver exatamente o mesmo programa
    const v = spawnSync('ssh', [...SSH, p.host, comandoDe(p) + ' versao'], { encoding: 'utf8', timeout: 30e3 });
    return `${p.host}: ${v.stdout?.trim() === versao() ? 'atualizado e conferido (' + versao() + ')' : 'copiei, mas a conferência falhou'}`;
  });
}
