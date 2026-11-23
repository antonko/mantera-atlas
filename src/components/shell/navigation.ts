import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { ChartPieSliceIcon } from '@phosphor-icons/react/dist/ssr/ChartPieSlice';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { CloudIcon } from '@phosphor-icons/react/dist/ssr/Cloud';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { DatabaseIcon } from '@phosphor-icons/react/dist/ssr/Database';
import { DiamondsFourIcon } from '@phosphor-icons/react/dist/ssr/DiamondsFour';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { GitForkIcon } from '@phosphor-icons/react/dist/ssr/GitFork';
import { GraphIcon } from '@phosphor-icons/react/dist/ssr/Graph';
import { HardDrivesIcon } from '@phosphor-icons/react/dist/ssr/HardDrives';
import { LinkIcon } from '@phosphor-icons/react/dist/ssr/Link';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';

export const navigation = [
  {
    href: '/',
    label: 'Обзор',
    icon: ChartPieSliceIcon,
    description: 'Рабочее пространство Atlas',
  },
  {
    label: 'Продукты и сервисы',
    children: [
      {
        href: '/products',
        label: 'Продукты',
        icon: CubeIcon,
        description: 'Продукты и технические системы',
      },
      {
        href: '/services',
        label: 'Сервисы',
        icon: DiamondsFourIcon,
        description: 'Сервисы и их зависимости',
      },
      {
        href: '/repositories',
        label: 'Репозитории',
        icon: GitForkIcon,
        description: 'Исходный код и инфраструктурные конфигурации',
      },
    ],
  },
  {
    label: 'Инфраструктура',
    children: [
      {
        href: '/infrastructure',
        label: 'Облачные аккаунты',
        icon: CloudIcon,
        description: 'Аккаунты на облачных площадках',
      },
      {
        href: '/hosts',
        label: 'Серверы',
        icon: HardDrivesIcon,
        description: 'Production-серверы',
      },
      {
        href: '/kubernetes-clusters',
        label: 'Kubernetes-кластеры',
        icon: GraphIcon,
        description: 'Собственные и managed-кластеры Kubernetes',
      },
    ],
  },
  {
    label: 'Данные и интеграции',
    children: [
      {
        href: '/data',
        label: 'Данные',
        icon: DatabaseIcon,
        description: 'Ресурсы данных',
      },
      {
        href: '/external-dependencies',
        label: 'Внешние зависимости',
        icon: LinkIcon,
        description: 'Внешние системы и API, используемые сервисами',
      },
    ],
  },
  {
    label: 'Команды и организации',
    children: [
      {
        href: '/teams',
        label: 'Команды',
        icon: UsersThreeIcon,
        description: 'Ответственные команды',
      },
      {
        href: '/organizations',
        label: 'Организации',
        icon: BuildingsIcon,
        description: 'Юридические лица и компании',
      },
    ],
  },
  {
    children: [
      {
        href: '/architecture',
        label: 'Архитектура',
        icon: GitBranchIcon,
        description: 'Схемы объектов и связей',
      },
      {
        href: '/changes',
        label: 'Изменения',
        icon: ClockCounterClockwiseIcon,
        description: 'Общий журнал изменений',
      },
    ],
  },
] as const;

type NavigationLink = {
  href: string;
  label: string;
  icon: typeof CubeIcon;
  description: string;
};

export const navigationLinks = navigation.flatMap<NavigationLink>((item) =>
  'children' in item ? [...item.children] : [item],
);

export const foundationNavigation = [
  {
    href: '/ui',
    label: 'Основа интерфейса',
    icon: PaletteIcon,
    description: 'Компоненты и состояния',
  },
  {
    href: '/ui/diagram',
    label: 'Демо схемы',
    icon: GitBranchIcon,
    description: 'Перемещение блоков и навигация по полотну',
  },
  {
    href: '/ui/form',
    label: 'Демо формы',
    icon: CubeIcon,
    description: 'Поля, валидация и результат',
  },
] as const;
