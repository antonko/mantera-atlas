import { BuildingsIcon } from '@phosphor-icons/react/dist/ssr/Buildings';
import { ChartPieSliceIcon } from '@phosphor-icons/react/dist/ssr/ChartPieSlice';
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ClockCounterClockwise';
import { CubeIcon } from '@phosphor-icons/react/dist/ssr/Cube';
import { DatabaseIcon } from '@phosphor-icons/react/dist/ssr/Database';
import { DiamondsFourIcon } from '@phosphor-icons/react/dist/ssr/DiamondsFour';
import { GitBranchIcon } from '@phosphor-icons/react/dist/ssr/GitBranch';
import { PaletteIcon } from '@phosphor-icons/react/dist/ssr/Palette';
import { RocketLaunchIcon } from '@phosphor-icons/react/dist/ssr/RocketLaunch';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/ssr/UsersThree';

export const navigation = [
  {
    href: '/',
    label: 'Обзор',
    icon: ChartPieSliceIcon,
    description: 'Рабочее пространство Atlas',
  },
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
    href: '/deployments',
    label: 'Развёртывания',
    icon: RocketLaunchIcon,
    description: 'Окружения и методы деплоя',
  },
  {
    href: '/infrastructure',
    label: 'Инфраструктура',
    icon: BuildingsIcon,
    description: 'Хосты, кластеры и облачные площадки',
  },
  {
    href: '/hosts',
    label: 'Серверы',
    icon: BuildingsIcon,
    description: 'Production-серверы',
  },
  {
    href: '/data',
    label: 'Данные',
    icon: DatabaseIcon,
    description: 'Ресурсы данных',
  },
  {
    href: '/teams',
    label: 'Команды',
    icon: UsersThreeIcon,
    description: 'Ответственные команды',
  },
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
] as const;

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
