// Valor equivalente na API do Claude, pela tabela em references/precos.json.
import path from 'node:path';
import { RAIZ, lerJson } from './base.mjs';

let _t;
export const precos = () => (_t ??= lerJson(path.join(RAIZ, 'references', 'precos.json'), { modelos: {} }));

export function tabela(modelo) { // vale o nome mais comprido que combina: opus-5-6 antes de opus-5
  const nome = modelo.split('#')[0], ms = precos().modelos;
  const k = Object.keys(ms).filter((x) => nome === x || nome.startsWith(x + '-')).sort((a, b) => b.length - a.length)[0];
  return k ? ms[k] : null;
}

// Precos por token: { entrada, c5m, c1h, lido, saida } ou null se o modelo nao esta na tabela.
export function precoDe(modelo) {
  const t = tabela(modelo);
  if (!t) return null;
  const x = modelo.includes('#rapido') ? t.rapido || 1 : 1;
  const [entrada, c5m, c1h, lido, saida] = (modelo.includes('#longo') && t.longo ? t.longo : t.p).map((v) => (v * x) / 1e6);
  return { entrada, c5m, c1h, lido, saida };
}

// s = [respostas, entrada, cache5m, cache1h, lidoDoCache, saida, ...]
export function custo(modelo, s) {
  const p = precoDe(modelo);
  return p ? s[1] * p.entrada + s[2] * p.c5m + s[3] * p.c1h + s[4] * p.lido + s[5] * p.saida : null;
}
