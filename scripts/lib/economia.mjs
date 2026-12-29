// Quanto cada tarefa passada ao Qwen poupou do Claude. Regras explicadas em references/como-calcula.md.
import { config } from './base.mjs';
import { precoDe } from './precos.mjs';

export const TAREFAS = ['resumir', 'extrair', 'classificar', 'rascunhar', 'traduzir', 'outra'];
// Nestas, o texto do Qwen e o proprio produto: sem ele, o Claude teria de escrever.
const PRODUTO = new Set(['extrair', 'classificar', 'rascunhar', 'traduzir']);
export const TETO_LEITURA = 25000; // o Claude nao leria mais que isso de uma vez

export function economia(d) {
  const cpt = config().caracteres_por_token_claude, p = precoDe(d.claude) || precoDe('claude-opus-5-6');
  const gravar = d.c1h ? p.c1h : p.c5m;
  const leitura = Math.min(d.cc / cpt, TETO_LEITURA), produto = PRODUTO.has(d.tarefa) ? d.cr / cpt : 0;
  const pedir = d.ci / cpt, ler = d.cl / cpt;
  const vale = d.nota !== 'refeita';
  const evitado = { tok: vale ? leitura + produto : 0, usd: vale ? leitura * gravar + produto * p.saida : 0 };
  // conf = o que o Claude gastou de verdade entre a resposta do Qwen e a nota (ja inclui ler a resposta)
  const gasto = { tok: pedir + Math.max(ler, d.conf?.tok || 0), usd: pedir * p.saida + Math.max(ler * gravar, d.conf?.usd || 0) };
  return { evitado, gasto, tok: evitado.tok - gasto.tok, usd: evitado.usd - gasto.usd };
}
