# Estado dos recursos do bot Nex Pay

Este arquivo separa os recursos pedidos no documento anexado do que o código deste projeto realmente executa. A presença de um nome em `/painel` ou em um comando não significa que haja uma integração por trás dele.

## Disponível no projeto

- **Loja Discord:** `/produto` permite criar, editar, configurar, ativar, pausar e publicar produtos. A dashboard gerencia painéis e publicações individuais. O cliente usa um carrinho privado no Discord e gera Pix pelo checkout compartilhado do site.
- **Publicações:** produtos individuais usam embed e botão de compra. Painéis usam uma embed e um menu paginado. Alterações do catálogo editam as mensagens existentes, com novas tentativas em caso de falha.
- **Reserva e entrega:** o servidor valida preço, quantidade e estoque. Unidades ficam reservadas até a confirmação ou encerramento informado pelo provedor. A entrega pode ser automática ou enviada manualmente pela dashboard.
- **Entrega:** pedidos confirmados usam os fluxos de entrega existentes no site; o módulo Discord entrega o resultado ao comprador.
- **Produtos e estoque:** dashboard da instância oferece cadastro/edição/exclusão de produtos e importação/remoção de estoque, com APIs limitadas ao ID da instância e ao Discord ID do proprietário.
- **Cupons:** dashboard oferece criação, ativação/desativação e remoção de cupons existentes no checkout.
- **Pedidos e clientes:** `/pedido`, `/compras`, `/perfil`, `/ranking`, `/pedidos`, `/pagamentos` e `/vendas` consultam dados da instância; pedidos de clientes são filtrados pelo comprador.
- **Painel web por instância:** `/painel` e os atalhos `/config`, `/produto`, `/estoque`, `/cupom`, `/pedidos`, `/pagamentos`, `/personalizar` e `/logs` abrem seções da dashboard depois da checagem do proprietário.
- **Tickets:** `/ticket` e o botão da loja permitem escolher categoria e criar canal privado. O fluxo inclui responsável, participantes, prioridade, fechamento, reabertura, avaliação e transcript do histórico recente do canal. Os tickets são separados por instância.
- **Logs e relatórios:** dashboard mostra eventos gravados e resumo dos pedidos disponíveis para a instância.
- **Integração da dashboard:** a seção Tickets permite criar, editar, excluir e publicar tipos e painéis usados pelo bot. Configurações permite selecionar canais de logs, ajustar feedback e controlar a execução da instância.
- **Boas-vindas:** configure a mensagem em Geral e o canal em Integração com Discord. O envio requer habilitar Server Members Intent no Discord Developer Portal. Use `{usuario}` para mencionar o novo membro.

## Limites atuais

- O checkout não tem adaptadores adicionais para Mercado Pago, Efí ou Stripe; nenhum desses nomes deve ser apresentado como método habilitado.
- Não existe carteira/saldo interno, fluxo de reembolso, carrinho com múltiplos produtos ou aprovação manual de pagamento no bot. O carrinho aceita várias unidades de um produto.
- O provedor Pix não expõe cancelamento de cobrança neste adaptador. Reservas de pedidos pendentes são mantidas até o provedor informar um estado final, para evitar vender a mesma unidade duas vezes.
- O transcript captura até as 100 mensagens mais recentes retornadas pelo Discord, incluindo texto de componentes e nomes/URLs de anexos; não baixa os arquivos anexados.
- Ainda não há controles para horário de atendimento, fechamento por inatividade, respostas prontas, transferência com registro, painel público de tickets, exportação de transcript por DM ou ranking de atendentes.
- Ainda não há comandos implementados para saldo, reembolsar, sorteio, moderação, verificação, autorole, backup, anti-raid, afiliados, cashback, indicação ou metas financeiras.
- Uma instância do bot permanece offline até o proprietário configurar token e servidor no fluxo de configuração. O processo não registra um bot sem credenciais válidas.
- A persistência continua no armazenamento JSON existente do site; este trabalho não migra dados para PostgreSQL, Redis ou uma arquitetura de filas.

## Comandos registrados

`/ticket`, `/vendas`, `/painel`, `/config`, `/produto`, `/estoque`, `/cupom`, `/pedidos`, `/pagamentos`, `/personalizar`, `/logs`, `/compras`, `/pedido`, `/perfil`, `/ranking`, `/botinfo`, `/ping` e `/ajuda`.

Comandos que não aparecem nesta lista não devem ser tratados como disponíveis.
