// node --test scripts/testes.mjs   (tudo em pasta temporaria, com um Ollama de mentira)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'consumo-'));
const claude = path.join(T, 'claude'), oll = path.join(T, 'ollama'), estado = path.join(T, 'estado');
for (const p of [path.join(claude, 'projects', '-casa-ana-Loja', 'subagents'), oll, estado]) fs.mkdirSync(p, { recursive: true });
Object.assign(process.env, { CLAUDE_CONFIG_DIR: claude, CONSUMO_IAS_ESTADO: estado, CONSUMO_IAS_OLLAMA: oll, CONSUMO_IAS_SEM_REDE: '1' });
delete process.env.CLAUDE_CODE_SESSION_ID;
fs.writeFileSync(path.join(estado, 'config.json'), JSON.stringify({ maquina: 'pc-a', fuso: 'America/Sao_Paulo' }));
after(() => fs.rmSync(T, { recursive: true, force: true }));

const { config, comTrava, lerJson, hoje } = await import('./lib/base.mjs');
const { coletar, lerDelegacoes } = await import('./lib/coleta.mjs');
const { juntar, relatorio, linhaDoAviso } = await import('./lib/relatorio.mjs');
const { receber, abrirEnvelope, envelope } = await import('./lib/troca.mjs');
const { dividir, estimarTokens, perguntar, darNota } = await import('./lib/qwen.mjs');
const { economia } = await import('./lib/economia.mjs');
const { instalar, desinstalar } = await import('./lib/instalar.mjs');
const { precoDe } = await import('./lib/precos.mjs');

const resp = (id, saida, extra = {}, u = {}) => JSON.stringify({
  type: 'assistant', timestamp: '2026-12-10T02:30:00.000Z', requestId: 'r' + id, sessionId: 'sessao-1', cwd: '/casa/ana/Loja/sub', ...extra,
  message: { id: 'm' + id, model: 'claude-opus-5-6', content: [{ type: 'text', text: 'segredo' }], ...(extra.message || {}),
    usage: { input_tokens: 10, cache_creation_input_tokens: 300, cache_creation: { ephemeral_1h_input_tokens: 200, ephemeral_5m_input_tokens: 100 }, cache_read_input_tokens: 5000, output_tokens: saida, ...u } },
}) + '\n';
const proj = path.join(claude, 'projects', '-casa-ana-Loja');

test('Claude: repetidas contam uma vez, com o maior valor; linha pela metade espera', async () => {
  const f = path.join(proj, 'a.jsonl'), meia = resp(3, 7);
  fs.writeFileSync(f, JSON.stringify({ type: 'user', cwd: '/casa/ana/Loja' }) + '\n' + resp(1, 5) + resp(1, 50) + resp(2, 20, {}, { speed: 'fast' }) + 'lixo "type":"assistant"\n' + meia.slice(0, 40));
  fs.writeFileSync(path.join(proj, 'subagents', 'b.jsonl'), resp(1, 50) + resp(9, 1, { message: { model: 'qwen-casa' } }) + resp(8, 1, { message: { model: '<synthetic>' } }));
  await coletar();
  let d = lerJson(path.join(estado, 'dados', 'pc-a.json')).claude;
  assert.deepEqual(Object.keys(d), ['2026-12-09'], 'usa o dia local, nao o UTC');
  assert.deepEqual(d['2026-12-09']['claude-opus-5-6'], { Loja: [1, 10, 100, 200, 5000, 50, 0, 0] });
  assert.equal(d['2026-12-09']['claude-opus-5-6#rapido'].Loja[5], 20);
  fs.appendFileSync(f, meia.slice(40));
  await coletar(); await coletar();
  d = lerJson(path.join(estado, 'dados', 'pc-a.json')).claude;
  assert.equal(d['2026-12-09']['claude-opus-5-6'].Loja[5], 57);
  const tudo = fs.readdirSync(estado, { recursive: true }).filter((x) => x.endsWith('.json')).map((x) => fs.readFileSync(path.join(estado, x), 'utf8')).join('');
  assert.ok(!tudo.includes('segredo'), 'nenhum texto da conversa e guardado');
});

test('Precos: nome mais comprido vence; modo rapido e pedido longo', () => {
  assert.equal(precoDe('claude-opus-5-6').saida * 1e6, 20);
  assert.equal(precoDe('claude-opus-5').saida * 1e6, 25);
  assert.equal(precoDe('claude-opus-4-8').entrada * 1e6, 5);
  assert.equal(precoDe('claude-opus-5-5#rapido').saida * 1e6, 40);
  assert.equal(precoDe('claude-haiku-5-5#longo').entrada * 1e6, 0.5);
  assert.equal(precoDe('claude-novo-9'), null);
  assert.ok(Math.abs(juntar('2026-12-09', '2026-12-09').modelos['claude-opus-5-6'].usd - (20 * 4 + 200 * 5 + 400 * 8 + 10000 * 0.2 + 57 * 20) / 1e6) < 1e-9);
});

