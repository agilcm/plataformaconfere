// Filtro de editais por CNAE: termos de cada CNAE procurados no objeto do edital.
// Usado pela função /api/editais (cnae=agil ou cnae=lista) e, como plano B, direto no navegador.
import { AGIL_CNAES } from '../data/agilCnaes.js';
import { SEGMENTO_POR_ID } from '../data/segmentos.js';
import { IGNORAR, ehObra, hasTerm, norm, semLugares } from './sugestoes.js';

const REGRAS = AGIL_CNAES.map((c) => ({ codigo: c.codigo, termos: c.termos.map(norm) }));

/**
 * Mantém só os editais cujo objeto tem algum termo das regras e anota quais regras (CNAEs) e termos casaram.
 * @param {any[]} list  editais no formato mapItem (pncp.js)
 * @param {{ codigo: string, termos: string[], produto?: boolean }[]} regras  termos já normalizados (produto: não vale para obra)
 */
export function filtrarPorRegras(list, regras) {
  const out = [];
  for (const e of list) {
    if (/leil/i.test(e.modalidade || '')) continue;
    const texto = semLugares(norm(`${e.titulo} ${e.objeto}`));
    if (IGNORAR.some((t) => hasTerm(texto, t))) continue;
    const obra = ehObra(texto);
    const casou = [];
    const termos = new Set();
    for (const r of regras) {
      if (obra && (r.produto ?? r.codigo.startsWith('47.'))) continue; // obra não é compra de produto
      const achados = r.termos.filter((t) => hasTerm(texto, t));
      if (!achados.length) continue;
      casou.push(r.codigo);
      achados.forEach((t) => termos.add(t));
    }
    if (casou.length) out.push({ ...e, cnaes: casou, termos: [...termos] });
  }
  return out;
}

/**
 * Aba AGIL CNAE: só os editais ligados aos CNAEs da Ágil CM.
 * @param {any[]} list
 * @param {{ cnaes?: string | string[] }} options  códigos para restringir (vazio = todos os CNAEs da Ágil CM)
 */
export function filtrarPorCnaes(list, { cnaes = [] } = {}) {
  const sel = new Set(
    Array.isArray(cnaes)
      ? cnaes
      : String(cnaes || '')
          .split('|')
          .filter(Boolean),
  );
  return filtrarPorRegras(list, sel.size ? REGRAS.filter((r) => sel.has(r.codigo)) : REGRAS);
}

/** Aba AGIL CNAE › Segmento: editais cujo objeto tem algum termo do segmento (o "cnaes" do edital traz o id do segmento). */
export function filtrarPorSegmento(list, id) {
  return filtrarPorSegmentos(list, [id]);
}

/** Vários segmentos marcados: editais com termo de qualquer um deles ("|" ou lista de ids) */
export function filtrarPorSegmentos(list, ids) {
  const sel = (Array.isArray(ids) ? ids : String(ids || '').split('|')).map((id) => SEGMENTO_POR_ID.get(id)).filter(Boolean);
  if (!sel.length) return [];
  return filtrarPorRegras(
    list,
    sel.map((s) => ({ codigo: s.id, termos: s.termos.map(norm), produto: !!s.produto })),
  );
}
