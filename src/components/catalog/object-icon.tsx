import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { DatabaseIcon } from '@phosphor-icons/react/dist/ssr/Database';
import { DiamondsFourIcon } from '@phosphor-icons/react/dist/ssr/DiamondsFour';
import { GitForkIcon } from '@phosphor-icons/react/dist/ssr/GitFork';
import { GraphIcon } from '@phosphor-icons/react/dist/ssr/Graph';
import { HardDrivesIcon } from '@phosphor-icons/react/dist/ssr/HardDrives';
import { LinkIcon } from '@phosphor-icons/react/dist/ssr/Link';
import { MapPinIcon } from '@phosphor-icons/react/dist/ssr/MapPin';
import { UsersIcon } from '@phosphor-icons/react/dist/ssr/Users';
import type { ObjectType } from '@/server/domain/catalog-schema';

export function ObjectIcon({
  type,
  size = 20,
}: {
  type: ObjectType;
  size?: number;
}) {
  const Icon = {
    Hosting: MapPinIcon,
    Team: UsersIcon,
    Environment: GraphIcon,
    Organization: BuildingsIcon,
    Product: CubeIcon,
    Service: DiamondsFourIcon,
    Host: HardDrivesIcon,
    Repository: GitForkIcon,
    KubernetesCluster: GraphIcon,
    DataResource: DatabaseIcon,
    ExternalSystem: LinkIcon,
  }[type];
  return <Icon size={size} aria-hidden="true" />;
}
