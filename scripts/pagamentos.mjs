// Pago ou não pago: o "Extrato financeiro" do Conta Azul (exportado em Excel) vira a lista selada "pagamentos"
// (dados/privado/pagamentos.equipe → prospeccao/pagamentos.bin), que a central usa em todas as telas (src/lib/privado/pagamentos.js).
// Só as notas de venda entram no selo; os arquivos ficam fora do repositório e o log mostra só quantidades.
//
//   node scripts/pagamentos.mjs selar <extrato.xls> [<outro.xls>...] [--em 2026-12-29T12:00:00Z]
//       o Conta Azul exporta o recebido e o em aberto em arquivos separados: mande os dois juntos. --em: quando foi exportado
//       (sem isso, agora); vale o mais novo entre este e o que a equipe importou no site.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { lerXlsxAbas } from '../src/lib/planilhaLeitura.js';
import { juntarArquivos, lerExtrato } from '../src/lib/privado/pagamentos.js';
import { chavePublicaDe, PASTA_SELOS, selar } from './equipe.mjs';

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--em');
  const em = i >= 0 ? new Date(args.splice(i, 2)[1]).toISOString() : new Date().toISOString();
  const [cmd, ...arquivos] = args;
  if (cmd !== 'selar' || !arquivos.length) throw new Error('uso: node scripts/pagamentos.mjs selar <extrato.xls> [<outro.xls>...] [--em <data ISO>]');
  const lidos = [];
  for (const [k, a] of arquivos.entries()) {
    const l = lerExtrato(await lerXlsxAbas(readFileSync(a)));
    if (!l) throw new Error(`o ${k + 1}º arquivo não é o extrato financeiro do Conta Azul`);
    lidos.push(l);
  }
  const dados = juntarArquivos(lidos, em);
  const gz = gzipSync(Buffer.from(JSON.stringify(dados)), { level: 9 });
  const destino = `${PASTA_SELOS}/pagamentos.equipe`;
  writeFileSync(destino, selar(gz, await chavePublicaDe()));
  const conta = (s) => dados.notas.filter((n) => n.situacao === s).length;
  console.log(
    `Pagamentos: ${dados.notas.length} notas (${conta('pago')} pagas, ${conta('aberto')} em aberto, ${conta('parte')} pagas em parte, ${conta('perda')} perdas) e ${dados.semNota.length} vendas sem nota, seladas em ${destino} (${Math.round(gz.length / 1024)} KB).`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(`Pagamentos: ${e.message}`);
    process.exitCode = 1;
  });
