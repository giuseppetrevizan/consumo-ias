// Junta os numeros de todos os computadores e monta os resumos.
import { arq, brl, config, haQuanto, hoje, lerJson, num, num1, somarDias, tok, usd, diaDe } from './base.mjs';
import { custo, precoDe, precos } from './precos.mjs';
import { economia } from './economia.mjs';
import { lerPacotes } from './troca.mjs';
import { lerDelegacoes } from './coleta.mjs';

const zeroClaude = () => ({ n: 0, novos: 0, lido: 0, saida: 0, racioc: 0, usd: 0 });
function somaClaude(alvo, modelo, s) {
  alvo.n += s[0]; alvo.novos += s[1] + s[2] + s[3] + s[5]; alvo.lido += s[4]; alvo.saida += s[5]; alvo.racioc += s[6] || 0;
  alvo.usd += custo(modelo, s) || 0;
}

export function juntar(de, ate, pacotes = lerPacotes()) {
  const dentro = (d) => d >= de && d <= ate;
  const r = { de, ate, claude: zeroClaude(), modelos: {}, projetos: {}, maquinas: {}, semPreco: new Set(), qwen: { n: 0, lidos: 0, escritos: 0, ms: 0, msEscrita: 0 },
    deleg: { n: 0, tok: 0, aproveitadas: 0, refeitas: 0, semNota: 0 }, testes: { n: 0, tok: 0 }, tarefas: {},
    economia: { tok: 0, usd: 0 }, aConfirmar: { tok: 0, usd: 0 }, perdido: { tok: 0, usd: 0 } };
  for (const p of pacotes) {
    const maq = (r.maquinas[p.maquina] ??= { ...zeroClaude(), qwen: 0 });
    for (const [dia, ms] of Object.entries(p.claude || {})) {
      if (!dentro(dia)) continue;
      for (const [modelo, projetos] of Object.entries(ms)) {
        if (!precoDe(modelo)) r.semPreco.add(modelo.split('#')[0]);
        for (const [proj, s] of Object.entries(projetos)) {
          for (const alvo of [r.claude, maq, (r.modelos[modelo] ??= zeroClaude()), (r.projetos[proj] ??= zeroClaude())]) somaClaude(alvo, modelo, s);
        }
      }
    }
    for (const [dia, ms] of Object.entries(p.qwen || {})) {
      if (!dentro(dia)) continue;
      for (const s of Object.values(ms)) {
        r.qwen.n += s[0]; r.qwen.lidos += s[1]; r.qwen.escritos += s[2]; r.qwen.ms += s[3] + s[4]; r.qwen.msEscrita += s[4]; maq.qwen += s[1] + s[2];
      }
    }
    for (const d of p.delegacoes || []) if (dentro(d.dia)) somaDelegacao(r, d);
  }
  const q = r.qwen;
  q.total = Math.max(q.lidos + q.escritos, r.deleg.tok + r.testes.tok); // o log do PC pode ainda nao ter chegado
  q.direto = q.total - r.deleg.tok - r.testes.tok;
  return r;
}

export function somaDelegacao(r, d) {
  if (d.teste) { r.testes.n++; r.testes.tok += d.tp + d.ts; return; }
  r.deleg.n++; r.deleg.tok += d.tp + d.ts;
  const e = economia(d), t = (r.tarefas[d.tarefa] ??= { n: 0, refeitas: 0, tok: 0, usd: 0 });
  t.n++;
  if (d.nota === 'aproveitada') { r.deleg.aproveitadas++; r.economia.tok += e.tok; r.economia.usd += e.usd; t.tok += e.tok; t.usd += e.usd; }
  else if (d.nota === 'refeita') { // o que se gastou para pedir desconta da economia
    r.deleg.refeitas++; t.refeitas++; r.economia.tok += e.tok; r.economia.usd += e.usd; r.perdido.tok -= e.tok; r.perdido.usd -= e.usd; t.tok += e.tok; t.usd += e.usd;
  } else { r.deleg.semNota++; r.aConfirmar.tok += e.tok; r.aConfirmar.usd += e.usd; }
}

