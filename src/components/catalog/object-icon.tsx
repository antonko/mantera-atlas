import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { CloudIcon } from '@phosphor-icons/react/dist/ssr/Cloud';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { DatabaseIcon } from '@phosphor-icons/react/dist/ssr/Database';
import { DiamondsFourIcon } from '@phosphor-icons/react/dist/ssr/DiamondsFour';
import { GitForkIcon } from '@phosphor-icons/react/dist/ssr/GitFork';
import { GraphIcon } from '@phosphor-icons/react/dist/ssr/Graph';
import { HardDrivesIcon } from '@phosphor-icons/react/dist/ssr/HardDrives';
import { LinkIcon } from '@phosphor-icons/react/dist/ssr/Link';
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
    CloudAccount: CloudIcon,
    Team: UsersIcon,
    Organization: BuildingsIcon,
    Product: CubeIcon,
    Service: DiamondsFourIcon,
    Host: HardDrivesIcon,
    Repository: GitForkIcon,
    KubernetesCluster: GraphIcon,
    DataResource: DatabaseIcon,
    ExternalDependency: LinkIcon,
  }[type];
  return <Icon size={size} aria-hidden="true" />;
}