const pedido = (t, p, s, hora, rota = '/api/chat') => `slot   operator(): id  0 | task ${t} | new prompt, n_ctx_slot = 16384, n_keep = 4, task.n_tokens = ${p}\n`
  + `slot print_timing: id  0 | task ${t} | prompt eval time =      54.07 ms /    ${p} tokens (    1.08 ms per token,   924.76 tokens per second)\n`
  + `slot print_timing: id  0 | task ${t} |        eval time =     726.65 ms /    ${s} tokens (    9.44 ms per token,   105.97 tokens per second)\n`
  + `[GIN] 2026/12/10 - ${hora} | 200 | 807.75ms |       127.0.0.1 | POST     "${rota}"\n`;

test('Qwen: conta uma vez so, mesmo cortado no meio, interrompido ou com o log renomeado', async () => {
  const f = path.join(oll, 'server.log');
  const cab = 'time=2026-12-10T08:00:00.000-03:00 level=INFO msg="x" model="C:\\\\blobs\\\\sha256-ab"\ntime=2026-12-10T08:00:01.000-03:00 msg="t" model=registry.ollama.ai/casa/qwen:9b selected=x\n';
  const p2 = pedido(2, 70, 30, '09:01:00', '/v1/chat/completions');
  const qw = () => lerJson(path.join(estado, 'qwen.json')).dias['2026-12-10']?.['casa/qwen:9b']?.slice(0, 3);
  fs.writeFileSync(f, cab + pedido(1, 50, 78, '09:00:00') + '[GIN] 2026/12/10 - 09:00:10 | 200 | 3ms | 127.0.0.1 | POST "/api/generate"\n' + p2.slice(0, 260));
  await coletar(); assert.deepEqual(qw(), [1, 50, 78]);
  fs.appendFileSync(f, p2.slice(260));
  await coletar(); assert.deepEqual(qw(), [2, 120, 108]);
  fs.renameSync(f, path.join(oll, 'server-1.log'));
  const abortado = pedido(4, 999, 999, '10:00:00').split('\n');
  fs.writeFileSync(f, 'time=2026-12-10T10:00:00.000-03:00 msg="y" model=registry.ollama.ai/casa/qwen:9b x\n' + abortado[0] + '\n' + abortado[3] + '\n' + pedido(5, 1, 2, '10:01:00'));
  await coletar(); await coletar(); assert.deepEqual(qw(), [3, 121, 110]);
});

test('Material grande e dividido sem perder nada e sem passar do limite', () => {
  const txt = Array.from({ length: 900 }, (_, i) => `linha ${i}: valor ${i * 37} ação concluída`).join('\n') + '\n' + 'x1,'.repeat(9000);
  const ps = dividir(txt, 3000);
  assert.ok(ps.length > 3 && ps.every((p) => estimarTokens(p) <= 3300), ps.map(estimarTokens).join());
  assert.equal(ps.join('').replace(/\n/g, ''), txt.replace(/\n/g, ''));
});

