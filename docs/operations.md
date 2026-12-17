# Operação da Nex Pay

## Diagnóstico

Em Configurações de cada instância, consulte a latência, o horário de conexão e os alertas. O monitor verifica permissões dos canais configurados a cada 15 minutos. Configure o canal de logs do sistema para receber alertas no Discord. Alertas críticos também são enviados ao proprietário por mensagem privada quando possível.

Em Configurações, os IDs dos cargos definem acesso às áreas do `/painel`. Os cargos devem pertencer ao servidor configurado. Para distribuição automática de tickets, informe os IDs dos membros que possuem o cargo de suporte. A atribuição considera a quantidade de tickets abertos.

## Backups

O servidor cria uma cópia diária criptografada em `data/backups`. Configure `SITE_ENCRYPTION_KEY` com pelo menos 32 caracteres e mantenha uma cópia segura dessa chave fora do servidor. Sem a chave, o backup falha e registra o erro no log.

As cópias ficam no disco da aplicação. Em hospedagem com disco efêmero, copie-as para armazenamento persistente protegido. Não há exclusão automática de backups antigos.

Para recuperar, pare a aplicação, preserve o `data/store.json` atual e use `decryptSensitive` de `src/secret-box.js` com a mesma chave para ler a cópia em um arquivo separado. Verifique o JSON e substitua o arquivo ativo somente após validar a cópia. Reinicie a aplicação.

## Pagamentos

As solicitações de reembolso no painel registram o pedido para acompanhamento. A devolução deve ser realizada no provedor. O código não confirma estornos automaticamente, pois a integração disponível não fornece uma operação de estorno verificada.

## Entregas e publicações

Em Pedidos, uma entrega automática com falha pode ser tentada novamente. A tentativa preserva o progresso de mensagens já enviadas. Publicações são verificadas periodicamente e podem ser republicadas pelo painel quando a mensagem foi apagada.
