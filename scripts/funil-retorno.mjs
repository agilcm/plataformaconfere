// Lembrete da prospecção no Telegram (roda no GitHub Actions nos dias úteis de manhã): quem retornar hoje, os
// retornos atrasados e as empresas mais quentes ainda sem contato (src/lib/funilAviso.js).
//
// Configuração no GitHub (Settings → Secrets and variables → Actions → Secrets):
//   TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID   os mesmos do alerta de editais (PROSPECCAO_TELEGRAM_CHAT_ID para outra conversa)
//   MEUS_EDITAIS_SENHA                      a senha da equipe (SENHA) definida no Apps Script da planilha de Meus editais
//   PRIVADO_SENHA                           a senha do Privado: abre a lista cifrada de Possíveis clientes (sem ela, vai só o funil)
// `--teste` manda a mensagem mesmo sem nada para hoje.
import zlib from 'node:zlib';
import { chaveDaSenha, decifrar } from '../src/lib/cofre.js';
import { mensagemRetornos, quentesSemContato, retornosDoFunil } from '../src/lib/funilAviso.js';
import { meusEditais } from './meus-editais.mjs';
import { telegram } from './telegram.mjs';

const SITE = 'https://www.agilcm.com.br';
const teste = process.argv.includes('--teste');
const hoje = process.env.FUNIL_HOJE || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

const editais = await meusEditais();
if (!editais) {
  console.log('::warning::Lembrete da prospecção desligado: falta o segredo MEUS_EDITAIS_SENHA (a senha da planilha da equipe) no GitHub.');
  process.exit(0);
}

// a lista Possíveis clientes do site vai cifrada com a senha do Privado
let clientes = null;
try {
  if (process.env.PRIVADO_SENHA) {
    const rc = await fetch(`${SITE}/prospeccao/clientes.bin?t=${Date.now()}`);
    if (rc.ok) {
      const bytes = await decifrar(new Uint8Array(await rc.arrayBuffer()), await chaveDaSenha(process.env.PRIVADO_SENHA));
      clientes = JSON.parse(zlib.gunzipSync(bytes).toString('utf8'));
    }
  }
} catch (e) {
  console.log(`Lista Possíveis clientes não aberta (${e.message}): vai só o funil.`);
}

const retornos = retornosDoFunil(editais, hoje);
const quentes = quentesSemContato(clientes, retornos.noFunil, hoje);
const texto = mensagemRetornos(retornos, quentes, { hoje, site: `${SITE}/privado/#possiveis-clientes` });
console.log(
  `Prospecção ${hoje}: ${retornos.noFunil.size} empresa(s) no funil, ${retornos.hoje.length} para hoje, ${retornos.atrasados.length} atrasada(s), ${quentes.length} quente(s) sem contato.`,
);
if (texto) await telegram(texto);
else if (teste) await telegram(`📞 Lembrete da prospecção conectado. Hoje (${hoje.split('-').reverse().join('/')}) não há retorno marcado.`);
