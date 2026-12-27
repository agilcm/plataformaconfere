// A planilha da equipe (Meus editais) lida e gravada pelo GitHub Actions, pelo App da Web dela (scripts/apps-script/meus-editais.gs).
// Segredo: MEUS_EDITAIS_SENHA, a senha da equipe definida no Apps Script. O endereço é o de src/data/privadoConfig.ts (ou
// MEUS_EDITAIS_URL, se quiser outro).
import { MEUS_EDITAIS_URL } from '../src/data/privadoConfig.ts';

/**
 * Lê a lista inteira e, se houver, grava antes os registros (vale o `atualizadoEm` mais novo de cada um).
 * @param {object[]} [registros]  { id, edital, etapa, nota, por, salvoEm, atualizadoEm, removido? }
 * @returns {Promise<Record<string, any> | null>}  { id: registro }; null sem a senha configurada
 */
export async function meusEditais(registros = [], { senha = process.env.MEUS_EDITAIS_SENHA || '', fetchImpl = fetch } = {}) {
  if (!senha) return null;
  const url = (process.env.MEUS_EDITAIS_URL || MEUS_EDITAIS_URL || '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('O endereço da planilha da equipe não é um /exec do Apps Script');
  const r = await fetchImpl(url, { method: 'POST', body: JSON.stringify({ senha, registros }), redirect: 'follow' });
  const j = await r.json().catch(() => null);
  if (!j?.ok)
    throw new Error(
      j?.erro === 'senha' ? 'A planilha da equipe recusou a senha (MEUS_EDITAIS_SENHA)' : `A planilha da equipe não respondeu como esperado (${r.status})`,
    );
  return j.editais || {};
}
