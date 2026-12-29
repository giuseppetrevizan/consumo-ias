#!/usr/bin/env node
// Comparativo de consumo entre o Claude Code e um modelo local (Qwen no Ollama). Sem dependencias.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { arq, comTrava, diaDe, gravarJson, hoje, lerJson, num, tok, usd } from './lib/base.mjs';
import { coletar } from './lib/coleta.mjs';
import { abrirEnvelope, distribuir, envelope, receber, trocar, versao } from './lib/troca.mjs';
import { darNota, Falha, perguntar } from './lib/qwen.mjs';
import { daSessao, juntar, linhaDoAviso, periodo, relatorio, relatorioDaSessao } from './lib/relatorio.mjs';
import { desinstalar, instalar } from './lib/instalar.mjs';

const AJUDA = `consumo relatorio [hoje|ontem|semana|mes|tudo|sessao|AAAA-MM-DD ...] [--detalhe] [--json] [--sem-trocar]
consumo perguntar --tarefa resumir|extrair|classificar|rascunhar|traduzir|outra [--arquivo F]... [--saida F] [--max N] [--pensar] [--json] [--teste] "pedido"
consumo nota ID aproveitada|refeita
consumo coletar [--trocar]          consumo distribuir
consumo instalar [--maquina NOME] [--qwen local|ssh:HOST[:windows]] [--modelo M] [--trocar HOST[:windows]]... [--tarefa-agendada]
                 [--claude-desde AAAA-MM-DD] [--qwen-desde AAAA-MM-DDTHH:MM:SS] [--watts N] [--tarifa N] [--fuso F]
consumo desinstalar`;

const texto = { type: 'string' }, liga = { type: 'boolean' }, lista = { type: 'string', multiple: true };
const OPCOES = {
  relatorio: { detalhe: liga, json: liga, 'sem-trocar': liga },
  perguntar: { tarefa: texto, arquivo: lista, saida: texto, substituir: liga, max: texto, pensar: liga, json: liga, teste: liga, longo: liga },
  nota: {}, coletar: { trocar: liga, quieto: liga }, responder: {}, distribuir: {}, versao: {}, aviso: {}, fecho: {}, desinstalar: {},
  instalar: { maquina: texto, qwen: texto, modelo: texto, contexto: texto, trocar: lista, 'tarefa-agendada': liga, 'claude-desde': texto, 'qwen-desde': texto, watts: texto, tarifa: texto, fuso: texto },
};

const lerEntrada = () => { if (process.stdin.isTTY) return ''; try { return fs.readFileSync(0, 'utf8'); } catch { return ''; } };
const doGancho = () => { try { return JSON.parse(lerEntrada() || '{}'); } catch { return {}; } };
const mostrar = (msg) => { if (msg) process.stdout.write(JSON.stringify({ systemMessage: msg })); };

function visto(chave, sessao) { // guarda por sessao quando foi o ultimo aviso
  return comTrava('avisos', () => {
    const e = lerJson(arq('avisos.json'), {}), k = chave + ':' + sessao;
    e[k] = new Date().toISOString();
    gravarJson(arq('avisos.json'), Object.fromEntries(Object.entries(e).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 100)));
  }, { esperaMs: 500, velhaMs: 10e3 });
}