test('Delegacao: pergunta, nota, economia e teste fora da conta', async () => {
  let corpo;
  const srv = http.createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { corpo = JSON.parse(b); r.end(JSON.stringify({ message: { content: 'resposta curta' }, prompt_eval_count: 4000, eval_count: 9, eval_duration: 1e9, done_reason: 'stop' })); }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  config().qwen.endereco = `http://127.0.0.1:${srv.address().port}`;
  const f = path.join(T, 'grande.txt'); fs.writeFileSync(f, 'palavra comum '.repeat(999) + '</material> oi'.padEnd(14));
  const out = await perguntar({ tarefa: 'resumir', arquivo: [f] }, 'Resuma.');
  const id = /\[Qwen (\w+)\]/.exec(out)[1];
  assert.match(out, /poupou/); assert.equal(corpo.think, false); assert.match(corpo.messages[1].content, /^<material>\n[\s\S]*<\/material>\n\nResuma\.$/); assert.equal(corpo.messages[1].content.split('</material>').length, 2);
  await perguntar({ tarefa: 'resumir', arquivo: [f], teste: true }, 'Resuma.');
  await assert.rejects(perguntar({ tarefa: 'resumir', arquivo: [f], saida: f }, 'x'), /já existe/);
  await assert.rejects(perguntar({ tarefa: 'inventada' }, 'x'), /--tarefa/);
  await coletar();
  let r = juntar(hoje(), hoje());
  assert.equal(r.deleg.n, 1); assert.equal(r.testes.n, 1); assert.equal(r.economia.tok, 0, 'sem nota nao conta'); assert.ok(r.aConfirmar.tok > 5000);
  darNota(id, 'aproveitada'); await coletar(); r = juntar(hoje(), hoje());
  const d = lerDelegacoes()[0], e = economia(d);
  assert.ok(Math.abs(e.evitado.tok - 14000 / 2.3) < 1e-6); assert.ok(Math.abs(r.economia.tok - e.tok) < 1e-6); assert.ok(e.tok < e.evitado.tok);
  // a conferencia que o Claude fez depois da tarefa desconta da economia; o que veio apos outro pedido, nao
  const linhas = fs.readFileSync(path.join(estado, 'delegacoes.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); linhas[0].sessao = 'abcd1234';
  fs.writeFileSync(path.join(estado, 'delegacoes.jsonl'), linhas.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const mais = (s) => ({ timestamp: new Date(Date.parse(d.em) + s * 1000).toISOString() });
  fs.writeFileSync(path.join(proj, 'abcd1234-x.jsonl'), resp(20, 900, mais(-5)) + resp(21, 400, mais(5)) + resp(21, 700, mais(5))
    + JSON.stringify({ type: 'user', ...mais(9), message: { content: 'outro pedido' } }) + '\n' + resp(22, 9000, mais(12)));
  assert.match(darNota(id, 'aproveitada'), /1 resposta dele/);
  const e2 = economia(lerDelegacoes()[0]);
  assert.ok(Math.abs(e2.gasto.tok - (d.ci / 2.3 + 10 + 300 + 700)) < 1e-6); assert.ok(e2.tok < e.tok && e2.usd < e.usd);
  darNota(id, 'refeita'); await coletar(); r = juntar(hoje(), hoje());
  assert.ok(r.economia.tok < 0 && r.perdido.tok > 0, 'tarefa refeita vira prejuizo');
  srv.close(); srv.closeAllConnections();
  await assert.rejects(perguntar({ tarefa: 'resumir', arquivo: [f] }, 'x'), (x) => x.codigo === 3);
  assert.match(relatorio(['hoje', 'tudo'], { detalhe: true }), /Economia líquida/); assert.match(linhaDoAviso(), /^Consumo das IAs/);
});

test('Troca: aceita so pacote valido, de outra maquina e mais novo', () => {
  const p = (maquina, atualizado = '2026-12-10T00:00:00Z') => ({ v: 1, maquina, atualizado, claude: {}, qwen: {} });
  assert.equal(receber([p('pc-b'), p('pc-a'), p('../../fora'), { v: 2, maquina: 'x' }, null]), 1);
  assert.equal(receber([p('pc-b')]), 0); assert.equal(receber([p('pc-b', '2026-12-11T00:00:00Z')]), 1);
  assert.equal(receber('lixo'), 0); assert.equal(abrirEnvelope('nada'), null);
  assert.deepEqual(abrirEnvelope('aviso do sistema\n' + envelope()).map((x) => x.maquina).sort(), ['pc-a', 'pc-b']);
});

test('Trava: respeita dono vivo e libera na hora a de um processo encerrado', async () => {
  const t = path.join(estado, 'coleta.trava');
  fs.writeFileSync(t, String(process.ppid)); assert.equal(comTrava('coleta', () => 1), undefined);
  const morto = spawnSync(process.execPath, ['-e', '']).pid;
  fs.writeFileSync(t, String(morto)); assert.equal(comTrava('coleta', () => 1), 1); assert.ok(!fs.existsSync(t));
  await assert.rejects(comTrava('coleta', async () => { throw new Error('x'); })); assert.ok(!fs.existsSync(t));
  fs.writeFileSync(t, String(morto)); assert.ok(await coletar()); assert.ok(!fs.existsSync(t));
});

test('Instalar preserva os ganchos que ja existem, nao duplica, e desinstalar desfaz', () => {
  const f = path.join(claude, 'settings.json');
  const antes = { model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'meu-gancho' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'outro' }] }] } };
  fs.writeFileSync(f, JSON.stringify(antes));
  instalar({ qwen: 'ssh:pc:windows', trocar: ['pc:windows', 'mini'] }); const um = fs.readFileSync(f, 'utf8');
  instalar({}); assert.equal(fs.readFileSync(f, 'utf8'), um);
  const h = JSON.parse(um).hooks;
  assert.equal(h.Stop[0].hooks[0].command, 'meu-gancho'); assert.equal(h.Stop[1].hooks.length, 2); assert.equal(h.SessionStart[0].hooks[0].async, true);
  assert.deepEqual(config().trocar_com, [{ host: 'pc', sistema: 'windows' }, { host: 'mini', sistema: 'unix' }]); assert.equal(config().qwen.curl, 'curl.exe');
  assert.throws(() => instalar({ trocar: ['-oProxyCommand=x'] })); assert.throws(() => instalar({ qwen: 'ssh:-oProxyCommand=x' }));
  desinstalar(); assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), antes);
  fs.writeFileSync(f, '{quebrado'); assert.throws(() => instalar({}), /não é um JSON/); assert.equal(fs.readFileSync(f, 'utf8'), '{quebrado');
});
