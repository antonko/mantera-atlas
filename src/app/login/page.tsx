import {
  Button,
  Container,
  Group,
  Paper,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { ThemeToggle } from '@/theme/theme-toggle';

const messages: Record<string, string> = {
  forbidden:
    'У вашей учётной записи нет доступа к Atlas. Обратитесь к администратору.',
  connection: 'Не удалось подключиться к провайдеру входа.',
  cancelled: 'Вы отменили вход.',
  invalid: 'Не удалось подтвердить вход. Начните новую попытку.',
};
export const metadata = { title: 'Вход' };
export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const { error, returnTo } = await searchParams;
  return (
    <>
      <Group justify="flex-end" p="md">
        <ThemeToggle />
      </Group>
      <Container component="main" size="xs" pb="xl">
        <Paper withBorder p="xl">
          <Stack>
            <Title order={1}>Вход в Atlas</Title>
            {error ? (
              <Text role="alert">{messages[error] ?? messages.invalid}</Text>
            ) : (
              <Text>
                Войдите с корпоративной учётной записью, чтобы открыть каталог.
              </Text>
            )}
            <Button
              component="a"
              href={
                '/auth/login?' +
                new URLSearchParams({ returnTo: returnTo ?? '/' })
              }
            >
              {error ? 'Повторить вход' : 'Войти'}
            </Button>
          </Stack>
        </Paper>
      </Container>
    </>
  );
}
