import { CloudIcon } from '@phosphor-icons/react/dist/ssr/Cloud';
import { HardDrivesIcon } from '@phosphor-icons/react/dist/ssr/HardDrives';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import type { ObjectType } from '@/server/domain/catalog-schema';

export function ObjectIcon({
  type,
  size = 20,
}: {
  type: ObjectType;
  size?: number;
}) {
  const Icon =
    type === 'Team' ? UsersIcon : type === 'Host' ? HardDrivesIcon : CloudIcon;
  return <Icon size={size} aria-hidden="true" />;
}
