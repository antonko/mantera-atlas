import Home from '@/components/shell/home';

const title = 'Обзор';
export const metadata = { title: `${title} — Atlas` };

export default function HomePage() {
  return <Home title={title} />;
}
