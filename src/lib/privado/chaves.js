// Onde o login do Privado (auth.ts) deixa as chaves, na sessão da aba. À parte, para quem só precisa dos nomes não carregar o login.

/** Chave tirada da senha com que a pessoa entrou no Privado: abre a ponte do login e a autorização guardada do Google */
export const CHAVE_LOGIN = 'agilcm:privado:chave-login';
/** Chave das listas da equipe (cifradas com a senha do PRIVADO_SENHA), guardada só enquanto a aba do navegador estiver aberta */
export const CHAVE_PROSPECCAO = 'agilcm:prospeccao:chave';
