# Segurança em produção

- Configure `APP_URL` e `DISCORD_REDIRECT_URI` com os endereços públicos HTTPS correspondentes. Termine TLS no servidor ou proxy reverso.
- Restrinja o acesso ao arquivo `.env` e ao diretório de dados ao usuário do serviço. Faça backups protegidos. Guarde a chave de criptografia utilizada para os dados sensíveis junto ao procedimento de recuperação.
- O limitador de requisições e as sessões são mantidos na memória de cada processo. Para múltiplas réplicas, use armazenamento compartilhado e limitação centralizada. Atrás de proxy, configure a confiança apenas nos proxies conhecidos antes de usar o IP encaminhado.
- Webhooks de saída aceitam apenas HTTPS com destino IPv4 público e não seguem redirecionamentos.
- A política de conteúdo ainda permite atributos de eventos inline por compatibilidade com telas legadas. Migre esses eventos para listeners antes de remover essa permissão.
- O site não oferece 2FA local nem alertas de novos logins. Proteja a conta Discord com 2FA e restrinja o acesso administrativo.
