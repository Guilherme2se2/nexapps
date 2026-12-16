# Publicação na Discloud

O projeto está configurado como site `nexapps`, com entrada `server.js` e porta 8080.

Para gerar um ZIP sem credenciais, execute `./scripts/package-discloud.ps1`.
Para gerar um ZIP privado com o `.env` local, execute `./scripts/package-discloud.ps1 -IncludeEnv`.
O arquivo privado contém segredos. Envie-o somente à sua conta Discloud.

Confira as credenciais de produção no `.env` antes do envio. Configure o redirect do Discord como `https://nexapps.discloud.app/auth/callback`.
O pacote não inclui `data/store.json`. Faça backup e planeje a migração dos dados existentes antes de substituir uma aplicação em produção. Preserve a mesma chave de criptografia para dados já criptografados.

Envie o ZIP pela área de aplicações da Discloud. Sites exigem plano compatível e subdomínio disponível.
