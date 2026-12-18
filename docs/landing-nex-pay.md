# Landing Vendeon Apps

A landing usa Next.js App Router, TypeScript, Tailwind CSS, Framer Motion, Lucide e Recharts. O servidor Express publica a exportação estática de `landing/out`, mantendo autenticação, checkout e webhooks existentes.

## Desenvolvimento

1. Execute `npm ci`.
2. Execute `npm run build:landing` após alterar a landing.
3. Execute `npm start` para servir a aplicação integrada.
4. Execute `npm test` para os testes.

A pasta `landing/out` é versionada para que a publicação na Discloud não precise compilar o Next.js. Inclua a exportação atualizada no commit após modificar a landing.

Os indicadores são agregados de vendas aprovadas de bots. As demonstrações de interface usam dados ilustrativos identificados na página. Os valores dos planos vêm do catálogo real e os planos anuais custam doze mensalidades, com validade de 365 dias.

Configure `DISCORD_SUPPORT_INVITE` e `SUPPORT_EMAIL` para os canais de atendimento. Revise os textos de termos, privacidade e reembolso da central antes da publicação comercial.