const maisNovo = (ps, campo, quando) => ps.map((p) => p[campo]).filter(Boolean).sort((a, b) => String(quando(b)).localeCompare(String(quando(a))))[0];
export const cotaAtual = (ps) => maisNovo(ps, 'cota', (c) => c.em);
export const dolarAtual = (ps) => maisNovo(ps, 'dolar', (d) => d.visto)?.valor;

// Quanto vale, em US$ de API, 1% da cota da semana. So uma estimativa: a regra da cota nao e publica.
function usdPorCento(ps, cota) {
  if (!cota?.semana_renova || cota.semana < 5 || Date.parse(cota.semana_renova) < Date.now()) return null;
  const ini = diaDe(new Date(Date.parse(cota.semana_renova) - 7 * 864e5).toISOString());
  const v = juntar(ini, hoje(), ps).claude.usd;
  return v > 0 ? v / cota.semana : null;
}

const vaiAcabar = (c) => c?.semana_acaba && c.semana_acaba < c.semana_renova && Date.parse(c.semana_acaba) > Date.now();
const pct = (x) => num1(x) + '%';
const quando = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: config().fuso, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

export function periodo(nome) {
  const h = hoje();
  switch (nome) {
    case 'hoje': return [h, h, 'Hoje'];
    case 'ontem': return [somarDias(h, -1), somarDias(h, -1), 'Ontem'];
    case 'semana': return [somarDias(h, -6), h, '7 dias'];
    case 'mes': return [h.slice(0, 8) + '01', h, 'Mês'];
    case 'tudo': return ['0000', '9999', 'Tudo'];
    default: return /^\d{4}-\d\d-\d\d$/.test(nome) ? [nome, nome, nome.split('-').reverse().join('/')] : null;
  }
}

const tabelaMd = (cab, linhas) => ['| ' + cab.join(' | ') + ' |', '|' + cab.map((_, i) => (i ? '---:' : '---')).join('|') + '|', ...linhas.map((l) => '| ' + l.join(' | ') + ' |')].join('\n');