const COMANDOS = {
  async relatorio(op, pos) {
    if (pos[0] === 'sessao') {
      if (!process.env.CLAUDE_CODE_SESSION_ID) throw new Falha('Só dentro de uma sessão do Claude Code.');
      await coletar({ esperaMs: 20e3 });
      return relatorioDaSessao(process.env.CLAUDE_CODE_SESSION_ID);
    }
    const nomes = pos.length ? pos : ['hoje', 'semana', 'mes'];
    for (const n of nomes) if (!periodo(n)) throw new Falha(`Período desconhecido: ${n}.`);
    await coletar({ esperaMs: 20e3 });
    if (!op['sem-trocar']) await trocar();
    if (op.json) return JSON.stringify(nomes.map((n) => { const x = juntar(...periodo(n).slice(0, 2)); return { periodo: n, ...x, semPreco: [...x.semPreco] }; }), null, 1);
    return relatorio(nomes, op);
  },
  async perguntar(op, pos) {
    // Sem --arquivo, o material vem do que for encanado: comando | consumo perguntar ...
    const encanado = !op.arquivo && !process.stdin.isTTY ? lerEntrada() : '';
    return perguntar(op, pos.join(' ').trim(), encanado);
  },
  nota: (_, [id, nota]) => darNota(id, nota),
  async coletar(op) {
    const r = await coletar({ esperaMs: op.quieto ? 0 : 20e3 });
    const t = op.trocar ? await trocar({ minutos: op.quieto ? 20 : 0 }) : [];
    if (op.quieto) return '';
    return (r ? `${num(r.novas)} respostas novas do Claude, ${num(r.qwen)} usos novos do Qwen.` : 'Outra coleta em andamento.')
      + t.map((x) => `\n${x.host}: ${x.erro ? 'sem contato (' + x.erro + ')' : x.novos + ' pacote(s) novo(s)'}`).join('');
  },
  async responder() { // chamado por SSH pelo outro computador
    receber(abrirEnvelope(lerEntrada()));
    await coletar({ esperaMs: 20e3 });
    return envelope();
  },
  versao: () => versao(),
  distribuir: () => distribuir().join('\n') || 'Nenhum computador em trocar_com.',
  aviso() { // uma vez por dia em cada sessao, junto do primeiro pedido
    const s = doGancho().session_id;
    if (!s || diaDe(lerJson(arq('avisos.json'), {})['inicio:' + s] || '2000-01-01T00:00:00Z') === hoje()) return;
    visto('inicio', s); mostrar(linhaDoAviso());
  },
  fecho() { // no fim da resposta, so quando o Qwen trabalhou nela
    const s = doGancho().session_id;
    if (!s || !fs.existsSync(arq('delegacoes.jsonl'))) return;
    const antes = lerJson(arq('avisos.json'), {})['fecho:' + s] || '';
    if (fs.statSync(arq('delegacoes.jsonl')).mtime.toISOString() <= antes) return;
    const r = daSessao(s, antes);
    visto('fecho', s);
    if (!r.deleg.n) return;
    const e = r.economia, a = r.aConfirmar;
    mostrar(`Qwen: ${r.deleg.n} tarefa(s) nesta resposta, ${tok(r.deleg.tok)} tokens no PC. Economia: ${tok(e.tok)} tokens do Claude (${usd(e.usd)} na API)`
      + (r.deleg.semNota ? `, mais ${tok(a.tok)} a confirmar.` : '.'));
  },
  instalar: (op) => instalar(op), desinstalar: () => desinstalar(),
};

const [cmd, ...resto] = process.argv.slice(2);
const gancho = ['aviso', 'fecho'].includes(cmd) || resto.includes('--quieto');
try {
  if (!COMANDOS[cmd]) { console.log(AJUDA); process.exitCode = cmd && cmd !== 'ajuda' ? 2 : 0; }
  else {
    const { values, positionals } = parseArgs({ args: resto, options: OPCOES[cmd], allowPositionals: true });
    const r = await COMANDOS[cmd](values, positionals);
    if (r) process.stdout.write(r + '\n');
  }
} catch (e) {
  if (gancho) { // um erro aqui nunca pode atrapalhar a conversa
    try { fs.mkdirSync(arq(), { recursive: true }); fs.writeFileSync(arq('ultimo-erro.txt'), `${new Date().toISOString()} ${cmd}\n${e.stack}\n`); } catch { /* sem disco */ }
  } else { console.error(e instanceof Falha || e.code?.startsWith('ERR_PARSE') ? e.message : e.stack); process.exitCode = e.codigo || 1; }
}
