// Liga e desliga os ganchos do Claude Code neste computador, sem mexer nos que ja existem.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { arq, CASA, config, gravar, gravarJson, lerJson, PASTA_CLAUDE, RAIZ, WINDOWS, zerarConfig } from './base.mjs';
import { Falha } from './qwen.mjs';

const SETTINGS = path.join(PASTA_CLAUDE, 'settings.json');
// reconhece pelo programa e pelo comando, porque a pasta pode ter outro nome (ex.: o ZIP do GitHub)
const MEU = /[\\/]scripts[\\/]+consumo(?:\.mjs)?"? (?:coletar|aviso|fecho)\b/;
const TAREFA = 'Consumo das IAs';

function comando(resto) {
  const barra = (p) => p.replace(/\\/g, '/');
  if (WINDOWS) return `"${barra(process.execPath)}" "${barra(path.join(RAIZ, 'scripts', 'consumo.mjs'))}" ${resto}`;
  const f = path.join(RAIZ, 'scripts', 'consumo');
  return `sh "${f.startsWith(CASA + '/') ? '$HOME' + f.slice(CASA.length) : f}" ${resto} 2>/dev/null || true`;
}

const GANCHOS = () => ({
  SessionStart: [{ type: 'command', command: comando('coletar --trocar --quieto'), async: true, timeout: 180 }],
  UserPromptSubmit: [{ type: 'command', command: comando('aviso'), timeout: 5 }],
  Stop: [{ type: 'command', command: comando('fecho'), timeout: 5 }, { type: 'command', command: comando('coletar --quieto'), async: true, timeout: 120 }],
});

export function semMeusGanchos(hooks = {}) {
  const r = {};
  for (const [ev, grupos] of Object.entries(hooks)) {
    const g = grupos.map((x) => ({ ...x, hooks: (x.hooks || []).filter((h) => !MEU.test(h.command || '')) })).filter((x) => x.hooks.length);
    if (g.length) r[ev] = g;
  }
  return r;
}

function mexerSettings(fn) {
  let txt = '{}', modo = 0o600;
  if (fs.existsSync(SETTINGS)) { txt = fs.readFileSync(SETTINGS, 'utf8'); modo = fs.statSync(SETTINGS).mode & 0o777; }
  let s; try { s = JSON.parse(txt.replace(/^\uFEFF/, '')); } catch { throw new Falha(`${SETTINGS} não é um JSON válido. Não mexi nele.`); }
  const copia = SETTINGS + '.antes-consumo-ias';
  if (!fs.existsSync(copia) && fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, copia);
  const novo = JSON.stringify(fn(s), null, 2) + '\n';
  if (novo !== txt) gravar(SETTINGS, novo, modo);
}

function powershell(script) {
  const enc = Buffer.from('$ErrorActionPreference="Stop";$ProgressPreference="SilentlyContinue";' + script, 'utf16le').toString('base64');
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc], { encoding: 'utf8', windowsHide: true, timeout: 60e3 });
}

export function instalar(op) {
  const c = lerJson(arq('config.json'), {});
  if (op.maquina) {
    if (!/^[a-z0-9-]{1,32}$/.test(op.maquina)) throw new Falha('--maquina: só letras minúsculas, números e hífen.');
    c.maquina = op.maquina;
  }
  c.maquina ??= config().maquina; c.fuso ??= config().fuso;
  if (op.fuso) c.fuso = op.fuso;
  if (op.qwen) { // local  |  ssh:nome-no-ssh-config[:windows]
    const [lig, host, so] = op.qwen.split(':');
    if (lig !== 'local' && !(lig === 'ssh' && /^[\w.@-]+$/.test(host || '') && !host.startsWith('-'))) throw new Falha('--qwen: use local ou ssh:maquina[:windows].');
    c.qwen = { ...(c.qwen || {}), ligacao: lig, ...(host ? { host, curl: so === 'windows' ? 'curl.exe' : 'curl' } : {}) };
  }
  if (op.modelo) c.qwen = { ...(c.qwen || {}), modelo: op.modelo };
  if (op.contexto) c.qwen = { ...(c.qwen || {}), contexto: Number(op.contexto) };
  if (op.trocar) c.trocar_com = op.trocar.map((t) => {
    const [host, so] = t.split(':');
    if (!/^[\w.@-]+$/.test(host) || host.startsWith('-')) throw new Falha('--trocar: use maquina[:windows].');
    return { host, sistema: so === 'windows' ? 'windows' : 'unix' };
  });
  if (op['claude-desde']) c.claude_desde = op['claude-desde'];
  if (op['qwen-desde']) c.qwen_desde = op['qwen-desde'];
  if (op.watts) c.placa_watts = Number(op.watts);
  if (op.tarifa) c.tarifa_kwh = Number(String(op.tarifa).replace(',', '.'));
  gravarJson(arq('config.json'), c); zerarConfig();

  mexerSettings((s) => {
    const hooks = semMeusGanchos(s.hooks);
    for (const [ev, lista] of Object.entries(GANCHOS())) hooks[ev] = [...(hooks[ev] || []), { hooks: lista }];
    return { ...s, hooks };
  });
  const r = [`Ganchos ligados em ${SETTINGS} (cópia anterior: settings.json.antes-consumo-ias).`, `Configuração em ${arq('config.json')}.`];

  if (op['tarefa-agendada']) {
    if (!WINDOWS) r.push('--tarefa-agendada só existe no Windows; aqui os ganchos bastam.');
    else {
      const q = (x) => x.replace(/'/g, "''");
      const monta = (login) => `$a=New-ScheduledTaskAction -Execute '${q(process.execPath)}' -Argument '"${q(path.join(RAIZ, 'scripts', 'consumo.mjs'))}" coletar --quieto';`
        + '$g=New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 30);$i=New-ScheduledTaskTrigger -AtLogOn;'
        + '$s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew;'
        + `$p=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType ${login} -RunLevel Limited;`
        + `Register-ScheduledTask -TaskName '${TAREFA}' -Action $a -Trigger $g,$i -Settings $s -Principal $p -Force | Out-Null`;
      let x = powershell(monta('S4U')); // S4U roda escondido, mas exige administrador
      if (x.status !== 0) x = powershell(monta('Interactive'));
      r.push(x.status === 0 ? `Tarefa agendada "${TAREFA}" criada (a cada 30 minutos).` : 'Não consegui criar a tarefa agendada: ' + x.stderr.trim().slice(0, 300));
    }
  }
  return r.join('\n');
}

export function desinstalar() {
  mexerSettings((s) => ({ ...s, hooks: semMeusGanchos(s.hooks) }));
  if (WINDOWS) powershell(`Unregister-ScheduledTask -TaskName '${TAREFA}' -Confirm:$false`);
  return `Ganchos desligados. Os números continuam em ${arq()}.`;
}