export function relatorio(nomes, { detalhe } = {}) {
  const ps = lerPacotes(), c = config();
  if (!ps.length) return 'Ainda não há dados. Rode: consumo coletar';
  const cols = nomes.map((n) => { const [de, ate, titulo] = periodo(n); return { titulo, ...juntar(de, ate, ps) }; });
  const dolar = dolarAtual(ps), cota = cotaAtual(ps), porCento = usdPorCento(ps, cota);
  const valor = (v) => usd(v) + (dolar ? ` (${brl(v * dolar)})` : '');
  const linha = (nome, fn) => [nome, ...cols.map(fn)];
  const kwh = (x) => (x.qwen.ms / 3.6e6) * c.placa_watts / 1000;
  const fq = c.caracteres_por_token_qwen / c.caracteres_por_token_claude; // tokens do Qwen -> tokens do Claude
  const linhas = [
    linha('**Claude**: tokens novos (lidos e escritos)', (x) => tok(x.claude.novos)),
    linha('Claude: relidos do cache', (x) => tok(x.claude.lido)),
    linha('Claude: valor equivalente na API', (x) => valor(x.claude.usd)),
    linha('**Qwen**: tokens (lidos e escritos)', (x) => tok(x.qwen.total)),
    linha('Qwen: a pedido do Claude', (x) => tok(x.deleg.tok) + (x.deleg.n ? ` (${x.deleg.n} ${x.deleg.n > 1 ? 'tarefas' : 'tarefa'})` : '')),
    linha('Qwen: conversas diretas', (x) => tok(x.qwen.direto)),
    linha('**Economia líquida**: tokens do Claude', (x) => '**' + tok(x.economia.tok) + '**'),
    linha('Economia líquida: valor na API', (x) => valor(x.economia.usd)),
  ];
  if (cols.some((x) => x.deleg.semNota)) linhas.push(linha('A confirmar (tarefas sem nota)', (x) => `${tok(x.aConfirmar.tok)} tokens (${x.deleg.semNota})`));
  linhas.push(linha('Luz da placa de vídeo', (x) => (x.qwen.ms ? brl(kwh(x) * c.tarifa_kwh) : brl(0))));
  const s = [tabelaMd(['', ...cols.map((x) => x.titulo)], linhas), ''];

  const g = cols[cols.length - 1], notas = g.deleg.aproveitadas + g.deleg.refeitas;
  if (cota) {
    s.push(`- **Cota do plano${cota.plano ? ` (${cota.plano})` : ''}**: ${cota.sessao ?? '?'}% das 5 horas e ${cota.semana}% da semana, que renova em ${quando(cota.semana_renova)} (lida ${haQuanto(cota.em)}).`
      + (vaiAcabar(cota) ? ` **No ritmo atual, acaba antes, em ${quando(cota.semana_acaba)}.**` : '')
      + (porCento && g.economia.usd / porCento >= 0.05 ? ` A economia de "${g.titulo}" vale ≈ ${num1(g.economia.usd / porCento)}% da cota de uma semana.` : ''));
  }
  if (notas) s.push(`- **Aproveitamento do Qwen** (${g.titulo}): ${pct((100 * g.deleg.aproveitadas) / notas)} das tarefas com nota serviram (${g.deleg.aproveitadas} de ${notas}).` + (g.perdido.usd > 0 ? ` As refeitas custaram ${usd(g.perdido.usd)}, já descontados.` : ''));
  if (!g.deleg.n) s.push(`- Nenhuma tarefa foi passada do Claude para o Qwen em "${g.titulo}", por isso a economia é zero.`);
  if (g.qwen.direto > 0) {
    const m = Object.entries(g.modelos).sort((a, b) => b[1].usd - a[1].usd)[0]?.[0] || 'claude-opus-5-6', p = precoDe(m) || precoDe('claude-opus-5-6');
    const lidos = g.qwen.lidos * (g.qwen.direto / g.qwen.total), escritos = g.qwen.escritos * (g.qwen.direto / g.qwen.total);
    s.push(`- **Conversas diretas com o Qwen** (${g.titulo}): no Claude custariam ${valor((lidos * p.entrada + escritos * p.saida) * fq)}. Fica fora da economia, porque não dá para saber se a resposta serviu.`);
  }
  if (g.testes.n) s.push(`- ${g.testes.n} ${g.testes.n > 1 ? 'testes' : 'teste'} do Qwen (${tok(g.testes.tok)} tokens) fora da conta.`);
  s.push('- **Dados**: ' + ps.map((p) => `${p.maquina} ${haQuanto(p.atualizado)}`).join(' · ') + '.');
  const falhou = Object.entries(lerJson(arq('troca.json'), {})).filter(([, e]) => e.erro).map(([h]) => h);
  if (falhou.length) s.push(`- Sem contato agora com: ${falhou.join(', ')}. Valem os últimos números recebidos.`);
  if (g.semPreco.size) s.push(`- Sem preço na tabela: ${[...g.semPreco].join(', ')}. O valor deles não foi somado.`);
  s.push(`- O plano tem preço fixo: "valor na API" serve para comparar, não é dinheiro que sai do bolso. Preços de ${precos().conferido_em?.split('-').reverse().join('/')}${dolar ? `, dólar a ${brl(dolar)}` : ''}.`);

  if (detalhe) {
    const bloco = (titulo, obj, cab, fn, ordem = (v) => v.usd) => {
      const it = Object.entries(obj).sort((a, b) => ordem(b[1]) - ordem(a[1]));
      if (it.length) s.push('', `**${titulo} (${g.titulo})**`, '', tabelaMd(cab, it.slice(0, 15).map(([k, v]) => fn(k, v))));
      if (it.length > 15) s.push(`(mais ${it.length - 15})`);
    };
    const cab = (n) => [n, 'Respostas', 'Tokens novos', 'Relidos', 'Na API', 'Parte'];
    const lin = (k, v) => [k.replace(/^claude-/, '').replace('#rapido', ' (modo rápido)').replace('#longo', ' (pedido longo)'), num(v.n), tok(v.novos), tok(v.lido), usd(v.usd), pct((100 * v.usd) / (g.claude.usd || 1))];
    bloco('Por modelo', g.modelos, cab('Modelo'), lin);
    bloco('Por projeto', g.projetos, cab('Projeto'), lin);
    bloco('Por computador', g.maquinas, ['Computador', 'Claude: tokens novos', 'Na API', 'Qwen: tokens'], (k, v) => [k, tok(v.novos), usd(v.usd), tok(v.qwen)]);
    bloco('Por tipo de tarefa do Qwen', g.tarefas, ['Tarefa', 'Vezes', 'Refeitas', 'Economia', 'Na API'], (k, v) => [k, num(v.n), num(v.refeitas), tok(v.tok), usd(v.usd)], (v) => v.n);
    const vel = g.qwen.msEscrita ? (g.qwen.escritos / g.qwen.msEscrita) * 1000 : 0;
    s.push('', `Raciocínio do Claude: ${pct((100 * g.claude.racioc) / (g.claude.saida || 1))} do que ele escreveu. Cache: ${pct((100 * g.claude.lido) / (g.claude.lido + g.claude.novos - g.claude.saida || 1))} da leitura.`
      + (g.qwen.ms ? ` Qwen: placa ocupada por ${num1(g.qwen.ms / 60e3)} min, ≈ ${num(vel)} tokens escritos por segundo.` : ''));
  }
  return s.join('\n');
}

