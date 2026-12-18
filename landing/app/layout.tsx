import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import './redesign.css';

const inter = localFont({ src: '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', weight: '100 900', display: 'swap', variable: '--font-inter' });

export const metadata: Metadata = {
  title: { default: 'Nex Pay | Automação de vendas para Discord', template: '%s | Nex Pay' },
  description: 'Automatize pagamentos Pix, entrega de produtos e atendimento da sua loja no Discord com a Nex Pay.',
  icons: { icon: '/assets/n.svg' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR" className={inter.variable}><body>{children}</body></html>;
}

