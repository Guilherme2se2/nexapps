# Nex Discord Bot

Bot de vendas e atendimento para Discord, sem interface web.

## Execução

Instale Node.js 22.12 ou superior. Execute `npm ci`, copie `.env.example` para `.env` e configure `DISCORD_TOKEN`, `GUILD_ID` e `OWNER_DISCORD_ID`. Execute `npm start`.

Use `/painel` no servidor configurado para gerenciar produtos, tickets e chave Pix. Para armazenar a chave Pix, configure `SITE_ENCRYPTION_KEY` com pelo menos 32 caracteres. Para cobranças, configure `STORM_WALLET_API_KEY`.

Os pagamentos pendentes são consultados periodicamente. Preserve o diretório `data` entre reinicializações. Nunca publique o arquivo `.env`.

## Testes

Execute `npm test`.