export function daSessao(sessao, desde) {
  const c = zeroClaude(), id = sessao.slice(0, 8), r = juntar('9', '0', []);
  for (const mes of [hoje().slice(0, 7), somarDias(hoje().slice(0, 8) + '01', -1).slice(0, 7)]) {
    for (const v of Object.values(lerJson(arq('livro', mes + '.json'), {}))) if (v[3] === id) somaClaude(c, v[1], [1, ...v.slice(4)]);
  }
  for (const d of lerDelegacoes()) if (d.sessao === id && (!desde || d.em > desde)) somaDelegacao(r, d);
  return { claude: c, ...r, claudeSessao: c };
}

export function relatorioDaSessao(sessao) {
  const r = daSessao(sessao), c = r.claudeSessao, dolar = dolarAtual(lerPacotes());
  const v = (x) => usd(x) + (dolar ? ` (${brl(x * dolar)})` : '');
  return [`Nesta sessão, o Claude deu ${num(c.n)} respostas: ${tok(c.novos)} tokens novos e ${tok(c.lido)} relidos do cache, ≈ ${v(c.usd)} na API.`,
    r.deleg.n ? `O Qwen fez ${r.deleg.n} tarefa(s), com ${tok(r.deleg.tok)} tokens. Economia líquida confirmada: ${tok(r.economia.tok)} tokens do Claude, ≈ ${v(r.economia.usd)}.`
      + (r.deleg.semNota ? ` A confirmar: ${tok(r.aConfirmar.tok)} tokens em ${r.deleg.semNota} tarefa(s) sem nota.` : '') : 'O Qwen não recebeu nenhuma tarefa do Claude nesta sessão.'].join('\n');
}

export function linhaDoAviso() {
  const ps = lerPacotes();
  if (!ps.length) return '';
  const h = juntar(...periodo('hoje').slice(0, 2), ps), s = juntar(...periodo('semana').slice(0, 2), ps), cota = cotaAtual(ps);
  const parte = (x) => `Claude ${tok(x.claude.novos)} tokens novos (≈ ${usd(x.claude.usd)} na API), Qwen ${tok(x.qwen.total)}`;
  return `Consumo das IAs · Hoje: ${parte(h)} · 7 dias: ${parte(s)}. Economia líquida: ${tok(s.economia.tok)} tokens (${usd(s.economia.usd)}).`
    + (cota && Date.now() - Date.parse(cota.em) < 6 * 3600e3 ? ` · Cota do plano: ${cota.semana}% da semana.${vaiAcabar(cota) ? ` No ritmo atual, acaba em ${quando(cota.semana_acaba)}, antes de renovar.` : ''}` : '');
}
