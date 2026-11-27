import Home from '@/components/shell/home';
import { requirePage } from '@/server/auth/session';

const title = 'Обзор';
export const metadata = { title: `${title} — Atlas` };

export default async function HomePage() {
  await requirePage();
  return <Home title={title} />;
}
