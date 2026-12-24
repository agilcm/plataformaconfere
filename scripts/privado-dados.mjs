// Licitações Ágil sem login do Google: o GitHub Actions lê a pasta "Licitacoes - Agil" pelo link público,
// lê os PDFs (termos de homologação/adjudicação, fornecedores habilitados e atas) com o mesmo leitor do site e grava:
//   public/privado/leitura.json   processos da AGIL (homologados e em processo), os sem AGIL, pendências e a VER;
//   public/privado/analises.json  a leitura de cada arquivo, para o botão "Organizar o Drive" não ler tudo de novo.
// Os arquivos vão junto com o site (não vão para o Git). Só há dados públicos: os termos são documentos públicos.
//
// Os PDFs já lidos ficam em privado-cache.json (cache do Actions): só os novos são baixados e lidos. Com muitos
// arquivos novos, a leitura para perto do limite de tempo, grava o que já leu e continua na próxima execução.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PASTA_LICITACOES_ID } from '../src/data/privadoConfig.ts';
import { analisarPdf, analiseSemBaixar, VERSAO_LEITOR } from '../src/lib/privado/analise.js';
import { planejar } from '../src/lib/privado/plano.js';
import { completarProcessos } from './privado-pncp.mjs';
import { arvore, baixarPublico } from './drive-publico.mjs';

const PASTA = 'application/vnd.google-apps.folder';
const SAIDA = process.env.PRIVADO_SAIDA || 'public/privado/leitura.json';
const SAIDA_ANALISES = process.env.PRIVADO_ANALISES || path.join(path.dirname(SAIDA), 'analises.json');
const CACHE = process.env.PRIVADO_CACHE || 'privado-cache.json';
/** Tempo para ler PDFs novos; o resto fica para a próxima execução (o passo do Actions tem 20 minutos). */
const LIMITE_MS = Number(process.env.PRIVADO_LIMITE_SEG || 840) * 1000;
const SIMULTANEOS = 6;

let pdfjsCarregado = null;
const pdfjs = () => (pdfjsCarregado ??= import('pdfjs-dist/legacy/build/pdf.mjs'));

async function main() {
  const t0 = Date.now();
  let cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  } catch {
    /* primeira leitura */
  }
  const gravarCache = (ids) =>
    fs.writeFileSync(CACHE, JSON.stringify(ids ? Object.fromEntries(Object.entries(cache).filter(([id]) => id === '_pncp' || ids.has(id))) : cache));

  const { raiz, todos } = await arvore(PASTA_LICITACOES_ID);
  const arquivos = todos.filter((f) => f.mimeType !== PASTA);
  console.log(`Pasta "${raiz.name}": ${todos.length - arquivos.length} pastas e ${arquivos.length} arquivos.`);

  const analises = new Map();
  const aLer = [];
  for (const f of arquivos) {
    const salvo = cache[f.id];
    if (salvo?.a?.v === VERSAO_LEITOR) {
      analises.set(f.id, salvo.a);
      f.md5Checksum = salvo.md5;
      continue;
    }
    const semBaixar = analiseSemBaixar(f.name, f.mimeType);
    if (semBaixar) {
      analises.set(f.id, semBaixar);
      cache[f.id] = { a: semBaixar };
    } else aLer.push(f);
  }
  // termos e listas de habilitados primeiro: são eles que decidem se o processo entra
  const peso = (f) => (/homologa/i.test(f.name) ? 0 : /adjudica/i.test(f.name) ? 1 : /habilitad/i.test(f.name) ? 2 : 3);
  aLer.sort((a, b) => peso(a) - peso(b));

  let lidos = 0;
  let i = 0;
  const lib = aLer.length ? await pdfjs() : null;
  await Promise.all(
    Array.from({ length: Math.min(SIMULTANEOS, aLer.length) }, async () => {
      while (i < aLer.length) {
        if (Date.now() - t0 > LIMITE_MS) return;
        const f = aLer[i++];
        let a;
        try {
          const bytes = await baixarPublico(f.id);
          f.md5Checksum = createHash('md5').update(bytes).digest('hex');
          a = await analisarPdf(lib, bytes);
        } catch (e) {
          a = { v: VERSAO_LEITOR, tipo: 'ilegivel', erro: String(e.message || e).slice(0, 200) };
        }
        analises.set(f.id, a);
        // erro de rede não vai para o cache: tenta de novo na próxima vez
        if (!(a.tipo === 'ilegivel' && a.erro)) cache[f.id] = { a, md5: f.md5Checksum };
        if (++lidos % 100 === 0) {
          console.log(`  ${lidos} de ${aLer.length} PDFs lidos (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
          gravarCache();
        }
      }
    }),
  );
  const faltam = aLer.length - lidos;
  console.log(
    `${lidos} PDFs lidos agora${faltam ? `; ${faltam} ficam para a próxima execução` : ''}; ${arquivos.length - aLer.length} já estavam lidos ou não precisam de leitura.`,
  );

  const resultado = planejar(raiz, analises);
  // CNPJ do órgão, ID do portal e data da sessão que faltarem: tabela de órgãos e PNCP (com cache)
  cache._pncp ||= {};
  const pncp = await completarProcessos(resultado.processos, cache._pncp, { limiteMs: 120_000 });

  const saida = {
    atualizadoEm: new Date().toISOString(),
    versaoLeitor: VERSAO_LEITOR,
    raiz: { id: raiz.id, name: raiz.name, webViewLink: raiz.webViewLink },
    arquivos: arquivos.length,
    faltamLer: faltam,
    resultado: {
      processos: resultado.processos,
      semAgil: resultado.semAgil,
      pendencias: resultado.pendencias,
      avisos: resultado.avisos,
      ver: resultado.ver,
      ops: resultado.ops.length,
    },
  };
  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(SAIDA, JSON.stringify(saida));
  fs.writeFileSync(
    SAIDA_ANALISES,
    JSON.stringify({
      versaoLeitor: VERSAO_LEITOR,
      atualizadoEm: saida.atualizadoEm,
      arquivos: Object.fromEntries(arquivos.filter((f) => analises.has(f.id)).map((f) => [f.id, { md5: f.md5Checksum || null, a: analises.get(f.id) }])),
    }),
  );
  // só guarda no cache o que ainda existe na pasta
  gravarCache(new Set(arquivos.map((f) => f.id)));
  const homologados = resultado.processos.filter((p) => p.situacao === 'homologado').length;
  console.log(
    `${resultado.processos.length} processos da AGIL (${homologados} homologados, ${resultado.processos.length - homologados} em processo), ` +
      `${resultado.semAgil.length} sem a AGIL, ${resultado.pendencias.length} pendências, ${resultado.avisos.length} avisos` +
      `${resultado.ver ? `; VER: ${resultado.ver.arquivos} arquivos` : ''}; PNCP: ${pncp.consultas} consultas. ` +
      `(${((Date.now() - t0) / 1000).toFixed(0)} s). Gravado em ${SAIDA}.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
